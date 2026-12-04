"""Fabrique les sons de l'ouverture des boosters (synthèse originale, aucune ressource tierce).

    python tools/sounds/generate_booster_sounds.py

Nécessite numpy et scipy. La graine est fixe : mêmes fichiers à chaque exécution.
Identité sonore : un coup de maillet en bois (l'assemblée) puis des lames de métal
sur le motif ré - la - mi, de plus en plus ample avec la rareté.
"""
import pathlib
import wave

import numpy as np
from scipy.signal import butter, fftconvolve, sosfilt

SR = 44100
OUT = pathlib.Path(__file__).resolve().parents[2] / "web-tcg" / "wwwroot" / "sons" / "booster"
rng = np.random.default_rng(1848)


def n(sec):
    return int(round(sec * SR))


def silence(sec):
    return np.zeros(n(sec))


def bp(x, lo, hi, order=2):
    return sosfilt(butter(order, [lo, hi], "bandpass", fs=SR, output="sos"), x)


def lp(x, f, order=2):
    return sosfilt(butter(order, f, "lowpass", fs=SR, output="sos"), x)


def hp(x, f, order=2):
    return sosfilt(butter(order, f, "highpass", fs=SR, output="sos"), x)


def noise(sec):
    return rng.standard_normal(n(sec))


def put(dst, src, at, gain=1.0):
    i = n(at)
    if i >= len(dst):
        return dst
    j = min(len(dst), i + len(src))
    dst[i:j] += src[: j - i] * gain
    return dst


def curve(sec, points):
    """Enveloppe par morceaux : [(temps relatif 0..1, niveau), ...]."""
    t = np.linspace(0, 1, n(sec))
    return np.interp(t, [p[0] for p in points], [p[1] for p in points])


# ---------- Matières ----------

def grain(freq, decay):
    """Un claquement de film métallisé : bruit très bref qui résonne."""
    x = noise(decay * 6) * np.exp(-np.arange(n(decay * 6)) / (decay * SR))
    return bp(x, freq * 0.75, min(freq * 1.35, 17000), 1)


def crackle(sec, rate, envelope, lo=1800, hi=9000, body=0.0):
    """Froissement : claquements aléatoires dont l'énergie suit une loi de puissance."""
    out = silence(sec)
    env = curve(sec, envelope)
    t = 0.0
    while t < sec:
        t += rng.exponential(1.0 / rate)
        i = n(t)
        if i >= len(out):
            break
        amp = min(rng.pareto(2.2) + 0.15, 3.0) * env[i]
        freq = np.exp(rng.uniform(np.log(lo), np.log(hi)))
        put(out, grain(freq, rng.uniform(0.0006, 0.004)), t, amp)
    if body:
        out += bp(noise(sec), 900, 4200) * env * body
    return out


def friction(sec, envelope, lo, hi, roughness=0.35, rate=55):
    """Carton qui glisse : bruit coloré dont le grain varie doucement."""
    wobble = lp(noise(sec), rate)
    wobble /= np.max(np.abs(wobble)) + 1e-9
    return bp(noise(sec), lo, hi) * curve(sec, envelope) * (1 + roughness * wobble)


def whoosh(sec, f0, f1, envelope, width=0.7):
    """Air déplacé : bruit passé par un filtre dont la fréquence glisse."""
    x = noise(sec)
    out = np.zeros_like(x)
    low = band = 0.0
    freqs = np.geomspace(f0, f1, len(x))
    for i, sample in enumerate(x):
        f = 2 * np.sin(np.pi * freqs[i] / SR)
        low += f * band
        high = sample - low - width * band
        band += f * high
        out[i] = band
    return out * curve(sec, envelope)


def modes(sec, base, partials):
    """Synthèse modale : [(rapport, niveau, durée de décroissance), ...]."""
    t = np.arange(n(sec)) / SR
    out = np.zeros_like(t)
    for ratio, gain, decay in partials:
        f = base * ratio
        if f > 15000:
            continue
        out += gain * np.sin(2 * np.pi * f * t + rng.uniform(0, 6.28)) * np.exp(-t / decay)
    attack = n(0.003)
    out[:attack] *= np.linspace(0, 1, attack)
    return out


def knock(pitch=185.0):
    """Maillet sur bois."""
    body = modes(0.22, pitch, [(1, 1.0, 0.045), (2.32, 0.45, 0.022), (3.9, 0.2, 0.012)])
    click = bp(noise(0.012), 1200, 4500) * curve(0.012, [(0, 1), (1, 0)])
    return put(body, click, 0, 0.35)


def chime(freq, sec=1.2, decay=0.5, bright=1.0):
    """Lame de métal douce, partiels légèrement inharmoniques."""
    return modes(sec, freq, [
        (1, 1.0, decay), (1.003, 0.5, decay * 0.9), (2.01, 0.28 * bright, decay * 0.55),
        (2.76, 0.18 * bright, decay * 0.35), (5.4, 0.06 * bright, decay * 0.18),
    ])


def swell(freqs, sec, envelope):
    """Nappe chaude : sinus désaccordés."""
    t = np.arange(n(sec)) / SR
    out = np.zeros_like(t)
    for f in freqs:
        for detune in (0.997, 1.0, 1.0035):
            out += np.sin(2 * np.pi * f * detune * t + rng.uniform(0, 6.28))
    return out / (3 * len(freqs)) * curve(sec, envelope)


def room(sec, damp=5200):
    ir = noise(sec) * np.exp(-np.arange(n(sec)) / (sec * 0.22 * SR))
    ir = lp(ir, damp)
    ir[: n(0.012)] = 0
    return ir / np.sqrt(np.sum(ir**2))


def reverb(x, sec=1.2, wet=0.25, stereo=False):
    tail = silence(sec)
    dry = np.concatenate([x, tail])
    channels = 2 if stereo else 1
    out = []
    for _ in range(channels):
        wet_signal = fftconvolve(x, room(sec))[: len(dry)]
        wet_signal = np.pad(wet_signal, (0, len(dry) - len(wet_signal)))
        out.append(dry + wet_signal * wet)
    return np.stack(out, axis=1) if stereo else out[0]


def write(name, x, peak_db, fade_out=0.015, lowpass=13500, loop=False):
    x = np.atleast_2d(x.T).T.astype(float)  # (échantillons, canaux)
    # Une boucle est filtrée avant le raccord : filtrer après recréerait une couture.
    if not loop:
        for c in range(x.shape[1]):
            x[:, c] = lp(hp(x[:, c], 55), lowpass)
    if not loop:
        # Coupe le silence de fin puis adoucit les deux bords.
        level = np.max(np.abs(x), axis=1)
        last = np.nonzero(level > np.max(level) * 0.004)[0]
        x = x[: min(len(x), last[-1] + n(0.02))] if len(last) else x
        fi, fo = n(0.002), min(n(fade_out), len(x))
        x[:fi] *= np.linspace(0, 1, fi)[:, None]
        x[-fo:] *= np.linspace(1, 0, fo)[:, None]
    # Saturation douce des rares pics de grain, puis normalisation.
    x /= np.max(np.abs(x)) + 1e-9
    x = np.tanh(x * 1.25) / np.tanh(1.25)
    x *= 10 ** (peak_db / 20)
    OUT.mkdir(parents=True, exist_ok=True)
    with wave.open(str(OUT / f"{name}.wav"), "wb") as w:
        w.setnchannels(x.shape[1])
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((x * 32767).astype("<i2").tobytes())


def make_loop(x, overlap):
    """Fond la fin dans le début pour une boucle sans couture."""
    k = n(overlap)
    head, tail = x[:k].copy(), x[-k:]
    ramp = np.linspace(0, 1, k)
    out = x[:-k].copy()
    out[:k] = head * np.sqrt(ramp) + tail * np.sqrt(1 - ramp)
    return out


# ---------- Interface ----------

def ui():
    write("ui-hover", crackle(0.09, 260, [(0, 0.2), (0.3, 1), (1, 0)], 2500, 8000) , -20)
    tick = put(silence(0.12), knock(430), 0, 0.8)
    write("ui-click", tick, -13)


# ---------- Emballage ----------

def pack():
    x = silence(0.55)
    put(x, crackle(0.4, 700, [(0, 0.3), (0.15, 1), (1, 0)], body=0.08), 0)
    put(x, whoosh(0.45, 300, 1100, [(0, 0), (0.4, 1), (1, 0)]), 0.02, 0.12)
    put(x, knock(120), 0.01, 0.25)
    write("pack-select", reverb(x, 0.35, 0.12), -8)

    x = silence(0.8)
    put(x, whoosh(0.75, 220, 2600, [(0, 0), (0.7, 1), (1, 0)], 0.5), 0)
    put(x, modes(0.8, 62, [(1, 1, 0.3), (2, 0.3, 0.15)]) * curve(0.8, [(0, 0), (0.6, 1), (1, 0)]), 0, 0.5)
    write("transition", reverb(x, 0.6, 0.18), -9)

    for i, rate in enumerate((420, 560, 340), 1):
        dur = 0.28 + 0.06 * i
        write(f"crinkle-{i}", crackle(dur, rate, [(0, 0.2), (0.25, 1), (0.6, 0.5), (1, 0)], body=0.05), -11)

    # Rupture initiale : tension brève puis claquement sec.
    x = silence(0.32)
    put(x, crackle(0.09, 500, [(0, 0.05), (1, 0.7)], 1200, 6000), 0, 0.6)
    put(x, grain(2400, 0.006), 0.09, 4.0)
    put(x, grain(5200, 0.003), 0.093, 2.5)
    put(x, modes(0.15, 210, [(1, 1, 0.03), (2.4, 0.4, 0.015)]), 0.09, 0.6)
    put(x, crackle(0.14, 800, [(0, 1), (1, 0)]), 0.095, 0.7)
    write("tear-start", x, -6)

    # Boucle de déchirure : son volume et sa vitesse suivent le doigt.
    x = crackle(2.2, 900, [(0, 1), (1, 1)], 2000, 8500)
    x += friction(2.2, [(0, 1), (1, 1)], 1500, 6500, 0.8, 38) * 0.16
    x += friction(2.2, [(0, 1), (1, 1)], 350, 900, 0.6, 20) * 0.07
    write("tear-loop", make_loop(lp(hp(x, 55), 12000), 0.2), -9, loop=True)

    for i, f in enumerate((2600, 3900, 5400), 1):
        t = silence(0.06)
        put(t, grain(f, 0.0025), 0.002, 2.5)
        put(t, grain(f * 1.4, 0.0015), 0.012 + 0.004 * i, 1.2)
        write(f"tear-tick-{i}", t, -12)

    x = silence(0.7)
    put(x, crackle(0.2, 1400, [(0, 1), (0.4, 0.8), (1, 0)], 1500, 9000, 0.12), 0)
    put(x, grain(1900, 0.008), 0.15, 5.0)
    put(x, knock(95), 0.15, 0.55)
    put(x, whoosh(0.3, 2400, 600, [(0, 0), (0.2, 1), (1, 0)]), 0.14, 0.1)
    put(x, crackle(0.35, 220, [(0, 0.6), (1, 0)]), 0.2, 0.4)
    write("tear-final", reverb(x, 0.5, 0.12), -4)

    x = silence(0.75)
    flutter = (1 + 0.8 * np.sin(2 * np.pi * np.linspace(0, 9, n(0.65)))) / 2
    put(x, crackle(0.65, 330, [(0, 0.8), (1, 0)]) * flutter, 0)
    put(x, whoosh(0.5, 900, 350, [(0, 0), (0.3, 1), (1, 0)]), 0.02, 0.1)
    write("strip-fly", x, -13)

    x = silence(0.7)
    put(x, whoosh(0.45, 700, 180, [(0, 0), (0.6, 1), (1, 0)]), 0, 0.16)
    put(x, crackle(0.2, 480, [(0, 1), (1, 0)], 1400, 6000), 0.38)
    put(x, knock(80), 0.39, 0.3)
    write("pack-drop", reverb(x, 0.35, 0.1), -13)


# ---------- Cartes ----------

def cards():
    x = silence(0.85)
    put(x, friction(0.7, [(0, 0), (0.25, 0.7), (0.7, 1), (1, 0)], 900, 5200, 0.55), 0)
    put(x, crackle(0.6, 140, [(0, 0.8), (1, 0.1)]), 0.02, 0.22)
    for i in range(5):  # les tranches qui se recalent
        put(x, grain(1800 + i * 240, 0.003), 0.6 + i * 0.022, 0.5 - i * 0.05)
    write("cards-extract", reverb(x, 0.3, 0.08), -10)

    for i, (dur, hi) in enumerate(((0.22, 5200), (0.26, 4400), (0.19, 6000)), 1):
        x = friction(dur, [(0, 0), (0.3, 1), (1, 0)], 1100, hi, 0.45)
        write(f"card-slide-{i}", x, -15)

    for i, f in enumerate((1.0, 1.08, 0.93), 1):
        x = silence(0.3)
        put(x, friction(0.14, [(0, 0), (0.7, 1), (1, 0.2)], 1400 * f, 7000, 0.3), 0, 0.5)
        put(x, grain(2100 * f, 0.004), 0.13, 1.6)
        put(x, knock(240 * f), 0.132, 0.45)
        write(f"card-flip-{i}", reverb(x, 0.2, 0.07), -10)

    x = silence(0.2)
    put(x, knock(150), 0, 0.7)
    put(x, friction(0.07, [(0, 1), (1, 0)], 900, 3800), 0, 0.5)
    write("card-place", x, -16)


# ---------- Révélations ----------

D3, A3, D4, A4, D5, F5s, A5, B5, D6, E6, F6s, A6 = (
    146.83, 220.0, 293.66, 440.0, 587.33, 739.99, 880.0, 987.77, 1174.66, 1318.51, 1479.98, 1760.0)


def reveal(name, notes, spacing, decay, length, peak, wet=0.25, bright=1.0,
           knocks=1, pad=(), pad_gain=0.0, air=0.0, glints=0, low=0.0):
    x = silence(length)
    start = 0.0
    for k in range(knocks):
        put(x, knock(165 - 20 * k), k * 0.13, 0.55)
        start = k * 0.13 + 0.025
    for i, f in enumerate(notes):
        put(x, chime(f, length, decay, bright), start + i * spacing, 0.42 * (1 - i * 0.05))
    if pad:
        put(x, swell(pad, length, [(0, 0), (0.12, 1), (0.5, 0.7), (1, 0)]), 0, pad_gain)
    if air:
        put(x, hp(whoosh(length * 0.7, 1600, 7500, [(0, 0), (0.35, 1), (1, 0)], 0.35), 900), 0, air)
    for _ in range(glints):
        f = rng.choice([D6, E6, F6s, A6]) * (1 if rng.random() < 0.6 else 2)
        put(x, chime(f, 0.35, 0.09, 0.4), rng.uniform(0.15, length * 0.65), rng.uniform(0.03, 0.09))
    if low:
        t = np.arange(n(0.7)) / SR
        boom = np.sin(2 * np.pi * (48 * t + 40 * 0.08 * (1 - np.exp(-t / 0.08)))) * np.exp(-t / 0.22)
        put(x, boom, 0, low)
    write(f"reveal-{name}", reverb(x, min(2.0, length), wet, stereo=True), peak, fade_out=0.3, lowpass=12000)


def reveals():
    reveal("common", [D5], 0, 0.12, 0.35, -15, wet=0.12, bright=0.5)
    reveal("rare", [D5, A5], 0.07, 0.24, 0.6, -12, wet=0.18, bright=0.7)
    reveal("leader", [D4, A4, D5, A5], 0.06, 0.45, 1.1, -9, knocks=2, pad=(D3, A3), pad_gain=0.25, bright=0.8)
    reveal("super-rare", [D5, A5, E6], 0.085, 0.42, 1.1, -9, wet=0.3, air=0.05, glints=6)
    reveal("ultra-rare", [D5, F5s, A5, D6, E6], 0.08, 0.6, 1.6, -7, wet=0.35, pad=(D3, D4, A4), pad_gain=0.3,
           air=0.07, glints=10, low=0.45)
    reveal("alternate-art", [A5, E6, B5, F6s, A6], 0.11, 0.55, 1.7, -8, wet=0.45, pad=(A3, E6 / 4),
           pad_gain=0.2, air=0.12, glints=14, bright=0.6)
    reveal("full-art", [D4, A4, E6 / 2, B5, D6, F6s], 0.1, 0.8, 2.2, -7, wet=0.45, pad=(D3, A3, D4, E6 / 4),
           pad_gain=0.34, air=0.12, glints=18, low=0.45)
    reveal("secret", [D4, A4, D5, A5, E6, A6], 0.15, 1.0, 2.8, -6, wet=0.5, knocks=2,
           pad=(D3 / 2, D3, A3, D4), pad_gain=0.45, air=0.1, glints=24, low=0.6)

    x = silence(1.4)
    for i, f in enumerate((D4, A4, D5, E6 / 2)):
        put(x, chime(f, 1.3, 0.55, 0.45), i * 0.035, 0.3)
    put(x, swell((D3, A3), 1.3, [(0, 0), (0.3, 1), (1, 0)]), 0, 0.2)
    write("summary", reverb(x, 1.0, 0.3, stereo=True), -12, fade_out=0.3, lowpass=10000)


# ---------- Ambiance (désactivée par défaut) ----------

def ambience():
    sec = 12.0
    t = np.arange(n(sec)) / SR
    x = np.zeros_like(t)
    # Fréquences ramenées à un nombre entier de cycles : la boucle se referme exactement.
    for f, gain, lfo in ((D3 / 2, 0.5, 1), (D3, 0.35, 2), (A3, 0.22, 3), (D4, 0.08, 2), (E6 / 4, 0.05, 1)):
        f = round(f * sec) / sec
        x += gain * np.sin(2 * np.pi * f * t) * (0.7 + 0.3 * np.sin(2 * np.pi * lfo * t / sec))
    breath = bp(noise(sec + 0.5), 200, 900)
    x += make_loop(breath, 0.5)[: len(x)] * 0.05
    OUT.mkdir(parents=True, exist_ok=True)
    x = x / np.max(np.abs(x)) * 10 ** (-17 / 20)
    with wave.open(str(OUT / "ambience.wav"), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((x * 32767).astype("<i2").tobytes())


if __name__ == "__main__":
    ui()
    pack()
    cards()
    reveals()
    ambience()
    files = sorted(OUT.glob("*.wav"))
    print(f"{len(files)} fichiers, {sum(f.stat().st_size for f in files) / 1e6:.2f} Mo dans {OUT}")
