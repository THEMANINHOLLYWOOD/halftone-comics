"""The film's sound, made from the cursor's own movement.

Quiet throughout (the piece is called PIANISSIMO): the pencil's scratch, the
pen's whisper and the brush's sweep rise and fall with how fast the cursor is
moving and sit a little left or right with it; under them, a few soft piano
notes mark each new area, and one chord resolves as the page is finished.
Everything is synthesised here; there are no samples.
"""

from __future__ import annotations

import wave

import numpy as np

from plan import HOLD_AT, OUT_AT, PENCIL_AT, TOTAL, WASH_AT
from prep import W

RATE = 48000


def band_noise(n: int, lo: float, hi: float, rng) -> np.ndarray:
    """Noise kept between two frequencies."""
    spec = np.fft.rfft(rng.standard_normal(n))
    f = np.fft.rfftfreq(n, 1 / RATE)
    edge = lambda x, at, width: 1 / (1 + np.exp(-(x - at) / width))
    spec *= edge(f, lo, lo * 0.08 + 1) * (1 - edge(f, hi, hi * 0.08 + 1))
    out = np.fft.irfft(spec, n)
    return out / (np.abs(out).max() + 1e-9)


def movement(path, tool: str, hz: int = 200):
    """How fast the cursor is working with a tool at each moment (0..1), and where across the page it is (-1..1)."""
    ts = np.arange(0, TOTAL, 1 / hz)
    pos = np.array([path.at(float(t)) for t in ts])
    speed = np.concatenate([[0.0], np.hypot(*np.diff(pos, axis=0).T) * hz])
    on = np.array([1.0 if (path.move_at(float(t)).tool == tool and path.move_at(float(t)).down) else 0.0 for t in ts])
    speed = speed * on
    top = np.percentile(speed[speed > 0], 90) if (speed > 0).any() else 1.0
    level = np.clip(speed / top, 0, 1) ** 0.8
    k = np.hanning(15)
    level = np.convolve(level, k / k.sum(), mode="same")
    pan = np.clip(pos[:, 0] / W - 0.5, -0.6, 0.6)
    t_audio = np.arange(int(TOTAL * RATE)) / RATE
    return np.interp(t_audio, ts, level), np.interp(t_audio, ts, pan)


def note(freq: float, length: float, loud: float) -> np.ndarray:
    """One soft piano-like note: a handful of partials, the high ones dying first."""
    t = np.arange(int(length * RATE)) / RATE
    out = np.zeros_like(t)
    for n in range(1, 11):
        f = freq * n * np.sqrt(1 + 0.00035 * n * n)
        if f > RATE / 2.2:
            break
        amp = (1.0 / n**1.5) * (0.55 if n > 4 else 1.0)
        out += amp * np.exp(-t * (0.9 + 0.5 * n)) * (np.sin(2 * np.pi * f * t) + 0.5 * np.sin(2 * np.pi * f * 1.0009 * t))
    attack = np.clip(t / 0.012, 0, 1)
    return out * attack * loud


def midi(n: int) -> float:
    return 440.0 * 2 ** ((n - 69) / 12)


def write(p: dict, target) -> None:
    rng = np.random.default_rng(11)
    n = int(TOTAL * RATE)
    left, right = np.zeros(n), np.zeros(n)
    path = p["path"]

    def place(sound: np.ndarray, pan: np.ndarray | float):
        nonlocal left, right
        pan = np.asarray(pan)
        left += sound * (0.5 - pan * 0.5) * 1.4
        right += sound * (0.5 + pan * 0.5) * 1.4

    # The tools.
    for tool, lo, hi, gain in (("pencil", 1900, 6200, 0.050), ("ink", 800, 2600, 0.026), ("brush", 240, 1300, 0.070), ("glaze", 2600, 7500, 0.016)):
        level, pan = movement(path, tool)
        grain = 0.75 + 0.25 * band_noise(n, 8, 40, rng)  # a hand's unevenness
        place(band_noise(n, lo, hi, rng) * level * grain * gain, pan)

    # The piano: a slow figure in D flat, one note as each area is begun, and a chord to close.
    piano = np.zeros(n + RATE * 6)

    def strike(at: float, pitch: int, loud: float, length: float = 4.5):
        i = int(at * RATE)
        s = note(midi(pitch), length, loud)
        piano[i : i + len(s)] += s[: len(piano) - i]

    strike(PENCIL_AT + 0.05, 68, 0.10)
    figure = [61, 68, 65, 72, 63, 70, 68, 73, 65, 61]
    starts = sorted(w[0] for w in p["windows"].values())
    for at, pitch in zip(starts, figure):
        strike(at + 0.05, pitch, 0.11)
    strike(WASH_AT + 0.3, 37, 0.16, 7.0)
    strike(WASH_AT + 0.3, 44, 0.11, 7.0)
    for k, pitch in enumerate([68, 65, 72, 68]):
        strike(WASH_AT + 1.6 + k * 1.45, pitch, 0.09)
    for k, pitch in enumerate([49, 56, 61, 65, 68, 73]):  # the page is done
        strike(HOLD_AT - 0.25 + k * 0.07, pitch, 0.12, 6.0)
    piano = piano[:n]
    # A small room around it.
    tail = int(1.8 * RATE)
    room = rng.standard_normal(tail) * np.exp(-np.arange(tail) / (0.45 * RATE))
    room = np.convolve(room, np.ones(24) / 24, mode="same")
    wet = np.fft.irfft(np.fft.rfft(piano, n + tail) * np.fft.rfft(room, n + tail), n + tail)[:n]
    piano = piano + 0.22 * wet / (np.abs(wet).max() + 1e-9) * np.abs(piano).max()
    place(piano, 0.0)

    # Quiet at the join, so the loop comes round without a click.
    fade = np.ones(n)
    edge = int(0.35 * RATE)
    fade[:edge] = np.linspace(0, 1, edge) ** 2
    out_from = int((OUT_AT + 0.4) * RATE)
    fade[out_from:] = np.linspace(1, 0, n - out_from) ** 1.5
    mix = np.stack([left * fade, right * fade], axis=1)
    mix = mix / (np.abs(mix).max() + 1e-9) * 10 ** (-10 / 20)  # peaks 10 dB under full scale
    with wave.open(str(target), "wb") as f:
        f.setnchannels(2)
        f.setsampwidth(2)
        f.setframerate(RATE)
        f.writeframes((mix * 32767).astype("<i2").tobytes())

