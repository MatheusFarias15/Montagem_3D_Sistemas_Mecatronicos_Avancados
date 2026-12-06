"""Reempacota modelos e amostras em um único HTML, sem dependência de rede."""
from pathlib import Path

HERE = Path(__file__).resolve().parent


def get(name):
    return (HERE / name).read_text(encoding='utf-8')


data = (HERE.parent / 'evidencias/simulacao.json').read_text(encoding='utf-8').replace('<', '\\u003c')
html = (get('interface.html').replace('__DATA__', data)
        .replace('__ENGINE__', get('motor3d.js')).replace('__PLAYER__', get('visualizador.js')))
(HERE.parent / 'Montagem_3D.html').write_text(html, encoding='utf-8')
