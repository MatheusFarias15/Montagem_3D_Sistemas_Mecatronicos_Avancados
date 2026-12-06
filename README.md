# Montagem 3D | Sistemas Mecatrônicos Avançados

Extraia o ZIP e abra `Montagem_3D.html` no Chrome ou no Edge. O arquivo funciona offline. As três rodadas vêm pré-calculadas e podem ser reproduzidas, aceleradas ou percorridas pela barra de tempo. Na rodada C, o lote termina em 78,29 s de simulação com 6 OK no palete e 2 NOK no refugo. A aba Garra SMA-15 mostra o curso dos mordentes e o contato virtual com uma peça de 80 mm.

## Arquivos

| Pasta | Conteúdo |
| --- | --- |
| `cad` | Carcaça editável e malhas STL/GLB. Garra paramétrica OpenSCAD. Célula e garra estáticas em GLB. |
| `programa` | Geometria e parâmetros, cálculo cinemático, visualizador e árvore de reconstrução no PolyScope X. |
| `firmware` | Núcleo do controle em MicroPython, interface para ESP32 e testes locais. |
| `evidencias` | CSVs de poses, ciclos e sinais, dados da simulação, capturas e vídeos WebM. |
| `referencias` | Matriz de requisitos, lista de materiais da garra, sumário dos três pacotes CAD e BOMs. |

## Reprodução do projeto

O pacote usa Python 3.10+ para repetir os cálculos e Node.js para reexportar malhas. O visualizador HTML pode ser aberto diretamente. A partir da pasta extraída, execute:

```text
python -m pip install numpy
python programa/simular.py
python firmware/testar.py
python programa/montar_html.py
node programa/exportar_cad.cjs
```

`simular.py` resolve cinemática nominal de seis eixos e constrói as amostras da execução. `montar_html.py` embute a geometria e as amostras no HTML. Para testar um novo arranjo, edite `programa/layout.json`, rode o simulador e reconstrua o HTML. Os parâmetros `vj`, `aj`, `vl`, `al` e `vp` usam SI. As coordenadas do layout pertencem ao zero da célula, com o piso em Z = −0,72 m. O arquivo de poses desconta o deslocamento da Base de cada configuração.

## CAD e UR Studio

Abra `cad/Garra_SMA15.scad` no OpenSCAD e altere `curso` entre 0 e 30 mm. `vista` pode exibir componentes individuais. As roscas indicam a mão e o avanço. Para fabricar, confira a ficha do motor, o acoplamento e as tolerâncias das buchas e porcas. Gere o STL de cada sólido a partir da vista individual. A carcaça editável traz ressaltos internos. A malha de importação contém somente a casca.

Abra `programa/Polyscope_X.md` para reproduzir a célula no UR Studio. A carcaça `Carcaca_UR_Studio.glb` usa metros e Z para cima. A execução entregue é local e usa parâmetros nominais, amostragem temporal, elos encapsulados e obstáculos simplificados. O tempo de ciclo e a verificação de colisão precisam ser repetidos no controlador da UR. A validação colaborativa exige avaliação da instalação.

## Firmware e ensaio

O mesmo `controle.py` roda nos testes locais e no ESP32. O alvo é um ESP32 clássico com MicroPython v1.26, usando RMT para pulsos STEP. Copie `controle.py` e `main.py` para a placa só depois de conferir o circuito do relatório. Use terminal serial 115.200 baud, com final de linha. `H` referencia, `A` abre, `T 30` ensaia fechamento a vazio e `F 8` procura a pega até 8 mm por mordente. A confirmação vem de um comparador de força externo calibrado, ativo em LOW no GPIO 32. Ela fica desativada por padrão em `TEM_SENSOR_PEGA`. Considere o sinal serial `PEGA_PERDIDA` ao integrar com o robô. A parada de comando (GPIO 23) desabilita o driver e exige novo homing. Ela deve ser ensaiada com a peça apoiada. A interface RMT, as perdas de passo e a força dependem de teste físico.

## Evidências de referência

Os três pacotes originais do ZIP recebido continuam sendo a fonte dos STEP, STL, manuais e BOM. O catálogo informa os nomes de origem e a dimensão da carcaça extraída dos vértices `Housing.stl`. As vistas dos redutores vêm dos manuais Sweep Dynamics, p. 1. A captura Fin Ray é o recorte da Figura 10 de Sofla et al. 2025, CC BY 4.0, via SMA-13 p. 18. Consulte o relatório para premissas, análises e protocolo de bancada.