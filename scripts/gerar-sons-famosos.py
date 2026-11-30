#!/usr/bin/env python3
"""Gera efeitos sonoros originais por síntese procedural (sem amostras de terceiros).

Os timbres lembram efeitos comuns de edição, memes e jogos, mas cada onda é
construída do zero aqui (osciladores, ruído semeado, filtros e ecos). Só usa a
biblioteca padrão do Python, então roda sem instalar nada.

Uso:
  python3 scripts/gerar-sons-famosos.py                 # grava os que ainda não existem
  python3 scripts/gerar-sons-famosos.py --force         # regrava todos
  python3 scripts/gerar-sons-famosos.py --only grilos --out /tmp/sfx

Saída: WAV PCM 16 bits, 44,1 kHz, pico em -3 dBFS, fade de 3 ms no início e no fim.
O resultado é determinístico (sementes fixas): regerar produz os mesmos bytes.
"""
import argparse
import math
import random
import struct
import sys
import wave
from pathlib import Path

SR = 44100
PEAK_DB = -3.0
FADE_S = 0.003
TAU = 2 * math.pi
DEFAULT_OUT = Path(__file__).resolve().parent.parent / 'assets' / 'kit' / 'sfx'


# ---------------------------------------------------------------- utilitários

def n_samples(seconds):
    return int(round(seconds * SR))


def zeros(seconds):
    return [0.0] * n_samples(seconds)


def mix_into(dst, src, at=0.0, gain=1.0):
    start = n_samples(at)
    for i, v in enumerate(src):
        j = start + i
        if j >= len(dst):
            break
        dst[j] += v * gain
    return dst


def env_adsr(n, a, d, s, r, hold=None):
    """Envelope linear em segundos; hold = tempo total até o release (padrão: preenche)."""
    a_n, d_n, r_n = n_samples(a), n_samples(d), n_samples(r)
    hold_n = n - r_n if hold is None else n_samples(hold)
    out = []
    for i in range(n):
        if i < a_n:
            v = i / max(1, a_n)
        elif i < a_n + d_n:
            v = 1 - (1 - s) * (i - a_n) / max(1, d_n)
        elif i < hold_n:
            v = s
        else:
            v = s * max(0.0, 1 - (i - hold_n) / max(1, r_n))
        out.append(v)
    return out


def exp_decay(n, tau):
    return [math.exp(-i / (tau * SR)) for i in range(n)]


def osc(freq_fn, n, shape='sine', phase=0.0, duty=0.5):
    """Oscilador com frequência variável (freq_fn(t) em Hz). Formas com antialias simples (PolyBLEP)."""
    out = []
    ph = phase
    for i in range(n):
        f = freq_fn(i / SR)
        dt = f / SR
        if shape == 'sine':
            v = math.sin(TAU * ph)
        elif shape == 'triangle':
            v = 4 * abs(ph - 0.5) - 1
        elif shape == 'saw':
            v = 2 * ph - 1 - polyblep(ph, dt)
        elif shape == 'square':
            v = (1.0 if ph < duty else -1.0) + polyblep(ph, dt) - polyblep((ph - duty) % 1.0, dt)
        elif shape == 'square8':  # quadrada crua, sem antialias, para o timbre 8 bits
            v = 1.0 if ph < duty else -1.0
        else:
            raise ValueError(shape)
        out.append(v)
        ph = (ph + dt) % 1.0
    return out


def polyblep(t, dt):
    if dt <= 0:
        return 0.0
    if t < dt:
        t /= dt
        return t + t - t * t - 1.0
    if t > 1.0 - dt:
        t = (t - 1.0) / dt
        return t * t + t + t + 1.0
    return 0.0


def noise(n, seed):
    rng = random.Random(seed)
    return [rng.uniform(-1, 1) for _ in range(n)]


def mul(a, b):
    return [x * y for x, y in zip(a, b)]


def scale(a, g):
    return [x * g for x in a]


def add(*signals):
    n = max(len(s) for s in signals)
    out = [0.0] * n
    for s in signals:
        for i, v in enumerate(s):
            out[i] += v
    return out


class Biquad:
    """Filtro biquad (fórmulas RBJ) com coeficientes atualizáveis."""

    def __init__(self):
        self.x1 = self.x2 = self.y1 = self.y2 = 0.0
        self.b0 = 1.0
        self.b1 = self.b2 = self.a1 = self.a2 = 0.0

    def set(self, kind, f, q):
        f = min(max(f, 10.0), SR * 0.45)
        w = TAU * f / SR
        cw, sw = math.cos(w), math.sin(w)
        alpha = sw / (2 * q)
        if kind == 'lp':
            b0, b1, b2 = (1 - cw) / 2, 1 - cw, (1 - cw) / 2
        elif kind == 'hp':
            b0, b1, b2 = (1 + cw) / 2, -(1 + cw), (1 + cw) / 2
        elif kind == 'bp':
            b0, b1, b2 = alpha, 0.0, -alpha
        else:
            raise ValueError(kind)
        a0, a1, a2 = 1 + alpha, -2 * cw, 1 - alpha
        self.b0, self.b1, self.b2 = b0 / a0, b1 / a0, b2 / a0
        self.a1, self.a2 = a1 / a0, a2 / a0

    def tick(self, x):
        y = self.b0 * x + self.b1 * self.x1 + self.b2 * self.x2 - self.a1 * self.y1 - self.a2 * self.y2
        self.x2, self.x1, self.y2, self.y1 = self.x1, x, self.y1, y
        return y


def filt(sig, kind, f, q=0.707, step=32):
    """Filtra; f pode ser número ou função f(t) (varredura atualizada a cada `step` amostras)."""
    bq = Biquad()
    fn = f if callable(f) else (lambda t, v=f: v)
    out = []
    for i, x in enumerate(sig):
        if i % step == 0:
            bq.set(kind, fn(i / SR), q)
        out.append(bq.tick(x))
    return out


def echo(sig, delay, feedback, mix, extra=0.0, damp=0.5):
    """Eco com realimentação e amortecimento de agudos; `extra` estende a cauda em segundos."""
    d = n_samples(delay)
    out = list(sig) + [0.0] * n_samples(extra)
    buf = [0.0] * len(out)
    lp = 0.0
    for i in range(len(out)):
        dry = sig[i] if i < len(sig) else 0.0
        fb = buf[i - d] if i >= d else 0.0
        lp = lp + (1 - damp) * (fb - lp)
        buf[i] = dry + lp * feedback
        out[i] = dry + (lp * mix)
    return out


def reverb(sig, size=1.0, decay=0.8, mix=0.3, extra=0.0):
    """Reverb simples (Schroeder: 4 combs em paralelo + 2 all-pass)."""
    total = len(sig) + n_samples(extra)
    src = list(sig) + [0.0] * (total - len(sig))
    wet = [0.0] * total
    for ms in (29.7, 37.1, 41.1, 43.7):
        d = max(1, int(ms * size * SR / 1000))
        g = decay ** (ms * size / 100.0)
        buf = [0.0] * total
        lp = 0.0
        for i in range(total):
            fb = buf[i - d] if i >= d else 0.0
            lp = lp + 0.4 * (fb - lp)
            buf[i] = src[i] + lp * g
            wet[i] += buf[i] * 0.25
    for ms, g in ((5.0, 0.7), (1.7, 0.7)):
        d = max(1, int(ms * SR / 1000))
        xb = [0.0] * total
        yb = [0.0] * total
        for i in range(total):
            xd = wet[i - d] if i >= d else 0.0
            yd = yb[i - d] if i >= d else 0.0
            xb[i] = wet[i]
            yb[i] = -g * wet[i] + xd + g * yd
        wet = yb
    return [src[i] * (1 - mix) + wet[i] * mix for i in range(total)]


def soft_clip(sig, drive=1.0):
    return [math.tanh(x * drive) for x in sig]


def note_hz(midi):
    return 440.0 * 2 ** ((midi - 69) / 12)


def dc_block(sig, cutoff=18.0):
    r = math.exp(-TAU * cutoff / SR)
    out, x1, y1 = [], 0.0, 0.0
    for x in sig:
        y = x - x1 + r * y1
        x1, y1 = x, y
        out.append(y)
    return out


def finish(channels, taper=0.0):
    """Remove DC, suaviza a cauda (taper), aplica fades de 3 ms e normaliza o pico para -3 dBFS."""
    channels = [dc_block(c) for c in channels]
    n = min(len(c) for c in channels)
    channels = [c[:n] for c in channels]
    t = n_samples(taper)
    for c in channels:
        for i in range(t):
            c[n - 1 - i] *= 0.5 - 0.5 * math.cos(math.pi * i / t)
    f = n_samples(FADE_S)
    for c in channels:
        for i in range(f):
            g = i / f
            c[i] *= g
            c[n - 1 - i] *= g
    peak = max(max(abs(v) for v in c) for c in channels) or 1.0
    target = 10 ** (PEAK_DB / 20)
    return [[v * target / peak for v in c] for c in channels]


def write_wav(path, channels, taper=0.0):
    channels = finish(channels, taper)
    n = len(channels[0])
    frames = bytearray()
    for i in range(n):
        for c in channels:
            frames += struct.pack('<h', int(round(max(-1.0, min(1.0, c[i])) * 32767)))
    with wave.open(str(path), 'wb') as w:
        w.setnchannels(len(channels))
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(bytes(frames))
    return n / SR


def pan(sig, pos_fn):
    """Panorâmica de potência constante; pos_fn(t) em [-1, 1]."""
    left, right = [], []
    for i, v in enumerate(sig):
        p = (pos_fn(i / SR) + 1) * math.pi / 4
        left.append(v * math.cos(p))
        right.append(v * math.sin(p))
    return [left, right]


# --------------------------------------------------------------------- sons

def impacto_grave_eco():
    """Impacto de cinema: sub em queda + estalo de ruído, com eco longo que se apaga."""
    dur = 0.9
    n = n_samples(dur)
    sub = osc(lambda t: 32 + 58 * math.exp(-t / 0.09), n)
    sub = mul(sub, exp_decay(n, 0.35))
    body = filt(noise(n, 11), 'lp', lambda t: 180 + 2600 * math.exp(-t / 0.03), q=0.9)
    body = mul(body, exp_decay(n, 0.08))
    click = mul(noise(n, 12), exp_decay(n, 0.004))
    hit = soft_clip(add(scale(sub, 1.0), scale(body, 0.9), scale(click, 0.3)), 1.6)
    tail = echo(hit, 0.32, 0.55, 0.6, extra=1.5, damp=0.65)
    return [reverb(tail, size=1.3, decay=0.85, mix=0.25)]


def queda_grave():
    """Voz grave sintética que desce (vogal 'u' alongada), reação de desânimo."""
    dur = 1.25
    n = n_samples(dur)
    f0 = lambda t: (128 - 42 * min(1, t / 1.1)) * (1 + 0.012 * math.sin(TAU * 5.2 * t))
    src = add(osc(f0, n, 'saw'), scale(noise(n, 21), 0.04))
    voice = add(
        scale(filt(src, 'bp', lambda t: 320 - 40 * t, q=6), 1.0),
        scale(filt(src, 'bp', lambda t: 760 - 80 * t, q=7), 0.45),
        scale(filt(src, 'bp', 2400, q=8), 0.12),
    )
    voice = filt(voice, 'lp', 2200)
    voice = mul(voice, env_adsr(n, 0.05, 0.25, 0.8, 0.35))
    return [soft_clip(scale(voice, 3.0), 1.2)]


def erro_duplo():
    """Dois bipes curtos e graves de sistema, o segundo mais baixo."""
    out = zeros(0.62)
    for at, freq in ((0.0, 523.0), (0.27, 392.0)):
        n = n_samples(0.22)
        tone = add(osc(lambda t, f=freq: f, n, 'square'), scale(osc(lambda t, f=freq: f * 2, n, 'triangle'), 0.3))
        tone = filt(tone, 'lp', 3200)
        mix_into(out, mul(tone, env_adsr(n, 0.004, 0.05, 0.75, 0.05)), at, 0.8)
    return [reverb(out, size=0.5, decay=0.6, mix=0.12)]


def arranhao_disco():
    """Arranhão de agulha (vai e volta) seguido de queda de rotação até parar."""
    dur = 1.1
    out = zeros(dur)
    n_s = n_samples(0.42)
    # Dois gestos de vai-e-volta: o centro do filtro acompanha a velocidade da mão.
    speed = lambda t: abs(math.sin(TAU * 2.4 * t + 0.3))
    scratch = filt(noise(n_s, 31), 'bp', lambda t: 400 + 3200 * speed(t), q=3.0, step=16)
    tone = osc(lambda t: 160 + 520 * speed(t), n_s, 'saw')
    tone = filt(tone, 'lp', 1800)
    gest = add(scratch, scale(tone, 0.35))
    gest = mul(gest, [0.25 + 0.75 * speed(i / SR) for i in range(n_s)])
    mix_into(out, gest, 0.0)
    # Queda de rotação: acorde grave que perde velocidade (pitch e volume) até zero.
    n_t = n_samples(0.62)
    rate = lambda t: max(0.0, 1 - t / 0.6) ** 1.6
    stop = add(osc(lambda t: 220 * rate(t), n_t, 'saw'), scale(osc(lambda t: 330 * rate(t), n_t, 'saw'), 0.6))
    stop = filt(stop, 'lp', lambda t: 300 + 2200 * rate(t))
    stop = mul(stop, [rate(i / SR) ** 0.5 for i in range(n_t)])
    mix_into(out, stop, 0.4, 0.8)
    return [out]


def trombone_triste():
    """Metal grave em quatro notas descendentes; a última se arrasta com vibrato (wah-wah)."""
    notes = [(55, 0.0, 0.42), (54, 0.45, 0.42), (53, 0.90, 0.42), (52, 1.35, 1.0)]
    out = zeros(2.45)
    for idx, (midi, at, length) in enumerate(notes):
        n = n_samples(length)
        last = idx == len(notes) - 1
        f = note_hz(midi)
        fq = (lambda t, f=f: f * (1 + (0.025 * math.sin(TAU * 5.5 * t) * min(1, t / 0.2)) - 0.03 * max(0, t - 0.5))) if last else (lambda t, f=f: f * (1 - 0.01 * t))
        tone = add(osc(fq, n, 'saw'), scale(osc(lambda t, fq=fq: fq(t) * 0.5, n, 'square'), 0.25))
        # Abre e fecha o filtro em cada nota: a "boca" do wah.
        wah = (lambda t: 350 + 1100 * (0.5 + 0.5 * math.sin(TAU * 5.5 * t - 1.2))) if last else (lambda t: 400 + 1300 * math.sin(math.pi * min(1, t / 0.4)))
        tone = filt(tone, 'lp', wah, q=2.2)
        mix_into(out, mul(tone, env_adsr(n, 0.03, 0.08, 0.85, 0.12 if not last else 0.45)), at, 0.8)
    return [reverb(out, size=0.9, decay=0.75, mix=0.18)]


def buzina_tripla():
    """Três toques de buzina de ar: acorde áspero de serras desafinadas, saturado."""
    out = zeros(1.85)
    for at, length in ((0.0, 0.2), (0.26, 0.2), (0.52, 1.0)):
        n = n_samples(length)
        tone = [0.0] * n
        for k, (base, det) in enumerate(((415.0, 1.0), (523.0, 1.004), (622.0, 0.996), (415.0, 1.007))):
            tone = add(tone, osc(lambda t, b=base, d=det: b * d * (1 - 0.015 * math.exp(-t / 0.03)), n, 'saw', phase=k * 0.17))
        tone = filt(tone, 'bp', 1400, q=0.8)
        tone = soft_clip(scale(tone, 2.4), 1.5)
        mix_into(out, mul(tone, env_adsr(n, 0.008, 0.04, 0.9, 0.04)), at)
    return [reverb(out, size=1.2, decay=0.7, mix=0.15)]


def boing_elastico():
    """Mola de desenho animado: altura oscila rápido e a oscilação vai morrendo."""
    dur = 0.95
    n = n_samples(dur)
    f = lambda t: 170 * (1 + 0.45 * math.exp(-t / 0.28) * math.sin(TAU * 13 * t)) * (1 + 0.6 * math.exp(-t / 0.05))
    tone = add(osc(f, n, 'sine'), scale(osc(lambda t: f(t) * 2.01, n, 'triangle'), 0.25))
    tone = mul(tone, env_adsr(n, 0.004, 0.1, 0.8, 0.45))
    return [tone]


def grilos():
    """Silêncio constrangedor: dois grilos alternando sobre um leve ar noturno (estéreo)."""
    dur = 2.5
    n = n_samples(dur)
    left, right = [0.0] * n, [0.0] * n
    for carrier, rate, offset, gl, gr in ((4450.0, 0.62, 0.05, 1.0, 0.35), (4900.0, 0.78, 0.37, 0.3, 0.9)):
        t0 = offset
        while t0 < dur - 0.25:
            m = n_samples(0.2)
            chirp = []
            for i in range(m):
                t = i / SR
                pulses = max(0.0, math.sin(TAU * 30 * t)) ** 2  # ~6 pulsos por gorjeio
                chirp.append(math.sin(TAU * carrier * t) * pulses * math.sin(math.pi * t / 0.2))
            start = n_samples(t0)
            for i, v in enumerate(chirp):
                if start + i < n:
                    left[start + i] += v * gl
                    right[start + i] += v * gr
            t0 += rate
    air = filt(noise(n, 41), 'lp', 900)
    air2 = filt(noise(n, 42), 'lp', 900)
    left = [l + a * 0.04 for l, a in zip(left, air)]
    right = [r + a * 0.04 for r, a in zip(right, air2)]
    return [reverb(left, 1.1, 0.7, 0.2), reverb(right, 1.15, 0.7, 0.2)]


def fanfarra_curta():
    """Tá-dá: nota curta de metais e acorde maior longo e brilhante."""
    out = zeros(1.45)

    def brass(midis, length, at, gain):
        n = n_samples(length)
        tone = [0.0] * n
        for k, m in enumerate(midis):
            f = note_hz(m)
            tone = add(tone, osc(lambda t, f=f: f * (1 + 0.004 * math.sin(TAU * 6 * t) * min(1, t / 0.15)), n, 'saw', phase=k * 0.21))
            tone = add(tone, scale(osc(lambda t, f=f: f * 1.003, n, 'saw', phase=k * 0.37), 0.5))
        tone = filt(tone, 'lp', lambda t: 900 + 3400 * min(1, t / 0.05) * (0.7 + 0.3 * math.exp(-t / 0.3)), q=1.1)
        mix_into(out, mul(tone, env_adsr(n, 0.015, 0.1, 0.8, min(0.35, length * 0.4))), at, gain)

    brass([67, 72], 0.16, 0.0, 0.6)
    brass([60, 64, 67, 72], 1.2, 0.2, 0.45)
    return [reverb(out, size=1.1, decay=0.78, mix=0.2)]


def bip_censura():
    """Bip de censura: senoide pura de 1 kHz, nível constante."""
    n = n_samples(0.8)
    return [mul(osc(lambda t: 1000.0, n), env_adsr(n, 0.004, 0.0, 1.0, 0.004))]


def clang_metal():
    """Pancada em peça de metal: parciais inarmônicos com decaimentos diferentes."""
    dur = 1.8
    n = n_samples(dur)
    partials = [(318, 1.0, 0.9), (746, 0.7, 0.7), (1187, 0.55, 0.55), (1693, 0.45, 0.42), (2311, 0.35, 0.3), (3127, 0.25, 0.2), (4402, 0.15, 0.12)]
    tone = [0.0] * n
    for k, (f, amp, tau) in enumerate(partials):
        beat = 1 + 0.002 * (k % 3)
        tone = add(tone, mul(osc(lambda t, f=f, b=beat: f * b, n, 'sine', phase=k * 0.13), scale(exp_decay(n, tau), amp)))
    strike = filt(mul(noise(n, 51), exp_decay(n, 0.006)), 'hp', 1500)
    out = add(tone, scale(strike, 0.9))
    return [reverb(out, size=1.0, decay=0.8, mix=0.2)]


def registradora():
    """Caixa registradora: alavanca mecânica, gaveta correndo e campainha brilhante."""
    out = zeros(1.25)
    for at, g in ((0.0, 0.8), (0.035, 0.5), (0.09, 0.6)):
        n = n_samples(0.03)
        clack = filt(mul(noise(n, int(at * 1000) + 61), exp_decay(n, 0.005)), 'bp', 2500, q=1.5)
        mix_into(out, clack, at, g)
    n_d = n_samples(0.22)
    drawer = filt(noise(n_d, 64), 'bp', lambda t: 700 + 900 * t / 0.22, q=1.2)
    drawer = mul(drawer, [0.6 * math.sin(math.pi * i / n_d) * (0.6 + 0.4 * math.sin(TAU * 45 * i / SR)) for i in range(n_d)])
    mix_into(out, drawer, 0.12, 0.5)
    n_b = n_samples(1.0)
    bell = [0.0] * n_b
    for f, amp, tau in ((2093, 1.0, 0.45), (2637, 0.55, 0.35), (4186, 0.35, 0.2), (5590, 0.2, 0.12)):
        bell = add(bell, mul(osc(lambda t, f=f: f, n_b), scale(exp_decay(n_b, tau), amp)))
    mix_into(out, bell, 0.22, 0.75)
    return [reverb(out, size=0.8, decay=0.7, mix=0.15)]


def stinger_suspense():
    """Golpe dramático: batida grave + cluster dissonante de cordas que cresce e some (estéreo)."""
    dur = 2.5
    n = n_samples(dur)
    hit = mul(osc(lambda t: 45 + 60 * math.exp(-t / 0.05), n), exp_decay(n, 0.4))
    hit = add(hit, scale(filt(mul(noise(n, 71), exp_decay(n, 0.05)), 'lp', 1200), 0.6))
    chans = []
    for side, seed in ((0, 72), (1, 73)):
        cluster = [0.0] * n
        for k, m in enumerate((48, 49, 54, 55, 61)):  # Dó, Ré bemol, Fá sustenido (trítono), Sol, Dó sustenido
            f = note_hz(m) * (1 + (0.003 if side else -0.003) * (k % 2 * 2 - 1))
            cluster = add(cluster, osc(lambda t, f=f: f * (1 + 0.004 * math.sin(TAU * (5 + k * 0.3) * t)), n, 'saw', phase=k * 0.19 + side * 0.31))
        cluster = filt(cluster, 'lp', lambda t: 600 + 2500 * min(1, t / 0.5), q=0.9)
        trem = [0.7 + 0.3 * math.sin(TAU * 11 * i / SR) for i in range(n)]
        cluster = mul(mul(cluster, trem), env_adsr(n, 0.02, 0.6, 0.5, 1.2))
        mixc = add(scale(hit, 1.2), scale(cluster, 0.22))
        chans.append(reverb(mixc, size=1.4 + side * 0.07, decay=0.85, mix=0.3)[:n])
    return chans


def swipe():
    """Passagem de dedo na tela: ruído filtrado subindo rápido, da esquerda para a direita."""
    dur = 0.42
    n = n_samples(dur)
    s = filt(noise(n, 81), 'bp', lambda t: 500 * (14 ** (t / dur)), q=1.4, step=16)
    s = add(s, scale(filt(noise(n, 82), 'hp', 5000), 0.15))
    env =[math.sin(math.pi * (i / n)) ** 1.4 * (0.6 + 0.4 * i / n) for i in range(n)]
    s = mul(s, env)
    return pan(s, lambda t: -0.8 + 1.6 * t / dur)


def moeda_8bit():
    """Moeda de jogo retrô: quadrada crua, nota curta e salto para uma quinta acima."""
    out = zeros(0.6)
    n1, n2 = n_samples(0.07), n_samples(0.5)
    mix_into(out, osc(lambda t: note_hz(83), n1, 'square8', duty=0.5), 0.0, 0.5)
    tone = mul(osc(lambda t: note_hz(88), n2, 'square8', duty=0.5), [max(0.0, 1 - i / n2) ** 1.3 for i in range(n2)])
    mix_into(out, tone, 0.07, 0.5)
    return [out]


def game_over_8bit():
    """Fim de jogo retrô: arpejo menor descendente em quadrada crua, nota final grave com vibrato."""
    seq = [(71, 0.14), (67, 0.14), (64, 0.14), (63, 0.14), (62, 0.14), (59, 0.75)]
    out = zeros(1.65)
    at = 0.0
    for idx, (m, length) in enumerate(seq):
        n = n_samples(length)
        last = idx == len(seq) - 1
        f = note_hz(m)
        fq = (lambda t, f=f: f * (1 + 0.02 * math.sin(TAU * 7 * t)) * (1 - 0.06 * t)) if last else (lambda t, f=f: f)
        tone = osc(fq, n, 'square8', duty=0.25 if not last else 0.5)
        tone = mul(tone, env_adsr(n, 0.002, 0.04, 0.8, 0.02 if not last else 0.4))
        mix_into(out, tone, at, 0.5)
        tri = osc(lambda t, f=f: f / 2, n, 'triangle')
        mix_into(out, mul(tri, env_adsr(n, 0.002, 0.0, 1.0, 0.02 if not last else 0.4)), at, 0.35)
        at += length + 0.01
    return [out]


def laser_8bit():
    """Disparo de laser retrô: quadrada em queda rápida de frequência."""
    n = n_samples(0.32)
    tone = osc(lambda t: 1800 * math.exp(-t / 0.07) + 110, n, 'square8', duty=0.5)
    return [mul(tone, [max(0.0, 1 - i / n) for i in range(n)])]


SOUNDS = {
    'impacto-grave-eco': impacto_grave_eco,
    'queda-grave': queda_grave,
    'erro-duplo': erro_duplo,
    'arranhao-disco': arranhao_disco,
    'trombone-triste': trombone_triste,
    'buzina-tripla': buzina_tripla,
    'boing-elastico': boing_elastico,
    'grilos': grilos,
    'fanfarra-curta': fanfarra_curta,
    'bip-censura': bip_censura,
    'clang-metal': clang_metal,
    'registradora': registradora,
    'stinger-suspense': stinger_suspense,
    'swipe': swipe,
    'moeda-8bit': moeda_8bit,
    'game-over-8bit': game_over_8bit,
    'laser-8bit': laser_8bit,
}


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--out', type=Path, default=DEFAULT_OUT, help='pasta de saída (padrão: assets/kit/sfx)')
    parser.add_argument('--only', nargs='*', help='gerar só estes nomes')
    parser.add_argument('--force', action='store_true', help='regravar arquivos que já existem')
    args = parser.parse_args()
    names = args.only or list(SOUNDS)
    unknown = [n for n in names if n not in SOUNDS]
    if unknown:
        sys.exit('Nomes desconhecidos: ' + ', '.join(unknown))
    args.out.mkdir(parents=True, exist_ok=True)
    for name in names:
        path = args.out / f'{name}.wav'
        if path.exists() and not args.force:
            print(f'pulado (já existe): {path}')
            continue
        # O bip de censura fica em nível constante até o fim; os demais ganham 40 ms de cauda suave.
        seconds = write_wav(path, SOUNDS[name](), taper=0.0 if name == 'bip-censura' else 0.04)
        print(f'{name}: {seconds:.3f} s -> {path}')


if __name__ == '__main__':
    main()
