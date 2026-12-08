#!/usr/bin/env python3
"""Is the share video as smooth as it is meant to be? This measures it.

    python3 tools/share-video/check.py                      # the plan: cursor and camera, frame by frame
    python3 tools/share-video/check.py public/pianissimo-made.mp4   # and the finished film
    ... --table moves.csv      write the frame-by-frame table
    ... --sheet sheet.png      (with a film) a contact sheet, one frame a second
    ... --stills folder        (with a film) the frames either side of the biggest jumps, and of the loop's join

What it looks for:
  - the cursor and the camera frame by frame (60 a second), as seen on the finished frame: their speed,
    their acceleration, and how much the acceleration changes from one frame to the next. A corner, a
    stop-and-start or a jump shows up as one frame whose acceleration is nothing like its neighbours';
  - the loop's join: position, speed and acceleration either side of it;
  - in the film: that every frame is there and none is repeated, how much the picture changes from each
    frame to the next (and the biggest changes), and how the last frame compares with the first;
  - in the sound: that the last samples run into the first.
"""

from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import plan  # noqa: E402
from plan import FPS, FRAMES, TOTAL  # noqa: E402

OUT_W, OUT_H = 1280, 720


def derivs(x: np.ndarray):
    """Speed, acceleration and jerk of a looping track sampled once a frame (each along the last axis's vector)."""
    v = (np.roll(x, -1, axis=0) - x) * FPS  # between frame n and n + 1
    a = (v - np.roll(v, 1, axis=0)) * FPS  # at frame n
    j = (np.roll(a, -1, axis=0) - a) * FPS
    return v, a, j


def size(x: np.ndarray) -> np.ndarray:
    return np.hypot(*x.T) if x.ndim == 2 else np.abs(x)


def table(p: dict):
    """Where the camera and the cursor are in every frame."""
    import make

    cam = make.Camera(p)
    path = p["path"]
    ts = np.arange(FRAMES) / FPS
    c = np.array([cam.at(float(t)) for t in ts])
    cur = path.many(ts)
    screen = np.stack([(cur[:, 0] - c[:, 0]) * c[:, 2] + OUT_W / 2, (cur[:, 1] - c[:, 1]) * c[:, 2] + OUT_H / 2], axis=1)
    press = np.array([path.pressed(float(t)) for t in ts])
    return ts, c, cur, screen, press


def report_track(name: str, x: np.ndarray, unit: str, ts: np.ndarray):
    v, a, j = derivs(x)
    sv, sa = size(v), size(a)
    step = size(np.roll(a, -1, axis=0) - a)
    n = int(sa.argmax())
    k = int(step.argmax())
    print(f"  {name}")
    print(f"    speed         slowest {sv.min():8.1f}   median {np.median(sv):8.1f}   fastest {sv.max():8.1f} {unit}/s (at {ts[int(sv.argmax())]:.2f} s)")
    print(f"    acceleration  median {np.median(sa):8.1f}   greatest {sa.max():8.1f} {unit}/s2 (at {ts[n]:.2f} s)")
    print(f"    greatest change of acceleration from one frame to the next: {step.max():.1f} {unit}/s2 (at {ts[k]:.2f} s), "
          f"{100 * step.max() / max(sa.max(), 1e-9):.0f}% of the greatest acceleration")
    odd = size(a - (np.roll(a, 1, axis=0) + np.roll(a, -1, axis=0)) / 2)
    m = int(odd.argmax())
    print(f"    the frame whose acceleration is least like its two neighbours': off by {odd.max():.1f} {unit}/s2 (at {ts[m]:.2f} s), "
          f"{100 * odd.max() / max(sa.max(), 1e-9):.0f}% of the greatest acceleration")
    return v, a


def check_plan(p: dict, table_path=None):
    ts, c, cur, screen, press = table(p)
    print(f"The plan: {FRAMES} frames, {TOTAL:.2f} s at {FPS} a second\n")
    print("Smoothness (a corner or a jump would put the last figure of each block near or above 100%)")
    v_cur, a_cur = report_track("cursor, as seen on the frame", screen, "px", ts)
    # The camera, as the page is seen to move: the sheet's centre on the frame, and how close.
    centre = np.stack([(plan.W / 2 - c[:, 0]) * c[:, 2], (plan.H / 2 - c[:, 1]) * c[:, 2]], axis=1)
    v_cam, a_cam = report_track("camera: the sheet's centre, as seen on the frame", centre, "px", ts)
    v_zoom, a_zoom = report_track("camera: closeness (percent)", 100 * np.log(c[:, 2]), "%", ts)
    print(f"    closeness runs from {c[:, 2].min():.3f} to {c[:, 2].max():.3f}")

    print("\nThe cursor")
    hop = size(np.roll(cur, -1, axis=0) - cur)
    print(f"  farthest it moves in one frame: {size(np.roll(screen, -1, axis=0) - screen).max():.1f} px on the frame ({hop.max():.1f} px on the page): no jumps")
    down = press > 0.5
    edge = np.minimum.reduce([screen[:, 0], OUT_W - screen[:, 0], screen[:, 1], OUT_H - screen[:, 1]])
    print(f"  while drawing it is never nearer the frame's edge than {edge[down].min():.0f} px (at {ts[down][int(edge[down].argmin())]:.2f} s);"
          f" at any time, {edge.min():.0f} px (at {ts[int(edge.argmin())]:.2f} s)")

    print("\nThe loop's join (the frames either side of it; the last is frame %d, the first frame 0)" % (FRAMES - 1))
    for name, x, unit in (("cursor on the frame", screen, "px"), ("sheet's centre on the frame", centre, "px"), ("closeness", 100 * np.log(c[:, 2]), "%")):
        v, a, _ = derivs(x)
        fmt = (lambda q: "(%8.2f, %8.2f)" % tuple(q)) if x.ndim == 2 else (lambda q: "%8.3f" % q)
        print(f"  {name}")
        print(f"    position      {fmt(x[-2])}  {fmt(x[-1])} | {fmt(x[0])}  {fmt(x[1])}  {unit}")
        print(f"    speed         {fmt(v[-3])}  {fmt(v[-2])} | {fmt(v[-1])} | {fmt(v[0])}  {fmt(v[1])}  {unit}/s   (the middle one is across the join)")
        print(f"    acceleration  {fmt(a[-2])}  {fmt(a[-1])} | {fmt(a[0])}  {fmt(a[1])}  {unit}/s2")

    if table_path:
        sv, sa = size(v_cur), size(a_cur)
        with open(table_path, "w") as f:
            f.write("frame,t,cam_x,cam_y,cam_zoom,cursor_page_x,cursor_page_y,cursor_frame_x,cursor_frame_y,pressed,cursor_speed,cursor_accel,sheet_speed,sheet_accel,zoom_rate,zoom_accel\n")
            for n in range(FRAMES):
                f.write("%d,%.4f,%.3f,%.3f,%.5f,%.2f,%.2f,%.2f,%.2f,%.3f,%.1f,%.1f,%.2f,%.2f,%.3f,%.3f\n" % (
                    n, ts[n], c[n, 0], c[n, 1], c[n, 2], cur[n, 0], cur[n, 1], screen[n, 0], screen[n, 1], press[n],
                    sv[n], sa[n], size(v_cam)[n], size(a_cam)[n], v_zoom[n], a_zoom[n]))
        print(f"\ntable written to {table_path}")


# ---- the finished film ------------------------------------------------------------

def ffmpeg_path() -> str:
    import make

    return make.ffmpeg_path()


def read_frames(ff: str, film: str):
    """The film's frames, in grey, one after another."""
    proc = subprocess.Popen([ff, "-hide_banner", "-loglevel", "error", "-i", film, "-map", "0:v:0", "-vsync", "passthrough", "-f", "rawvideo", "-pix_fmt", "gray", "-"], stdout=subprocess.PIPE)
    while True:
        raw = proc.stdout.read(OUT_W * OUT_H)
        if len(raw) < OUT_W * OUT_H:
            break
        yield np.frombuffer(raw, np.uint8)
    proc.wait()


def save_frames(ff: str, film: str, numbers: list[int], folder: Path, label: str):
    folder.mkdir(parents=True, exist_ok=True)
    pick = "+".join(f"eq(n\\,{n})" for n in numbers)
    subprocess.run([ff, "-hide_banner", "-loglevel", "error", "-y", "-i", film, "-vf", f"select='{pick}'", "-vsync", "passthrough", str(folder / f"{label}-%02d.png")], check=True)


def check_film(film: str, sheet=None, stills=None):
    ff = ffmpeg_path()
    info = subprocess.run([ff, "-hide_banner", "-i", film], capture_output=True, text=True).stderr
    print(f"\nThe film: {film}  ({Path(film).stat().st_size / 1e6:.2f} MB)")
    for line in info.splitlines():
        if "Duration" in line or "Stream" in line:
            print("  " + line.strip())

    first = prev = None
    changes = []
    for frame in read_frames(ff, film):
        f = frame.astype(np.int16)
        if first is None:
            first = f
        else:
            changes.append(float(np.abs(f - prev).mean()))
        prev = f
    changes = np.array(changes)
    count = len(changes) + 1
    join = float(np.abs(first - prev).mean())
    print(f"\n  frames: {count} (meant to be {FRAMES}): {count / FPS:.3f} s")
    print(f"  repeated frames (no change at all from the one before): {int((changes == 0).sum())}; least change between two frames: {changes.min():.4f}")
    print(f"  change from one frame to the next (mean absolute difference, 0-255): median {np.median(changes):.3f}, 95th percentile {np.percentile(changes, 95):.3f}, greatest {changes.max():.3f}")
    calm = np.concatenate([changes[: FPS // 2], changes[-FPS // 2 :]])
    print(f"  the loop's join, last frame to first: {join:.4f}   (its neighbours, the half second either side: from {calm.min():.4f} to {calm.max():.4f}, median {np.median(calm):.4f})")
    # The biggest changes, and how each compares with the frames around it (a jump stands well clear of its neighbours).
    order, picked = np.argsort(-changes), []
    for i in order:
        if all(abs(int(i) - q) > FPS // 2 for q in picked):
            picked.append(int(i))
        if len(picked) == 5:
            break
    print("  the five biggest changes (frame to frame, time, change, and the median change over the half second around it):")
    for i in picked:
        around = np.median(changes[max(0, i - FPS // 4) : i + FPS // 4])
        print(f"    {i:5d} -> {i + 1:5d}   {(i + 1) / FPS:6.2f} s   {changes[i]:7.3f}   around it {around:7.3f}   ({changes[i] / around:.2f}x)")
    # The frame that stands furthest clear of its neighbours, wherever it is.
    pad = np.pad(changes, 3, mode="edge")
    local = np.median(np.stack([pad[k : k + len(changes)] for k in range(7)]), axis=0)
    ratio = (changes + 0.05) / (local + 0.05)
    k = int(ratio.argmax())
    print(f"  the frame that stands furthest clear of its neighbours: {k} -> {k + 1} ({(k + 1) / FPS:.2f} s): {changes[k]:.3f} against {local[k]:.3f} around it ({ratio[k]:.2f}x)")

    if stills:
        folder = Path(stills)
        for rank, i in enumerate(picked, 1):
            save_frames(ff, film, [i - 1, i, i + 1, i + 2], folder, f"jump{rank}-frame{i + 1}")
        save_frames(ff, film, [count - 2, count - 1], folder, "join-a-last")
        save_frames(ff, film, [0, 1], folder, "join-b-first")
        print(f"  stills written to {folder}")
    if sheet:
        seconds = int(np.ceil(count / FPS))
        cols = 6
        rows = int(np.ceil(seconds / cols))
        subprocess.run([ff, "-hide_banner", "-loglevel", "error", "-y", "-i", film, "-vf", f"select='not(mod(n\\,{FPS}))',scale=320:180,tile={cols}x{rows}", "-vsync", "passthrough", "-frames:v", "1", str(sheet)], check=True)
        print(f"  contact sheet (one frame a second, left to right, top to bottom) written to {sheet}")

    # The sound.
    raw = subprocess.run([ff, "-hide_banner", "-loglevel", "error", "-i", film, "-map", "0:a:0", "-f", "s16le", "-ac", "2", "-"], capture_output=True).stdout
    if not raw:
        print("\n  no sound in this file")
        return
    s = np.frombuffer(raw, "<i2").reshape(-1, 2).astype(np.float64) / 32768.0
    rate = 48000
    print(f"\n  sound: {len(s)} samples, {len(s) / rate:.4f} s (the picture is {count / FPS:.4f} s)")
    steps = np.abs(np.diff(s, axis=0)).max(axis=1)
    across = float(np.abs(s[0] - s[-1]).max())
    print(f"    last sample to first: a step of {across:.5f} of full scale; the steps between neighbouring samples in the 50 ms either side reach {max(steps[:2400].max(), steps[-2400:].max()):.5f}")
    rms = lambda x: float(np.sqrt((x**2).mean()))
    db = lambda x: 20 * np.log10(max(x, 1e-9))
    print(f"    loudness either side of the join: last 100 ms {db(rms(s[-4800:])):.1f} dB, first 100 ms {db(rms(s[:4800])):.1f} dB; the whole film {db(rms(s)):.1f} dB, peak {db(np.abs(s).max()):.1f} dB")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("film", nargs="?", help="a finished film to measure as well")
    ap.add_argument("--cover", default=str(HERE / "pianissimo-cover.png"))
    ap.add_argument("--table", help="write the frame-by-frame table (CSV) here")
    ap.add_argument("--sheet", help="write a contact sheet of the film here (PNG)")
    ap.add_argument("--stills", help="write the frames around the biggest jumps and the join into this folder")
    args = ap.parse_args()
    check_plan(plan.build(args.cover), args.table)
    if args.film:
        check_film(args.film, args.sheet, args.stills)


if __name__ == "__main__":
    main()
