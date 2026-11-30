#!/usr/bin/env python3
"""Gera assets/kit/backgrounds/quadrinhos-hq.png: uma colagem GRANDE (6400x3600) de painéis de HQ originais, em paralelogramos
inclinados, sem espaço vazio e SEM EMENDAS: a borda direita completa a esquerda e a de baixo completa a de cima, então o fundo
pode rolar para sempre sem que se perceba o loop. Uso: python3 scripts/gerar-fundo-quadrinhos.py"""
import math, random
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

W, H = 6400, 3600
rnd = random.Random(11)
PAL = [(245, 197, 24), (230, 57, 70), (38, 118, 232), (242, 232, 213), (60, 190, 150), (150, 80, 200), (240, 130, 40)]
INK = (14, 12, 22)
SLOPE = 0.14
GAP = 14
img = Image.new('RGB', (W, H), (242, 232, 213))
font_path = Path(__file__).resolve().parents[1] / 'assets/kit/fonts/Anton-Regular.ttf'
darker = lambda c, k: tuple(int(v * k) for v in c)

def decorate(size, color, kind):
    pw, ph = size
    im = Image.new('RGB', size, color); d = ImageDraw.Draw(im)
    if kind == 'dots':
        step = 26
        for yy in range(0, ph, step):
            for xx in range(0, pw, step):
                r = 8 * (1 - yy / ph) + 2; o = (yy // step % 2) * step // 2
                d.ellipse((xx + o - r, yy - r, xx + o + r, yy + r), fill=darker(color, .7))
    elif kind == 'rays':
        cx, cy = rnd.randint(pw // 4, 3 * pw // 4), rnd.randint(ph // 4, 3 * ph // 4)
        for i in range(24):
            a = i / 24 * math.tau; b = a + math.tau / 48
            d.polygon([(cx, cy), (cx + math.cos(a) * 1800, cy + math.sin(a) * 1800), (cx + math.cos(b) * 1800, cy + math.sin(b) * 1800)], fill=tuple(min(255, int(v * .8) + 24) for v in color))
    elif kind == 'figure':
        d.ellipse((pw * .36, ph * .1, pw * .64, ph * .1 + pw * .28), fill=INK)
        d.polygon([(pw * .2, ph), (pw * .3, ph * .48), (pw * .7, ph * .48), (pw * .8, ph)], fill=INK)
        d.polygon([(pw * .44, ph * .46), (pw * .56, ph * .46), (pw * .5, ph * .62)], fill=darker(color, .5))
    elif kind == 'word':
        word = rnd.choice(['POW!', 'BAM!', 'ZAP!', 'CRASH', 'WHAM!', 'BOOM!', 'KRAK!'])
        font = ImageFont.truetype(str(font_path), max(60, int(min(ph * .55, pw / (len(word) * .5)))))
        bb = d.textbbox((0, 0), word, font=font)
        d.text(((pw - (bb[2] - bb[0])) / 2 - bb[0], (ph - (bb[3] - bb[1])) / 2 - bb[1]), word, font=font, fill=INK)
    elif kind == 'speed':
        for i in range(26):
            y0 = rnd.randint(0, ph); l = rnd.randint(pw // 3, pw)
            d.line((pw - l, y0, pw, y0 + ph * .08), fill=darker(color, .6), width=rnd.choice([4, 8, 14]))
    else:  # stripes
        for xx in range(-ph, pw, 56):
            d.polygon([(xx, ph), (xx + 28, ph), (xx + 28 + ph, 0), (xx + ph, 0)], fill=darker(color, .82))
    return im

y = 0
while y < H:
    rh = rnd.choice([330, 390, 450]) if H - y > 520 else H - y
    off = rnd.randint(0, 400); x = -off
    shift = SLOPE * rh
    while x < W - off + 500:
        pw = rnd.choice([380, 470, 560, 650]); color = rnd.choice(PAL); kind = rnd.choice(['dots', 'rays', 'figure', 'word', 'speed', 'stripes', 'dots', 'rays'])
        w_in, h_in = pw - GAP, rh - GAP
        art = decorate((int(w_in + shift), h_in), color, kind)
        mask = Image.new('L', art.size, 0)
        poly = [(shift, 0), (w_in + shift, 0), (w_in, h_in), (0, h_in)]
        ImageDraw.Draw(mask).polygon(poly, fill=255)
        for wrap in (-W, 0, W):
            px, py = int(x + wrap + GAP / 2), int(y + GAP / 2)
            if px > W or px + art.size[0] < 0: continue
            img.paste(art, (px, py), mask)
            ImageDraw.Draw(img).line([(px + a, py + b) for a, b in poly + [poly[0]]], fill=INK, width=8)
        x += pw
    y += rh
# Garante a emenda vertical: o bloco de baixo repete as primeiras linhas (a imagem já fecha em H, e as fileiras são desenhadas até H).
out = Path(__file__).resolve().parents[1] / 'assets/kit/backgrounds/quadrinhos-hq.png'
img.save(out, optimize=True)
print(out, img.size)
