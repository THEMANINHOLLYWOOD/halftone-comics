"""The film's sound, made from the cursor's own movement.

Quiet throughout (the piece is called PIANISSIMO): the pencil's scratch, the
pen's whisper and the brush's sweep rise and fall with how fast the cursor is
moving and sit a little left or right with it; under them, a few soft piano
notes mark each new area, and one chord resolves as the page is finished.
Everything is synthesised here; there are no samples.

Like the picture, the sound is a loop: it is exactly as long as the film, every
texture repeats over that length, and whatever is still ringing at the end
carries on at the start. So the last sample runs into the first with no click.
"""

from __future__ import annotations

import wave

import numpy as np

from plan import FPS, FRAMES, HOLD_AT, PENCIL_AT, T_WASH, TOTAL, WASH_AT
from prep import W

RATE = 48000
SAMPLES = FRAMES * RATE // FPS


def band_noise(n: int, lo: float, hi: float, rng) -> np.ndarray:
    """Noise kept between two frequencies. Made in the frequency domain, so it repeats seamlessly every n samples."""
    spec = np.fft.rfft(rng.standard_normal(n))
    f = np.fft.rfftfreq(n, 1 / RATE)
    edge = lambda x, at, width: 1 / (1 + np.exp(-(x - at) / width))
    spec *= edge(f, lo, lo * 0.08 + 1) * (1 - edge(f, hi, hi * 0.08 + 1))
    out = np.fft.irfft(spec, n)
    return out / (np.abs(out).max() + 1e-9)


def movement(path, tools: dict, hz: int = 240):
    """How fast the cursor is working with a tool at each moment (0..1), and where across the page it is (-1..1).
    Both are taken round the loop, so they end as they begin."""
    n = int(round(TOTAL * hz))
    ts = np.arange(n) / hz
    pos = path.many(ts)
    speed = np.hypot(*(np.roll(pos, -1, axis=0) - np.roll(pos, 1, axis=0)).T) * hz / 2
    on = sum(path.working(tool, ts) * share for tool, share in tools.items())
    speed = speed * on
    top = np.percentile(speed[speed > 0], 90) if (speed > 0).any() else 1.0
    level = np.clip(speed / top, 0, 1) ** 0.8
    k = np.hanning(19)
    level = np.convolve(np.concatenate([level[-9:], level, level[:9]]), k / k.sum(), mode="valid")
    pan = np.clip(pos[:, 0] / W - 0.5, -0.6, 0.6)
    t_audio = np.arange(SAMPLES) / RATE
    return np.interp(t_audio, ts, level, period=TOTAL), np.interp(t_audio, ts, pan, period=TOTAL)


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
    release = np.clip((length - t) / 0.25, 0, 1) ** 2  # what little is left at the end of a note is let go, not cut
    return out * attack * release * loud


def midi(n: int) -> float:
    return 440.0 * 2 ** ((n - 69) / 12)


def mix(p: dict) -> np.ndarray:
    """The whole soundtrack: SAMPLES x 2, peaks 10 dB under full scale."""
    rng = np.random.default_rng(11)
    n = SAMPLES
    left, right = np.zeros(n), np.zeros(n)
    path = p["path"]

    def place(sound: np.ndarray, pan: np.ndarray | float):
        nonlocal left, right
        pan = np.asarray(pan)
        left += sound * (0.5 - pan * 0.5) * 1.4
        right += sound * (0.5 + pan * 0.5) * 1.4

    # The tools. (The pencil is quieter while it only roughs lines in around the cursor.)
    for tools, lo, hi, gain in (({"pencil": 1.0, "rough": 0.7}, 1900, 6200, 0.050), ({"ink": 1.0}, 800, 2600, 0.026),
                                ({"brush": 1.0}, 240, 1300, 0.070), ({"glaze": 1.0}, 2600, 7500, 0.016)):
        level, pan = movement(path, tools)
        grain = 0.75 + 0.25 * band_noise(n, 8, 40, rng)  # a hand's unevenness
        place(band_noise(n, lo, hi, rng) * level * grain * gain, pan)

    # The piano: a slow figure in D flat, one note as each area is begun, and a chord to close.
    piano = np.zeros(n)

    def strike(at: float, pitch: int, loud: float, length: float = 4.5):
        s = note(midi(pitch), length, loud)
        # A note still ringing at the film's end rings on at its start.
        np.add.at(piano, (int(at * RATE) + np.arange(len(s))) % n, s)

    strike(PENCIL_AT + 0.05, 68, 0.10)
    figure = [61, 68, 65, 72, 63, 70, 68, 73, 65, 61]
    starts = sorted(w[0] for w in p["windows"].values())
    for at, pitch in zip(starts, figure):
        strike(at + 0.05, pitch, 0.11)
    strike(WASH_AT + 0.3, 37, 0.16, 7.0)
    strike(WASH_AT + 0.3, 44, 0.11, 7.0)
    for k, pitch in enumerate([68, 65, 72, 68]):
        strike(WASH_AT + 1.4 + k * (T_WASH - 1.6) / 4, pitch, 0.09)
    for k, pitch in enumerate([49, 56, 61, 65, 68, 73]):  # the page is done
        strike(HOLD_AT - 0.25 + k * 0.07, pitch, 0.12, 6.0)
    # A small room around it (its echo, too, goes round the loop).
    tail = int(1.8 * RATE)
    room = rng.standard_normal(tail) * np.exp(-np.arange(tail) / (0.45 * RATE))
    room = np.convolve(room, np.ones(24) / 24, mode="same")
    wet = np.fft.irfft(np.fft.rfft(piano) * np.fft.rfft(room, n), n)
    piano = piano + 0.22 * wet / (np.abs(wet).max() + 1e-9) * np.abs(piano).max()
    place(piano, 0.0)

    out = np.stack([left, right], axis=1)
    return out / (np.abs(out).max() + 1e-9) * 10 ** (-10 / 20)


def write(p: dict, target) -> None:
    with wave.open(str(target), "wb") as f:
        f.setnchannels(2)
        f.setsampwidth(2)
        f.setframerate(RATE)
        f.writeframes(np.round(mix(p) * 32767).astype("<i2").tobytes())
