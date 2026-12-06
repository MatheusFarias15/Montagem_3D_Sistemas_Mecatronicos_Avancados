"""Núcleo de controle para ESP32 e para o ensaio virtual. Internamente em micropassos."""
from math import sqrt, isfinite

PASSOS_MM = 1600
CURSO_MM = 30
FREQUENCIA = 16000
ACELERACAO = 20000
DEBOUNCE_MS = 20
TOL_HOME = 240


class Falha(Exception):
    pass


def perfil(total, velocidade=FREQUENCIA, aceleracao=ACELERACAO):
    """Cada intervalo em us termina em um STEP. Integra perfil trapezoidal/triangular."""
    rampa = min(total / 2, velocidade * velocidade / (2 * aceleracao))
    pico = sqrt(2 * aceleracao * rampa)
    tempo_rampa = pico / aceleracao
    duracao = 2 * tempo_rampa + (total - 2 * rampa) / pico if total else 0.
    ultimo = 0
    for passo in range(1, total + 1):
        if passo <= rampa:
            instante = sqrt(2 * passo / aceleracao)
        elif passo >= total - rampa:
            instante = duracao - sqrt(2 * (total - passo) / aceleracao)
        else:
            instante = tempo_rampa + (passo - rampa) / pico
        micros = round(instante * 1_000_000)
        yield micros - ultimo
        ultimo = micros


class Garra:
    def __init__(self, io):
        self.io = io
        self.posicao = None
        self.confirmada = False
        self.io.habilitar(False)

    def falha(self, mensagem):
        self.posicao = None
        self.confirmada = False
        self.io.habilitar(False)
        raise Falha(mensagem)

    def vigiar(self, inicio, prazo):
        if self.io.parada():
            self.falha('PARADA')
        if self.io.decorridos(inicio) > prazo:
            self.falha('TIMEOUT')

    def leitura_estavel(self, entrada, nivel):
        if entrada() != nivel:
            return False
        for _ in range(DEBOUNCE_MS // 5):
            self.io.esperar(5)
            if self.io.parada():
                self.falha('PARADA')
            if entrada() != nivel:
                return False
        return True

    def pulsar(self, direcao, intervalos):
        try:
            self.io.pulsar(direcao, intervalos)
        except OSError:
            self.falha('FALHA_GERADOR_STEP')

    def buscar(self, nivel, direcao, passos_limite, intervalo, prazo):
        inicio = self.io.agora()
        feitos = 0
        while feitos < passos_limite:
            self.vigiar(inicio, prazo)
            if self.leitura_estavel(self.io.fim, nivel):
                return
            quantidade = min(8, passos_limite - feitos)
            self.pulsar(direcao, [intervalo] * quantidade)
            feitos += quantidade
        self.falha('FIM_DE_CURSO_SEM_TRANSICAO')

    def referenciar(self):
        self.posicao = None
        self.confirmada = False
        self.io.habilitar(True)
        self.buscar(True, -1, 32 * PASSOS_MM, 250, 16000)
        self.buscar(False, 1, 3 * PASSOS_MM, 1000, 6000)
        inicio = self.io.agora()
        for _ in range(150):
            self.vigiar(inicio, 2400)
            self.pulsar(1, [1000] * 8)
        self.buscar(True, -1, 2 * PASSOS_MM, 1250, 4800)
        self.posicao = 0
        return 'ABERTA'

    def movimentar(self, alvo, verificar_pega):
        inicio = self.io.agora()
        direcao = 1 if alvo > self.posicao else -1
        periodos = perfil(abs(alvo - self.posicao))
        self.confirmada = False
        restante = abs(alvo - self.posicao)
        while restante:
            self.vigiar(inicio, 6500)
            if direcao == -1 and self.leitura_estavel(self.io.fim, True):
                if self.posicao > TOL_HOME:
                    self.falha('FIM_DE_CURSO_PREMATURO')
                self.posicao = 0
                return 'ABERTA'
            if direcao == 1 and self.posicao > TOL_HOME and self.leitura_estavel(self.io.fim, True):
                self.falha('FIM_DE_CURSO_TRAVADO')
            if verificar_pega and self.leitura_estavel(self.io.pega, True):
                self.confirmada = True
                return 'PEGA_CONFIRMADA'
            lote, acumulado = [], 0
            while len(lote) < min(32, restante) and acumulado < 4_000:
                largura = next(periodos)
                acumulado += largura
                lote.append(largura)
            self.pulsar(direcao, lote)
            self.posicao += direcao * len(lote)
            restante -= len(lote)
        if verificar_pega and self.leitura_estavel(self.io.pega, True):
            self.confirmada = True
            return 'PEGA_CONFIRMADA'
        if alvo == 0:
            if not self.leitura_estavel(self.io.fim, True):
                self.falha('PERDA_DE_REFERENCIA')
            return 'ABERTA'
        return 'SEM_CONFIRMACAO'

    def fechar(self, mm, confirmar=True):
        if self.posicao is None:
            return 'REFERENCIE_PRIMEIRO'
        if self.confirmada:
            return 'ABRA_PRIMEIRO'
        if not isfinite(mm) or not 0 < mm <= CURSO_MM:
            return 'CURSO_INVALIDO'
        alvo = round(mm * PASSOS_MM)
        if alvo <= self.posicao:
            return 'ALVO_NAO_FECHA'
        if confirmar and not self.io.tem_sensor:
            return 'SEM_SENSOR_SEM_MOVIMENTO'
        if confirmar and self.leitura_estavel(self.io.pega, True):
            self.falha('SENSOR_DE_PEGA_PRE_ATIVO')
        return self.movimentar(alvo, confirmar)

    def abrir(self):
        if self.posicao is None:
            return 'REFERENCIE_PRIMEIRO'
        return self.movimentar(0, False)

    def monitorar(self):
        if self.io.parada():
            self.falha('PARADA')
        if self.confirmada and self.leitura_estavel(self.io.pega, False):
            # Intertrava a movimentação do robô e mantém a habilitação para recuperar a peça.
            self.confirmada = False
            return 'PEGA_PERDIDA'
        return None
