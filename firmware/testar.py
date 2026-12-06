"""Executa o MESMO núcleo do ESP32 contra motor/entradas virtuais. Python 3, sem bibliotecas."""
import json
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE / 'GarraSMA15'))
from controle import Garra, Falha, PASSOS_MM, perfil


class Virtual:
    def __init__(self, *, sensor=False, inicio=240, fim_travado=None, atraso=0, parada=False):
        self.tem_sensor = sensor
        self.passos = inicio
        self.fim_travado = fim_travado
        self.atraso = atraso
        self.parar = parada
        self.tempo = 0
        self.habilitado = False
        self.peca = True

    def habilitar(self, estado): self.habilitado = estado
    def fim(self): return self.passos <= 0 if self.fim_travado is None else self.fim_travado
    def pega(self): return self.peca and self.passos >= 5 * PASSOS_MM
    def parada(self): return self.parar
    def agora(self): return self.tempo // 1000
    def decorridos(self, inicio): return self.agora() - inicio
    def esperar(self, milissegundos): self.tempo += milissegundos*1000

    def pulsar(self, direcao, intervalos):
        assert self.habilitado and intervalos and min(intervalos) >= 6 and len(intervalos) <= 32
        self.passos += direcao*len(intervalos)
        self.tempo += sum(intervalos) + self.atraso


def ensaiar():
    casos = []

    def verificar(caso, esperado, observado):
        assert esperado == observado, (caso, esperado, observado)
        casos.append({'caso':caso, 'esperado':esperado, 'observado':observado})

    sim = Virtual()
    garra = Garra(sim)
    verificar('Homing em duas velocidades', 'ABERTA', garra.referenciar())
    verificar('Comando fora de curso', 'CURSO_INVALIDO', garra.fechar(31, False))
    verificar('Pega sem entrada de força instalada', 'SEM_SENSOR_SEM_MOVIMENTO', garra.fechar(10))
    inicio = sim.tempo
    verificar('Fechamento a vazio', 'SEM_CONFIRMACAO', garra.fechar(30, False))
    verificar('Pulsos para 30 mm', 48000, garra.posicao)
    verificar('Duração virtual dos pulsos, em s', 3.8, (sim.tempo-inicio)/1e6)
    verificar('Abertura e verificação do fim de curso', 'ABERTA', garra.abrir())

    com_sensor = Virtual(sensor=True)
    garra = Garra(com_sensor)
    garra.referenciar()
    verificar('Contato simulado com peça de 80 mm', 'PEGA_CONFIRMADA', garra.fechar(8))
    curso_contato = round(garra.posicao/PASSOS_MM, 4)
    assert 4.99 <= curso_contato <= 5.04, curso_contato
    com_sensor.peca = False
    verificar('Perda do sinal durante retenção', 'PEGA_PERDIDA', garra.monitorar())

    def testar_falha(caso, sim, msg, operacao):
        alvo = Garra(sim)
        try:
            operacao(alvo)
        except Falha as exc:
            verificar(caso, msg, str(exc))
            assert not sim.habilitado and alvo.posicao is None
        else:
            raise AssertionError(f'Sem falha em {caso}')

    testar_falha('Fim de curso preso em LOW', Virtual(fim_travado=True),
                  'FIM_DE_CURSO_SEM_TRANSICAO', lambda garra: garra.referenciar())
    testar_falha('Fim de curso aberto permanentemente', Virtual(fim_travado=False),
                  'FIM_DE_CURSO_SEM_TRANSICAO', lambda garra: garra.referenciar())
    testar_falha('Atraso no gerador de pulsos', Virtual(fim_travado=False, atraso=1_000_000),
                  'TIMEOUT', lambda garra: garra.referenciar())
    testar_falha('Entrada de parada', Virtual(parada=True), 'PARADA', lambda garra: garra.referenciar())
    tempos = [sum(perfil(48000))/1e6, sum(perfil(24000, 16000, 12000))/1e6]
    return {'casos':casos, 'curso_contato_mm':curso_contato, 'tempos_pulsos_s':tempos}


if __name__ == '__main__':
    dados = ensaiar()
    (HERE.parent/'evidencias/ensaios_garra.json').write_text(
        json.dumps(dados, ensure_ascii=False, indent=2), encoding='utf-8')
    print(len(dados['casos']), 'verificações aprovadas. Tempos de pulso:', dados['tempos_pulsos_s'])
