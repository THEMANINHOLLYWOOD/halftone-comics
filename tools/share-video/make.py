#!/usr/bin/env python3
"""The share video: one cursor pencils, inks and paints the PIANISSIMO cover.

    python3 tools/share-video/make.py                 # render public/pianissimo-loop.mp4
    python3 tools/share-video/make.py --stills 2,6,14 --out /tmp/stills   # look at moments

Needs Python 3 with numpy and Pillow, and the project's ffmpeg (ffmpeg-static).
See README.md for how the film is put together.
"""

from __future__ import annotations

import argparse
import multiprocessing
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
sys.path.insert(0, str(HERE))

import plan  # noqa: E402
from plan import GLAZE_AT, HOLD_AT, INK_AT, OUT_AT, PENCIL_AT, T_INTRO, T_OUT, TOTAL, WASH_AT  # noqa: E402
from prep import H, W  # noqa: E402

OUT_W, OUT_H = 1280, 720
SS = 2  # the frame is drawn at twice its size and reduced, so slow camera moves stay smooth
PAPER = np.array([0.984, 0.984, 0.976], dtype=np.float32)
BLUE = np.array([0.27, 0.46, 0.84], dtype=np.float32)  # non-photo blue pencil
STAGE = (243, 242, 238)
ARROW = [(4, 3), (4, 25.5), (9.6, 20.4), (13.4, 29), (17.3, 27.3), (13.6, 18.9), (21, 18.9)]
TIP = (4, 3)
INK_RGB = (20, 20, 20)
WASH = 0.70  # how strong the first wash of colour is, before the glaze


def smooth(x):
    x = np.clip(x, 0.0, 1.0)
    return x * x * (3.0 - 2.0 * x)


def lerp(a, b, k):
    return a + (b - a) * k[..., None]


# ---- the page at a moment -------------------------------------------------------

class Page:
    """The sheet as it stands at any moment, at full size or half (for when it is seen small)."""

    def __init__(self, p: dict):
        rng = np.random.default_rng(3)
        tooth = 0.72 + 0.28 * rng.random((H, W), dtype=np.float32)  # a little tooth in the pencil line
        full = {
            "page": p["page"], "ink": p["ink"], "flats": p["flats"],
            "pencil": p["pencil_cover"] * tooth * 0.8, "pencil_when": p["pencil_when"], "pencil_until": p["pencil_until"],
            "ink_when": p["ink_when"], "wash_when": p["wash_when"], "glaze_when": p["glaze_when"],
        }
        half = {}
        for name, a in full.items():
            if name.endswith("_when") or name.endswith("_until"):
                half[name] = np.ascontiguousarray(a[::2, ::2])
            else:
                half[name] = (a[0::2, 0::2] + a[1::2, 0::2] + a[0::2, 1::2] + a[1::2, 1::2]) / 4.0
        self.levels = [full, half]
        for layers in self.levels:
            h, w = layers["ink"].shape
            layers["paper"] = np.broadcast_to(PAPER, (h, w, 3)).copy()
            # The page once inked and washed, which is where the glaze starts from.
            layers["washed"] = lerp(lerp(layers["paper"], layers["flats"], np.full((h, w), WASH, dtype=np.float32)), layers["page"], layers["ink"])
        self.ink_all_at = float(p["ink_when"].max()) + 0.1
        self.pencil_gone_at = float(p["pencil_until"].max()) + 0.9

    def at(self, t: float, level: int, y0: int, y1: int) -> np.ndarray:
        """Rows y0..y1 of the sheet at time t (uint8 RGB), at the given level."""
        L = self.levels[level]
        rows = slice(y0, y1)
        if t <= PENCIL_AT:
            return (L["paper"][rows] * 255).astype(np.uint8)
        if t >= HOLD_AT:
            return (np.clip(L["page"][rows], 0, 1) * 255).astype(np.uint8)
        if t >= GLAZE_AT:
            glaze = smooth((t - L["glaze_when"][rows]) / 0.36)
            return (np.clip(lerp(L["washed"][rows], L["page"][rows], glaze), 0, 1) * 255).astype(np.uint8)
        img = L["paper"][rows]
        if t >= WASH_AT - 0.2:
            img = lerp(img, L["flats"][rows], smooth((t - L["wash_when"][rows]) / 0.18) * WASH)
        if t < self.pencil_gone_at:
            pencil = L["pencil"][rows] * smooth((t - L["pencil_when"][rows]) / 0.05) * (1.0 - smooth((t - L["pencil_until"][rows] - 0.15) / 0.7))
            img = lerp(img, BLUE, pencil)
        if t >= INK_AT:
            ink = L["ink"][rows] if t >= self.ink_all_at else L["ink"][rows] * smooth((t - L["ink_when"][rows]) / 0.05)
            img = lerp(img, L["page"][rows], ink)
        return (np.clip(img, 0, 1) * 255).astype(np.uint8)


# ---- the camera -----------------------------------------------------------------

def gauss_wrap(a: np.ndarray, sigma: float) -> np.ndarray:
    """Smooth a looping signal in time (so the end meets the start)."""
    n = len(a)
    k = int(sigma * 4)
    x = np.arange(-k, k + 1)
    g = np.exp(-0.5 * (x / sigma) ** 2)
    g /= g.sum()
    return np.convolve(np.concatenate([a[-k:], a, a[:k]]), g, mode="valid")[:n]


class Camera:
    """Close on the work while it is drawn, easing back for the colour; always gliding, never cutting."""

    HZ = 120

    def __init__(self, p: dict):
        path = p["path"]
        ts = np.arange(0, TOTAL, 1 / self.HZ)
        cur = np.array([path.at(float(t)) for t in ts])
        back = p["windows"].get("back", (WASH_AT - 0.4, WASH_AT))[0]
        keys = [
            (0.0, 0.405), (T_INTRO, 0.42), (PENCIL_AT + 2.0, 0.47), (INK_AT - 0.4, 0.50), (INK_AT + 1.1, 0.86),
            (back - 0.9, 0.86), (WASH_AT + 0.3, 0.52), (WASH_AT + 2.4, 0.46), (GLAZE_AT, 0.43), (HOLD_AT, 0.415),
            (OUT_AT, 0.435), (TOTAL, 0.405),
        ]
        kt, kz = np.array([k[0] for k in keys]), np.array([k[1] for k in keys])
        i = np.clip(np.searchsorted(kt, ts, side="right") - 1, 0, len(kt) - 2)
        f = smooth((ts - kt[i]) / (kt[i + 1] - kt[i]))
        zoom = gauss_wrap(kz[i] + (kz[i + 1] - kz[i]) * f, 0.40 * self.HZ)
        follow = np.clip((zoom - 0.45) / (0.80 - 0.45), 0, 1)
        half = OUT_H / 2 / zoom
        lo, hi = half - 90, H - half + 90
        ty = np.where(hi > lo, np.clip(cur[:, 1], lo, np.maximum(hi, lo)), H / 2)
        tx = W / 2 + (np.clip(cur[:, 0], 0, W) - W / 2) * 0.22
        self.zoom = zoom
        self.cx = gauss_wrap(W / 2 + (tx - W / 2) * follow, 0.55 * self.HZ)
        self.cy = gauss_wrap(H / 2 + (ty - H / 2) * follow, 0.60 * self.HZ)

    def at(self, t: float):
        x = (t % TOTAL) * self.HZ
        i = int(x) % len(self.zoom)
        j = (i + 1) % len(self.zoom)
        f = x - int(x)
        return (
            float(self.cx[i] + (self.cx[j] - self.cx[i]) * f),
            float(self.cy[i] + (self.cy[j] - self.cy[i]) * f),
            float(self.zoom[i] + (self.zoom[j] - self.zoom[i]) * f),
        )


# ---- the stage, the sheet, the cursor ------------------------------------------------

def backdrop() -> Image.Image:
    w, h = OUT_W * SS, OUT_H * SS
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    r = np.hypot((xx - w / 2) / (w / 2), (yy - h * 0.46) / (h / 2)) / np.sqrt(2)
    shade = 1.0 - 0.085 * smooth((r - 0.25) / 0.75)
    rgb = np.array(STAGE, dtype=np.float32)[None, None, :] * shade[..., None]
    return Image.fromarray(rgb.astype(np.uint8)).convert("RGBA")


def shadow_sprite() -> Image.Image:
    """The sheet's soft shadow, small (it is only ever seen blurred)."""
    q = 8
    pad = 160
    im = Image.new("L", ((W + 2 * pad) // q, (H + 2 * pad) // q), 0)
    ImageDraw.Draw(im).rectangle([pad // q, pad // q, (W + pad) // q, (H + pad) // q], fill=255)
    return im.filter(ImageFilter.GaussianBlur(34 / q))


def cursor_sprite(lifted: bool) -> tuple[Image.Image, tuple[float, float]]:
    """The arrow, white with an ink line, and its shadow. Returns the sprite and where its tip is in it."""
    unit = 2.05 * SS * (1.06 if lifted else 1.0)  # frame pixels per unit of the arrow's 32-unit grid
    big = 4
    pad = 16 * SS
    size = int(32 * unit + pad * 2)
    canvas = Image.new("RGBA", (size * big, size * big), (0, 0, 0, 0))
    pts = [((x * unit + pad) * big, (y * unit + pad) * big) for x, y in ARROW]
    drop = (3.4 if lifted else 1.5) * SS * big
    sh = Image.new("L", canvas.size, 0)
    ImageDraw.Draw(sh).polygon([(x + drop * 0.6, y + drop) for x, y in pts], fill=110 if lifted else 150)
    sh = sh.filter(ImageFilter.GaussianBlur((4.2 if lifted else 2.0) * SS * big / 2))
    canvas.paste((0, 0, 0, 255), (0, 0), sh)
    d = ImageDraw.Draw(canvas)
    d.polygon(pts, fill=(255, 255, 255, 255))
    d.line(pts + [pts[0]], fill=INK_RGB + (255,), width=int(1.15 * unit * big), joint="curve")
    sprite = canvas.resize((size, size), Image.LANCZOS)
    return sprite, (TIP[0] * unit + pad, TIP[1] * unit + pad)


class Stage:
    def __init__(self, p: dict):
        self.p = p
        self.page = Page(p)
        self.cam = Camera(p)
        self.bg = backdrop()
        self.shadow = shadow_sprite()
        self.down, self.tip_down = cursor_sprite(False)
        self.up, self.tip_up = cursor_sprite(True)
        self.flats8 = (p["flats"][::8, ::8] * 255).astype(np.uint8)

    def _sheet(self, frame: Image.Image, t: float, cam, lift: float = 0.0, dy: float = 0.0):
        cx, cy, z = cam
        s = z * SS
        ox, oy = OUT_W * SS / 2, OUT_H * SS / 2 + dy * SS
        size = (OUT_W * SS, OUT_H * SS)
        # Shadow first: softer and further off when the sheet is lifted.
        q, pad = 8, 160
        drop = 16 + 60 * lift
        sh = self.shadow.transform(size, Image.AFFINE, (1 / (s * q), 0, (cx + pad - ox / s) / q, 0, 1 / (s * q), (cy + pad - drop - oy / s) / q), resample=Image.BILINEAR)
        frame.paste((30, 28, 24, 255), (0, 0), sh.point(lambda v: int(v * (0.30 - 0.10 * lift))))
        # Only the rows in view are worked out, and at half size when the sheet is seen small.
        level = 1 if s <= 1.0 else 0
        k = 0.5 if level else 1.0
        rows = int(H * k)
        top = (0 - oy) / s + cy
        bottom = (size[1] - oy) / s + cy
        y0 = int(np.clip(np.floor(top * k) - 2, 0, rows))
        y1 = int(np.clip(np.ceil(bottom * k) + 2, 0, rows))
        if y1 <= y0:
            return
        sheet = Image.fromarray(self.page.at(t, level, y0, y1)).convert("RGBA")
        placed = sheet.transform(size, Image.AFFINE, (k / s, 0, (cx - ox / s) * k, 0, k / s, (cy - oy / s) * k - y0), resample=Image.BICUBIC)
        frame.alpha_composite(placed)

    def _cursor(self, frame: Image.Image, t: float, dt: float):
        """The cursor, with a touch of motion blur when it is moving fast (a short shutter, so it stays crisp)."""
        path = self.p["path"]
        move = path.move_at(t)
        sprite, tip = (self.down, self.tip_down) if move.down else (self.up, self.tip_up)
        subs = 6
        shutter = dt * 0.35
        spots = []
        for k in range(subs):
            tt = t + shutter * ((k + 0.5) / subs - 0.5)
            cx, cy, z = self.cam.at(tt)
            x, y = path.at(tt)
            spots.append(((x - cx) * z * SS + OUT_W * SS / 2, (y - cy) * z * SS + OUT_H * SS / 2, z))
        mx, my, mz = spots[subs // 2]
        d = ImageDraw.Draw(frame, "RGBA")
        if move.tool == "brush" and move.down:
            # The brush's footprint on the page.
            r = self.p["brush_radius"] * mz * SS
            d.ellipse([mx - r, my - r, mx + r, my + r], outline=(255, 255, 255, 170), width=3)
            d.ellipse([mx - r - 2, my - r - 2, mx + r + 2, my + r + 2], outline=(20, 20, 20, 55), width=1)
        w, h = sprite.size
        xs = [int(round(sx - tip[0])) for sx, _, _ in spots]
        ys = [int(round(sy - tip[1])) for _, sy, _ in spots]
        x0, y0, x1, y1 = min(xs), min(ys), max(xs) + w, max(ys) + h
        acc = np.zeros((y1 - y0, x1 - x0, 4), dtype=np.float32)
        spr = np.asarray(sprite, dtype=np.float32) / 255.0
        pre = np.concatenate([spr[..., :3] * spr[..., 3:], spr[..., 3:]], axis=-1) / subs
        for x, y in zip(xs, ys):
            acc[y - y0 : y - y0 + h, x - x0 : x - x0 + w] += pre
        fw, fh = frame.size
        bx0, by0, bx1, by1 = max(x0, 0), max(y0, 0), min(x1, fw), min(y1, fh)
        if bx0 < bx1 and by0 < by1:
            region = np.asarray(frame.crop((bx0, by0, bx1, by1)), dtype=np.float32) / 255.0
            a = acc[by0 - y0 : by1 - y0, bx0 - x0 : bx1 - x0]
            region[..., :3] = region[..., :3] * (1 - a[..., 3:]) + a[..., :3]
            frame.paste(Image.fromarray((np.clip(region, 0, 1) * 255).astype(np.uint8)), (bx0, by0))
        # What the tool is laying down, shown at its tip: the pencil's blue, the pen's black, the brush's load of colour.
        d = ImageDraw.Draw(frame, "RGBA")
        if move.down and move.tool in ("pencil", "ink"):
            colour = (70, 118, 214) if move.tool == "pencil" else INK_RGB
            r = (3.0 if move.tool == "pencil" else 3.4) * SS
            d.ellipse([mx - r, my - r, mx + r, my + r], fill=colour + (255,))
        elif move.tool == "brush":
            px, py = path.at(t)
            sample = self.flats8[int(np.clip(py / 8, 0, self.flats8.shape[0] - 1)), int(np.clip(px / 8, 0, self.flats8.shape[1] - 1))]
            r = 7.5 * SS
            ox, oy = 17.0 * SS, 27.0 * SS
            d.ellipse([mx + ox - r, my + oy - r, mx + ox + r, my + oy + r], fill=tuple(int(c) for c in sample) + (255,), outline=INK_RGB + (255,), width=SS + 1)

    def frame(self, t: float, dt: float) -> Image.Image:
        frame = self.bg.copy()
        cam = self.cam.at(t)
        if t >= OUT_AT:
            # The finished page is lifted away; the next blank sheet is already underneath.
            u = (t - OUT_AT) / T_OUT
            self._sheet(frame, 0.0, cam)
            if u < 0.86:
                rise = (smooth(u / 0.86) ** 2.2) * (OUT_H * 1.3)
                self._sheet(frame, HOLD_AT + 1.0, cam, lift=min(1.0, u * 5), dy=-rise)
        else:
            self._sheet(frame, t, cam)
        self._cursor(frame, t, dt)
        return frame.reduce(SS).convert("RGB")


# ---- rendering ----------------------------------------------------------------

def ffmpeg_path() -> str:
    found = subprocess.run(["node", "-e", "console.log(require('ffmpeg-static'))"], cwd=ROOT, capture_output=True, text=True).stdout.strip()
    return found or "ffmpeg"


STAGE_FOR_WORKERS: Stage | None = None


def render_chunk(job):
    """Render a run of frames into a lossless chunk (run in a forked worker, which already holds the stage)."""
    first, last, fps, chunk, ff = job
    stage = STAGE_FOR_WORKERS
    dt = 1.0 / fps
    enc = subprocess.Popen(
        [ff, "-hide_banner", "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{OUT_W}x{OUT_H}", "-r", str(fps), "-i", "-",
         "-c:v", "libx264", "-preset", "ultrafast", "-qp", "0", "-pix_fmt", "yuv444p", str(chunk)],
        stdin=subprocess.PIPE,
    )
    for n in range(first, last):
        enc.stdin.write(stage.frame(n * dt, dt).tobytes())
    enc.stdin.close()
    enc.wait()
    return str(chunk)


def main():
    global STAGE_FOR_WORKERS
    ap = argparse.ArgumentParser()
    ap.add_argument("--cover", default=str(HERE / "pianissimo-cover.png"))
    ap.add_argument("--out", default=str(ROOT / "public" / "pianissimo-loop.mp4"))
    ap.add_argument("--fps", type=int, default=60)
    ap.add_argument("--crf", type=int, default=27)
    ap.add_argument("--jobs", type=int, default=6)
    ap.add_argument("--stills", default="", help="comma-separated times: write PNG frames to --out (a folder) instead of a video")
    ap.add_argument("--silent", action="store_true")
    args = ap.parse_args()

    p = plan.build(args.cover)
    stage = Stage(p)
    dt = 1.0 / args.fps

    if args.stills:
        out = Path(args.out)
        out.mkdir(parents=True, exist_ok=True)
        for raw in args.stills.split(","):
            t = float(raw)
            stage.frame(t, dt).save(out / f"t{t:06.2f}.png")
        return

    out = Path(args.out)
    work = out.parent / (out.stem + ".parts")
    work.mkdir(parents=True, exist_ok=True)
    ff = ffmpeg_path()
    frames = int(round(TOTAL * args.fps))
    # Short chunks, handed out as workers come free, so slow stretches of the film do not hold one worker up.
    size = max(args.fps, frames // (args.jobs * 6))
    jobs = [(a, min(a + size, frames), args.fps, work / f"part-{i:03d}.mkv", ff) for i, a in enumerate(range(0, frames, size))]
    STAGE_FOR_WORKERS = stage
    with multiprocessing.get_context("fork").Pool(args.jobs) as pool:
        for done, _ in enumerate(pool.imap(render_chunk, jobs), 1):
            print(f"\rrendered {done}/{len(jobs)} parts", end="", flush=True)
    print()
    listing = work / "parts.txt"
    listing.write_text("".join(f"file '{j[3]}'\n" for j in jobs))
    silent = work / "silent.mp4"
    subprocess.run(
        [ff, "-hide_banner", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", str(listing),
         "-c:v", "libx264", "-preset", "slow", "-crf", str(args.crf), "-pix_fmt", "yuv420p", "-r", str(args.fps), "-movflags", "+faststart", "-an", str(silent)],
        check=True,
    )
    if args.silent:
        silent.replace(out)
    else:
        import sound

        wav = work / "sound.wav"
        sound.write(p, wav)
        subprocess.run(
            [ff, "-hide_banner", "-loglevel", "error", "-y", "-i", str(silent), "-i", str(wav), "-c:v", "copy", "-c:a", "aac", "-b:a", "96k",
             "-shortest", "-movflags", "+faststart", str(out)],
            check=True,
        )
    for f in work.iterdir():
        f.unlink()
    work.rmdir()


if __name__ == "__main__":
    main()
