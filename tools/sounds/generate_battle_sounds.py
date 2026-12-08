"""Fabrique les sons du combat PvP (synthèse originale, aucune ressource tierce).

    python tools/sounds/generate_battle_sounds.py

Reprend les matières des boosters : bois (le maillet de l'assemblée), métal, air, nappes.
Chaque action importante superpose préparation, mouvement, impact et résonance.
"""
import numpy as np

import generate_booster_sounds as g
from generate_booster_sounds import bp, chime, crackle, curve, friction, knock, lp, modes, noise, put, reverb, silence, swell, whoosh, write

g.OUT = g.OUT.parent / "battle"
D3, A3, D4, F4, A4, E5 = 146.83, 220.0, 293.66, 349.23, 440.0, 659.25


def thump(sec, f0, f1, decay):
    """Coup grave dont la hauteur chute : le poids de l'impact."""
    t = np.arange(g.n(sec)) / g.SR
    freq = f1 + (f0 - f1) * np.exp(-t / 0.035)
    return np.sin(2 * np.pi * np.cumsum(freq) / g.SR) * np.exp(-t / decay)


def layers(sec, *parts):
    out = silence(sec)
    for src, at, gain in parts:
        put(out, src, at, gain)
    return out


def build():
    write("hover", friction(0.09, [(0, 0), (0.3, 1), (1, 0)], 1500, 5200), -22)
    write("select", layers(0.3, (knock(260), 0, 0.8), (chime(A4, 0.25, 0.09, 0.5), 0.01, 0.35)), -12)
    write("cancel", layers(0.25, (knock(150), 0, 0.6), (friction(0.2, [(0, 1), (1, 0)], 600, 2600), 0, 0.5)), -16)
    write("draw", layers(0.4, (friction(0.3, [(0, 0), (0.2, 1), (1, 0)], 900, 6000), 0, 1), (knock(320), 0.24, 0.35)), -13)
    write("grab", friction(0.18, [(0, 0), (0.4, 1), (1, 0)], 700, 3800), -15)
    write("place", layers(0.6, (thump(0.4, 170, 62, 0.09), 0, 1), (knock(130), 0, 0.7), (crackle(0.3, 90, [(0, 1), (1, 0)], 500, 2600), 0.02, 0.12)), -6)
    write("summon", reverb(layers(0.9, (whoosh(0.35, 300, 1700, [(0, 0), (0.8, 1), (1, 0)]), 0, 0.7), (thump(0.5, 190, 48, 0.14), 0.3, 1),
                                  (knock(110), 0.3, 0.8), (chime(D4, 0.6, 0.25), 0.32, 0.3), (chime(A4, 0.6, 0.22), 0.36, 0.22)), 0.8, 0.2), -6)
    write("charge", layers(0.4, (whoosh(0.38, 200, 1100, [(0, 0), (0.9, 1), (1, 0)]), 0, 1), (swell([D3, A3], 0.38, [(0, 0), (1, 1)]), 0, 0.25)), -13)
    write("lunge", whoosh(0.22, 500, 2600, [(0, 0), (0.55, 1), (1, 0)]), -9)
    write("impact-light", layers(0.3, (thump(0.2, 210, 90, 0.045), 0, 0.9), (knock(230), 0, 0.6), (bp(noise(0.04), 900, 4000) * curve(0.04, [(0, 1), (1, 0)]), 0, 0.4)), -8)
    write("impact", layers(0.6, (thump(0.45, 180, 52, 0.11), 0, 1.1), (knock(140), 0, 0.8), (bp(noise(0.09), 400, 3200) * curve(0.09, [(0, 1), (1, 0)]), 0, 0.55),
                           (crackle(0.35, 120, [(0, 1), (1, 0)], 600, 3200), 0.03, 0.15)), -4)
    write("impact-heavy", reverb(layers(1.0, (thump(0.9, 160, 34, 0.26), 0, 1.3), (knock(92), 0, 1.0), (lp(noise(0.25), 900) * curve(0.25, [(0, 1), (1, 0)]), 0, 0.8),
                                        (modes(0.7, 118, [(1, 1, 0.3), (1.51, 0.6, 0.22), (2.66, 0.35, 0.14)]), 0.01, 0.35), (crackle(0.6, 150, [(0, 1), (1, 0)], 400, 2800), 0.05, 0.18)), 0.9, 0.22), -3)
    write("shot", layers(0.45, (whoosh(0.32, 1800, 420, [(0, 0), (0.15, 1), (1, 0)]), 0, 1), (swell([A4, E5], 0.3, [(0, 1), (1, 0)]), 0, 0.18)), -10)
    write("wave", reverb(layers(0.9, (whoosh(0.6, 160, 900, [(0, 0), (0.35, 1), (1, 0)]), 0, 1), (thump(0.7, 110, 38, 0.2), 0.12, 0.9)), 0.8, 0.2), -6)
    write("heal", reverb(layers(0.9, (swell([D4, F4 * 1.06, A4], 0.8, [(0, 0), (0.45, 1), (1, 0)]), 0, 0.7), (chime(A4, 0.5, 0.2, 0.4), 0.12, 0.3),
                                (chime(D4 * 2, 0.5, 0.22, 0.4), 0.26, 0.28), (chime(E5 * 1.5, 0.4, 0.15, 0.3), 0.4, 0.18)), 0.9, 0.3), -9)
    write("shield-up", reverb(layers(0.7, (whoosh(0.25, 700, 2400, [(0, 0), (0.8, 1), (1, 0)]), 0, 0.4), (modes(0.6, 392, [(1, 1, 0.25), (2.41, 0.5, 0.18), (3.87, 0.25, 0.1)]), 0.18, 0.8)), 0.6, 0.22), -9)
    write("shield-hit", reverb(layers(0.6, (modes(0.55, 330, [(1, 1, 0.2), (1.62, 0.8, 0.16), (2.9, 0.5, 0.1), (4.3, 0.2, 0.06)]), 0, 1), (knock(200), 0, 0.5)), 0.5, 0.18), -5)
    write("buff", reverb(layers(0.6, (chime(D4, 0.4, 0.14), 0, 0.5), (chime(A4, 0.4, 0.14), 0.09, 0.5), (chime(E5, 0.45, 0.16), 0.18, 0.5)), 0.6, 0.22), -11)
    write("debuff", reverb(layers(0.7, (chime(A4, 0.4, 0.14, 0.4), 0, 0.45), (chime(311.13, 0.45, 0.18, 0.4), 0.11, 0.55), (swell([103.8, 110], 0.5, [(0, 0), (0.3, 1), (1, 0)]), 0.1, 0.5)), 0.6, 0.2), -10)
    write("prison", reverb(layers(0.8, (modes(0.4, 210, [(1, 1, 0.1), (2.7, 0.6, 0.07), (5.1, 0.35, 0.05)]), 0, 0.9), (modes(0.4, 176, [(1, 1, 0.14), (2.9, 0.6, 0.09)]), 0.16, 1), (knock(95), 0.16, 0.8)), 0.6, 0.2), -7)
    write("destroy", reverb(layers(1.0, (crackle(0.7, 260, [(0, 1), (0.4, 0.6), (1, 0)], 500, 5200, 0.25), 0.04, 0.5), (thump(0.5, 130, 40, 0.13), 0, 1),
                                   (whoosh(0.6, 900, 160, [(0, 0), (0.2, 1), (1, 0)]), 0.15, 0.55)), 0.9, 0.22), -6)
    write("energy", layers(0.4, (chime(E5, 0.25, 0.07, 0.4), 0, 0.5), (chime(E5 * 1.335, 0.25, 0.08, 0.4), 0.07, 0.45)), -15)
    write("turn", reverb(layers(1.0, (knock(165), 0, 1), (knock(165), 0.16, 0.8), (chime(D4, 0.7, 0.3), 0.18, 0.35), (chime(A4, 0.7, 0.28), 0.18, 0.25)), 0.9, 0.22), -8)
    write("turn-foe", reverb(layers(0.7, (knock(110), 0, 0.9), (swell([D3], 0.45, [(0, 0), (0.2, 1), (1, 0)]), 0.04, 0.5)), 0.7, 0.2), -13)
    victory = [(knock(150), 0, 1), (thump(0.6, 120, 50, 0.2), 0, 0.6), (swell([D3, A3, D4], 2.2, [(0, 0), (0.2, 1), (1, 0)]), 0.1, 0.5)]
    victory += [(chime(f, 1.2, 0.55), at, 0.45) for f, at in ((D4, 0.12), (A4, 0.34), (E5, 0.56), (D4 * 2, 0.86), (A4 * 2, 0.86))]
    write("victory", reverb(layers(2.5, *victory), 1.4, 0.3), -7)
    defeat = [(thump(0.9, 90, 36, 0.3), 0, 0.9), (swell([D3 / 2, D3, 174.6], 2.0, [(0, 0), (0.15, 1), (1, 0)]), 0.05, 0.7)]
    defeat += [(chime(f, 1.1, 0.5, 0.3), at, 0.4) for f, at in ((A4, 0.15), (F4, 0.55), (D4, 1.0))]
    write("defeat", reverb(layers(2.4, *defeat), 1.4, 0.3), -9)


if __name__ == "__main__":
    build()
    files = sorted(g.OUT.glob("*.wav"))
    print(f"{len(files)} fichiers, {sum(f.stat().st_size for f in files) / 1e6:.2f} Mo dans {g.OUT}")
