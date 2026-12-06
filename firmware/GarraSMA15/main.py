"""Firmware ESP32 clássico com MicroPython v1.26, TMC2209 STEP/DIR e RMT a 1 MHz."""
import sys
import time
import select
from machine import Pin
from esp32 import RMT
from controle import Garra, Falha

TEM_SENSOR_PEGA = False  # só ativar após instalar e calibrar a saída digital de força
INVERTER_DIR = False


class ESP32:
    def __init__(self):
        self.en = Pin(25, Pin.OUT, value=1)
        self.dir = Pin(27, Pin.OUT, value=0)
        self.fim_pin = Pin(33, Pin.IN, Pin.PULL_UP)
        self.stop_pin = Pin(23, Pin.IN, Pin.PULL_UP)
        self.sensor = Pin(32, Pin.IN, Pin.PULL_UP) if TEM_SENSOR_PEGA else None
        self.tem_sensor = self.sensor is not None
        self.rmt = RMT(0, pin=Pin(26), clock_div=80, idle_level=0)

    def habilitar(self, ligado):
        self.en.value(0 if ligado else 1)

    def fim(self):
        return self.fim_pin.value() == 0

    def pega(self):
        return self.tem_sensor and self.sensor.value() == 0

    def parada(self):
        return self.stop_pin.value() == 0

    def agora(self):
        return time.ticks_ms()

    def decorridos(self, inicio):
        return time.ticks_diff(self.agora(), inicio)

    def esperar(self, milissegundos):
        time.sleep_ms(milissegundos)

    def pulsar(self, direcao, intervalos):
        nivel = int(direcao == 1) ^ INVERTER_DIR
        if self.dir.value() != nivel:
            self.dir.value(nivel)
            time.sleep_us(5)
        pulsos = []
        for periodo in intervalos:
            pulsos.extend((periodo - 3, 3))  # LOW primeiro, HIGH por 3 µs, borda ascendente STEP
        self.rmt.write_pulses(pulsos, 0)
        inicio = self.agora()
        while not self.rmt.wait_done():
            if self.decorridos(inicio) >= 60:
                raise OSError('Timeout RMT')
            time.sleep_us(50)


def executar():
    io = ESP32()
    garra = Garra(io)
    terminal = select.poll()
    terminal.register(sys.stdin, select.POLLIN)
    linha = ''
    print('H referencia | A abre | F mm fecha com sensor | T mm ensaio a vazio')
    try:
        while True:
            try:
                retorno = garra.monitorar() if garra.posicao is not None else None
                if retorno:
                    print(retorno)
                if not terminal.poll(20):
                    continue
                letra = sys.stdin.read(1)
                if letra not in ('\r', '\n'):
                    linha = (linha + letra)[:64]
                    continue
                comando = linha.strip().upper().split()
                linha = ''
                if comando == ['H']:
                    print(garra.referenciar())
                elif comando == ['A']:
                    print(garra.abrir())
                elif len(comando) == 2 and comando[0] in ('F', 'T'):
                    print(garra.fechar(float(comando[1].replace(',', '.')), comando[0] == 'F'))
                elif comando:
                    print('COMANDO_INVALIDO')
            except Falha as erro:
                print('FALHA', erro)
            except ValueError:
                print('ARGUMENTO_INVALIDO')
    finally:
        io.habilitar(False)


executar()
