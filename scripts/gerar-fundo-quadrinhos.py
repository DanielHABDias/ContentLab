#!/usr/bin/env python3
"""Gera assets/kit/backgrounds/quadrinhos-hq.png: colagem original de páginas de HQ (painéis, meio-tom, linhas de ação, onomatopeias),
sem emendas (tudo é desenhado com repetição nas bordas) para rolar sem que se perceba o loop. Uso: python3 scripts/gerar-fundo-quadrinhos.py"""
import math, random
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

W, H = 3200, 1800
rnd = random.Random(7)
PAL = [(245, 197, 24), (230, 57, 70), (38, 118, 232), (242, 232, 213), (60, 190, 150), (150, 80, 200)]
INK = (14, 12, 22)
img = Image.new('RGB', (W, H), (242, 232, 213))
d = ImageDraw.Draw(img)
try:
    font = ImageFont.truetype(str(Path(__file__).resolve().parents[1] / 'assets/kit/fonts/Anton-Regular.ttf'), 170)
except Exception:
    font = ImageFont.load_default()

# Painéis em grade irregular (cada linha tem altura própria e cortes diagonais leves).
y = 0
rows = []
while y < H:
    h = rnd.choice([380, 460, 520, 600]) if y + 600 < H else H - y
    rows.append((y, h)); y += h
for ry, rh in rows:
    x = 0
    cols = []
    while x < W:
        w = rnd.choice([420, 560, 700, 880]) if x + 880 < W else W - x
        cols.append((x, w)); x += w
    for cx, cw in cols:
        color = rnd.choice(PAL); kind = rnd.choice(['dots', 'rays', 'solid', 'figure', 'word'])
        gap = 22
        x0, y0, x1, y1 = cx + gap, ry + gap, cx + cw - gap, ry + rh - gap
        skew = 0
        poly = [(x0, y0), (x1, y0 + skew), (x1, y1), (x0, y1 - skew)]
        panel_img = Image.new('RGB', (x1 - x0, y1 - y0), color); pd = ImageDraw.Draw(panel_img)
        pw, ph = panel_img.size
        if kind == 'dots':
            for yy in range(0, ph, 30):
                for xx in range(0, pw, 30):
                    r = 9 * (1 - yy / ph) + 2
                    pd.ellipse((xx + (yy // 30 % 2) * 15 - r, yy - r, xx + (yy // 30 % 2) * 15 + r, yy + r), fill=tuple(int(c * 0.72) for c in color))
        elif kind == 'rays':
            cxp, cyp = rnd.randint(pw // 4, 3 * pw // 4), rnd.randint(ph // 4, 3 * ph // 4)
            for i in range(28):
                a = i / 28 * math.tau; a2 = a + math.tau / 56
                pd.polygon([(cxp, cyp), (cxp + math.cos(a) * 1600, cyp + math.sin(a) * 1600), (cxp + math.cos(a2) * 1600, cyp + math.sin(a2) * 1600)], fill=tuple(min(255, int(c * 0.82) + 20) for c in color))
        elif kind == 'figure':
            body = tuple(int(c * 0.35) for c in color)
            pd.ellipse((pw * 0.36, ph * 0.12, pw * 0.64, ph * 0.12 + pw * 0.28), fill=INK)
            pd.polygon([(pw * 0.2, ph), (pw * 0.3, ph * 0.5), (pw * 0.7, ph * 0.5), (pw * 0.8, ph)], fill=INK)
            pd.rectangle((pw * 0.44, ph * 0.5, pw * 0.56, ph * 0.64), fill=body)
        elif kind == 'word':
            word = rnd.choice(['POW!', 'BAM!', 'ZAP!', 'CRASH', 'WHAM!', 'BOOM!'])
            bbox = pd.textbbox((0, 0), word, font=font)
            pd.text(((pw - (bbox[2] - bbox[0])) / 2, (ph - (bbox[3] - bbox[1])) / 2 - bbox[1]), word, font=font, fill=INK)
        local = [(px - x0, py - y0) for px, py in poly]
        mask = Image.new('L', (pw, ph), 0); ImageDraw.Draw(mask).polygon(local, fill=255)
        img.paste(panel_img, (x0, y0), mask)
        d = ImageDraw.Draw(img); d.line(poly + [poly[0]], fill=INK, width=9)
out = Path(__file__).resolve().parents[1] / 'assets/kit/backgrounds/quadrinhos-hq.png'
img.save(out, optimize=True)
print(out, img.size)
