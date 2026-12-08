#!/usr/bin/env python3
"""The share video: one cursor pencils, inks and paints the PIANISSIMO cover, on a seamless loop.

    python3 tools/share-video/make.py                 # render public/pianissimo-made.mp4
    python3 tools/share-video/make.py --stills 2,6,14 --out /tmp/stills   # look at moments

Needs Python 3 with numpy and Pillow, and the project's ffmpeg (ffmpeg-static).
See README.md for how the film is put together, and check.py for how its smoothness is measured.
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
from plan import BLANK_AT, FPS, FRAMES, INK_AT, OUT_AT, PENCIL_AT, T_OUT, TOTAL, WASH_AT, Z_INK, Z_PENCIL, Z_WIDE, gauss_wrap  # noqa: E402
from prep import H, W  # noqa: E402

OUT_W, OUT_H = 1280, 720
SS = 2  # the frame is drawn at twice its size and reduced, so slow camera moves stay smooth
PAPER = np.array([0.984, 0.984, 0.976], dtype=np.float32)
BLUE = np.array([0.27, 0.46, 0.84], dtype=np.float32)  # non-photo blue pencil
STAGE = (243, 242, 238)
ARROW = [(4, 3), (4, 25.5), (9.6, 20.4), (13.4, 29), (17.3, 27.3), (13.6, 18.9), (21, 18.9)]
TIP = (4, 3)
INK_RGB = (20, 20, 20)
PENCIL_RGB = (70, 118, 214)
WASH = 0.70  # how strong the first wash of colour is, before the glaze
CRF = 21  # the quality the film is encoded at: clean line work and print grain, and a file under 12 MB
JOIN_QP = 12  # and the finer quality kept for the blank page either side of the loop's join (see join_zones)


def smooth(x):
    x = np.clip(x, 0.0, 1.0)
    return x * x * (3.0 - 2.0 * x)


def lerp(a, b, k):
    return a + (b - a) * (k[..., None] if isinstance(k, np.ndarray) else k)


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
            layers["washed"] = lerp(lerp(layers["paper"], layers["flats"], WASH), layers["page"], layers["ink"])
        # When each stage begins and is all down, so that no stage is ever cut short (which would show as a jump).
        marks = p["pencil_when"][p["pencil_when"] < 1e8]
        self.first_mark = float(marks.min())
        self.pencil_gone_at = float(p["pencil_until"].max()) + 0.9
        self.ink_from = float(p["ink_when"].min())
        self.ink_all_at = float(p["ink_when"].max()) + 0.1
        self.wash_from = float(p["wash_when"].min())
        self.wash_all_at = float(p["wash_when"].max()) + 0.2
        self.glaze_from = float(p["glaze_when"].min())
        self.glaze_all_at = float(p["glaze_when"].max()) + 0.4
        self.drawn_at = max(self.pencil_gone_at, self.ink_all_at, self.wash_all_at)
        assert self.first_mark > 0 and self.glaze_all_at <= OUT_AT, "the page must be blank at the loop's join and finished before it clears"

    def at(self, t: float, level: int, y0: int, y1: int) -> np.ndarray:
        """Rows y0..y1 of the sheet at time t (uint8 RGB), at the given level."""
        L = self.levels[level]
        rows = slice(y0, y1)

        def out(img):
            return (np.clip(img, 0, 1) * 255).astype(np.uint8)

        if t <= self.first_mark or t >= BLANK_AT:
            return out(L["paper"][rows])
        if t >= OUT_AT:
            # The page clears the way it was made, backwards: the rendering goes, then the colour, then the ink.
            u = (t - OUT_AT) / T_OUT
            img = lerp(L["paper"][rows], L["flats"][rows], WASH * (1.0 - float(smooth((u - 0.18) / 0.52))))
            img = lerp(img, L["page"][rows], L["ink"][rows] * (1.0 - float(smooth((u - 0.46) / 0.54))))
            return out(lerp(img, L["page"][rows], 1.0 - float(smooth(u / 0.50))))
        if t >= self.glaze_all_at:
            return out(L["page"][rows])
        if t >= self.glaze_from and t >= self.drawn_at:
            return out(lerp(L["washed"][rows], L["page"][rows], smooth((t - L["glaze_when"][rows]) / 0.36)))
        img = L["paper"][rows]
        if t >= self.wash_from:
            img = lerp(img, L["flats"][rows], smooth((t - L["wash_when"][rows]) / 0.18) * WASH)
        if t < self.pencil_gone_at:
            pencil = L["pencil"][rows] * smooth((t - L["pencil_when"][rows]) / 0.05) * (1.0 - smooth((t - L["pencil_until"][rows] - 0.15) / 0.7))
            img = lerp(img, BLUE, pencil)
        if t >= self.ink_from:
            ink = L["ink"][rows] if t >= self.ink_all_at else L["ink"][rows] * smooth((t - L["ink_when"][rows]) / 0.05)
            img = lerp(img, L["page"][rows], ink)
        if t >= self.glaze_from:
            img = lerp(img, L["page"][rows], smooth((t - L["glaze_when"][rows]) / 0.36))
        return out(img)


# ---- the camera -----------------------------------------------------------------

class Camera:
    """Wide for the pencils, in close and following the pen for the inks, back out for the colour.

    One unbroken move that never cuts, jolts or turns a corner, and ends as it begins. It is made by
    laying out where it should be looking and how close, then smoothing that in time (round the loop),
    which leaves a path whose position, speed and acceleration are all continuous.

    Once the whole page is back in view it comes to rest, and stays at rest while the colour goes on,
    over the finished page and across the loop's join. A camera that creeps over the finished page makes
    the print's fine grain crawl (and the file several times heavier); at rest, the picture is rock steady."""

    HZ = 120
    SLOW_ZOOM = 0.62  # seconds over which a change of closeness is spread
    SLOW_PAN = 0.95  # and a change of place

    def __init__(self, p: dict):
        path = p["path"]
        n = int(round(TOTAL * self.HZ))
        ts = np.arange(n) / self.HZ
        cur = path.many(ts)
        # How close, moment by moment: straight runs between these, with the turns smoothed out afterwards.
        keys = [
            (0.0, Z_WIDE), (PENCIL_AT + 0.5, Z_WIDE), (PENCIL_AT + 3.4, Z_WIDE * 1.045), (INK_AT - 0.9, Z_PENCIL * 1.04), (INK_AT + 1.3, Z_INK * 0.97),
            (WASH_AT - 2.4, Z_INK * 1.03), (WASH_AT + 0.4, Z_WIDE), (TOTAL, Z_WIDE),
        ]
        kt, kz = np.array([k[0] for k in keys]), np.log([k[1] for k in keys])
        assert np.all(np.diff(kt) > 0)
        zoom = np.exp(gauss_wrap(np.interp(ts, kt, kz), self.SLOW_ZOOM * self.HZ))
        # In close, it follows the cursor (never past the sheet's edge); wide, it stays on the whole page.
        follow = smooth((zoom - 0.49) / (0.65 - 0.49))
        half = OUT_H / 2 / zoom
        lo, hi = half - 104, H - half + 104
        ty = np.where(hi > lo, np.clip(cur[:, 1], lo, np.maximum(hi, lo)), H / 2)
        tx = W / 2 + (np.clip(cur[:, 0], 0, W) - W / 2) * 0.16
        self.zoom = zoom
        self.cx = gauss_wrap(W / 2 + (tx - W / 2) * follow, self.SLOW_PAN * self.HZ)
        self.cy = gauss_wrap(H / 2 + (ty - H / 2) * follow, self.SLOW_PAN * self.HZ)

    def busiest(self, apart: float = 4.0, most: int = 3, least: float = 70.0) -> list[float]:
        """The moments the picture is moving fastest (in frame pixels a second), well apart from each other and from
        the loop's join. A key frame placed in one of these cannot be seen; one over a still picture can."""
        n = len(self.zoom)
        turn = lambda a: (np.roll(a, -1) - np.roll(a, 1)) * self.HZ / 2
        moving = np.hypot(turn(self.cx) * self.zoom, turn(self.cy) * self.zoom) + np.abs(turn(np.log(self.zoom))) * OUT_H / 2
        found: list[float] = []
        for i in np.argsort(-moving):
            t = i / self.HZ
            if moving[i] < least or len(found) == most:
                break
            if apart <= t <= TOTAL - apart and all(abs(t - other) >= apart for other in found):
                found.append(float(t))
        return sorted(found)

    def at(self, t: float):
        x = (t % TOTAL) * self.HZ
        n = len(self.zoom)
        i = int(x) % n
        j = (i + 1) % n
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


def premultiplied(im: Image.Image) -> np.ndarray:
    a = np.asarray(im, dtype=np.float32) / 255.0
    return np.concatenate([a[..., :3] * a[..., 3:], a[..., 3:]], axis=-1)


def cursor_sprite(lift: float):
    """The arrow, white with an ink line, and its shadow: on the page (0) or lifted off it (1), or between.
    Returns the sprite (premultiplied) and where its tip is in it."""
    unit = 2.05 * SS * (1.0 + 0.06 * lift)  # frame pixels per unit of the arrow's 32-unit grid
    big = 4
    pad = 16 * SS
    size = int(32 * 2.05 * SS * 1.06 + pad * 2)
    canvas = Image.new("RGBA", (size * big, size * big), (0, 0, 0, 0))
    pts = [((x * unit + pad) * big, (y * unit + pad) * big) for x, y in ARROW]
    drop = (1.5 + 1.9 * lift) * SS * big
    sh = Image.new("L", canvas.size, 0)
    ImageDraw.Draw(sh).polygon([(x + drop * 0.6, y + drop) for x, y in pts], fill=int(150 - 40 * lift))
    sh = sh.filter(ImageFilter.GaussianBlur((2.0 + 2.2 * lift) * SS * big / 2))
    canvas.paste((0, 0, 0, 255), (0, 0), sh)
    d = ImageDraw.Draw(canvas)
    d.polygon(pts, fill=(255, 255, 255, 255))
    d.line(pts + [pts[0]], fill=INK_RGB + (255,), width=int(1.15 * unit * big), joint="curve")
    return premultiplied(canvas.resize((size, size), Image.LANCZOS)), (TIP[0] * unit + pad, TIP[1] * unit + pad)


def disc_sprite(radius: float, fill, outline=None, width: float = 0.0) -> np.ndarray:
    """A small filled circle (premultiplied), centred in its square."""
    big = 4
    size = int(2 * radius + 6)
    canvas = Image.new("RGBA", (size * big, size * big), (0, 0, 0, 0))
    c = size * big / 2
    r = radius * big
    ImageDraw.Draw(canvas).ellipse([c - r, c - r, c + r, c + r], fill=tuple(fill) + (255,), outline=(tuple(outline) + (255,)) if outline else None, width=int(width * big))
    return premultiplied(canvas.resize((size, size), Image.LANCZOS))


def ring_sprite(radius: float) -> np.ndarray:
    """The brush's footprint: a fine white circle with a faint dark edge (premultiplied), centred in its square."""
    size = int(2 * radius + 12)
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    d = np.hypot(xx - (size - 1) / 2, yy - (size - 1) / 2)
    white = np.clip(1.5 - np.abs(d - (radius - 1.5)) + 0.5, 0, 1) * (170 / 255)
    dark = np.clip(0.5 - np.abs(d - (radius + 1.5)) + 0.5, 0, 1) * (55 / 255)
    a = white + dark * (1 - white)
    rgb = (white * 1.0 + dark * (1 - white) * (20 / 255))[..., None] * np.ones(3, dtype=np.float32)
    return np.concatenate([rgb, a[..., None]], axis=-1).astype(np.float32)


def splat(buf: np.ndarray, x0: int, y0: int, sprite: np.ndarray, x: float, y: float, weight: float):
    """Add a sprite into a buffer with its corner at any place, not only on whole pixels: this is what lets a slow cursor glide."""
    ix, iy = int(np.floor(x)), int(np.floor(y))
    fx, fy = x - ix, y - iy
    h, w = sprite.shape[:2]
    for dy, wy in ((0, 1 - fy), (1, fy)):
        for dx, wx in ((0, 1 - fx), (1, fx)):
            if wy * wx > 1e-4:
                buf[iy + dy - y0 : iy + dy - y0 + h, ix + dx - x0 : ix + dx - x0 + w] += sprite * (weight * wy * wx)


class Stage:
    LIFTS = 13

    def __init__(self, p: dict):
        self.p = p
        self.page = Page(p)
        self.cam = Camera(p)
        self.bg = backdrop()
        self.shadow = shadow_sprite()
        self.arrows = [cursor_sprite(k / (self.LIFTS - 1)) for k in range(self.LIFTS)]
        self.dots = {"pencil": disc_sprite(3.0 * SS, PENCIL_RGB), "ink": disc_sprite(3.4 * SS, INK_RGB)}
        self.load = disc_sprite(7.5 * SS, (255, 255, 255), INK_RGB, SS + 1)
        self.load_fill = disc_sprite(7.5 * SS - SS - 1, (255, 255, 255))[..., 3]
        self.rings: dict[int, np.ndarray] = {}
        self.flats8 = (p["flats"][::8, ::8] * 255).astype(np.uint8)

    def _sheet(self, frame: Image.Image, t: float, cam):
        cx, cy, z = cam
        s = z * SS
        ox, oy = OUT_W * SS / 2, OUT_H * SS / 2
        size = (OUT_W * SS, OUT_H * SS)
        # Shadow first.
        q, pad = 8, 160
        sh = self.shadow.transform(size, Image.AFFINE, (1 / (s * q), 0, (cx + pad - ox / s) / q, 0, 1 / (s * q), (cy + pad - 16 - oy / s) / q), resample=Image.BILINEAR)
        frame.paste((30, 28, 24, 255), (0, 0), sh.point(lambda v: int(v * 0.30)))
        # Only the rows in view are worked out, and at half size when the sheet is seen small. Between the two
        # sizes one is faded into the other, so the picture does not change character as the camera moves through.
        mix = float(smooth((s - 0.95) / 0.13))
        placed = None
        for level, share in ((1, 1.0 - mix), (0, mix)):
            if share <= 0.0:
                continue
            k = 0.5 if level else 1.0
            rows = int(H * k)
            top = (0 - oy) / s + cy
            bottom = (size[1] - oy) / s + cy
            y0 = int(np.clip(np.floor(top * k) - 2, 0, rows))
            y1 = int(np.clip(np.ceil(bottom * k) + 2, 0, rows))
            if y1 <= y0:
                return
            sheet = Image.fromarray(self.page.at(t, level, y0, y1)).convert("RGBA")
            one = sheet.transform(size, Image.AFFINE, (k / s, 0, (cx - ox / s) * k, 0, k / s, (cy - oy / s) * k - y0), resample=Image.BICUBIC)
            placed = one if placed is None else Image.blend(placed, one, share)
        frame.alpha_composite(placed)

    def _cursor(self, frame: Image.Image, t: float, dt: float):
        """The cursor and what it holds, placed to a fraction of a pixel, with a touch of motion blur
        when it is moving fast (a short shutter, so it stays crisp)."""
        path = self.p["path"]
        subs = 6
        shutter = dt * 0.35
        spots = []
        for k in range(subs):
            tt = t + shutter * ((k + 0.5) / subs - 0.5)
            cx, cy, z = self.cam.at(tt)
            x, y = path.at(tt)
            spots.append(((x - cx) * z * SS + OUT_W * SS / 2, (y - cy) * z * SS + OUT_H * SS / 2))
        z = self.cam.at(t)[2]
        press = path.pressed(t)
        brush = path.holding("brush", t)

        # What is drawn, bottom to top: the brush's footprint, the arrow, the mark at its tip, the brush's load of colour.
        layers: list[tuple[np.ndarray, float, float, float]] = []  # sprite, where its corner is from the tip (x, y), strength
        if brush * press > 0.004:
            r = int(round(self.p["brush_radius"] * z * SS))
            if r not in self.rings:
                self.rings[r] = ring_sprite(r)
            ring = self.rings[r]
            layers.append((ring, -(ring.shape[1] - 1) / 2, -(ring.shape[0] - 1) / 2, brush * press))
        arrow, tip = self.arrows[int(round((1.0 - press) * (self.LIFTS - 1)))]
        layers.append((arrow, -tip[0], -tip[1], 1.0))
        for tool, dot in self.dots.items():
            k = path.holding(tool, t) * press
            if k > 0.004:
                layers.append((dot, -dot.shape[1] / 2, -dot.shape[0] / 2, k))
        if brush > 0.004:
            px, py = path.at(t)
            sample = self.flats8[int(np.clip(py / 8, 0, self.flats8.shape[0] - 1)), int(np.clip(px / 8, 0, self.flats8.shape[1] - 1))].astype(np.float32) / 255.0
            load = self.load.copy()
            fill = np.pad(self.load_fill, (self.load.shape[0] - self.load_fill.shape[0]) // 2)
            load[..., :3] = load[..., :3] * (1 - fill[..., None]) + sample * fill[..., None]
            layers.append((load, 17.0 * SS - load.shape[1] / 2, 27.0 * SS - load.shape[0] / 2, brush))

        xs, ys = [sx for sx, _ in spots], [sy for _, sy in spots]
        x0 = int(np.floor(min(xs) + min(ox for _, ox, _, _ in layers))) - 1
        y0 = int(np.floor(min(ys) + min(oy for _, _, oy, _ in layers))) - 1
        x1 = int(np.ceil(max(xs) + max(ox + s.shape[1] for s, ox, _, _ in layers))) + 2
        y1 = int(np.ceil(max(ys) + max(oy + s.shape[0] for s, _, oy, _ in layers))) + 2
        acc = np.zeros((y1 - y0, x1 - x0, 4), dtype=np.float32)
        for sprite, ox, oy, strength in layers:
            one = np.zeros_like(acc)
            for sx, sy in spots:
                splat(one, x0, y0, sprite, sx + ox, sy + oy, strength / subs)
            acc = one + acc * (1.0 - one[..., 3:])
        fw, fh = frame.size
        bx0, by0, bx1, by1 = max(x0, 0), max(y0, 0), min(x1, fw), min(y1, fh)
        if bx0 < bx1 and by0 < by1:
            region = np.asarray(frame.crop((bx0, by0, bx1, by1)), dtype=np.float32) / 255.0
            a = acc[by0 - y0 : by1 - y0, bx0 - x0 : bx1 - x0]
            region[..., :3] = region[..., :3] * (1 - a[..., 3:]) + a[..., :3]
            frame.paste(Image.fromarray((np.clip(region, 0, 1) * 255 + 0.5).astype(np.uint8)), (bx0, by0))

    def frame(self, t: float, dt: float) -> Image.Image:
        frame = self.bg.copy()
        self._sheet(frame, t, self.cam.at(t))
        self._cursor(frame, t, dt)
        return frame.reduce(SS).convert("RGB")


# ---- rendering ----------------------------------------------------------------

def ffmpeg_path() -> str:
    found = subprocess.run(["node", "-e", "console.log(require('ffmpeg-static'))"], cwd=ROOT, capture_output=True, text=True).stdout.strip()
    return found or "ffmpeg"


def join_zones(frames: int, fps: int) -> str:
    """Where the encoder is asked for its best: the first frame, and the blank page at the end.

    The last frame and the first show the same blank page, but one comes at the end of a long run of frames
    built each on the one before and the other is made afresh, so left alone they differ by a faint flicker
    along the sheet's edge. Both are held closer to the picture as drawn, and so to each other; the quality
    rises to that over the last of the clearing, a little at a time, so there is no step on the way there."""
    blank = int(round(BLANK_AT * fps))
    rise = [1.2, 1.45, 1.75, 2.1, 2.6, 3.2]  # the share of bits, step by step
    span = max(1, fps // 10)
    start = blank - span * len(rise)
    zones = [f"0,0,q={JOIN_QP}"]
    zones += [f"{start + k * span},{start + (k + 1) * span - 1},b={b}" for k, b in enumerate(rise)]
    zones.append(f"{blank},{frames - 1},q={JOIN_QP}")
    return "zones=" + "/".join(zones)


STAGE_FOR_WORKERS: Stage | None = None


def render_chunk(job):
    """Render a run of frames into a lossless chunk (run in a forked worker, which already holds the stage)."""
    first, last, fps, chunk, ff = job
    stage = STAGE_FOR_WORKERS
    dt = 1.0 / fps
    enc = subprocess.Popen(
        [ff, "-hide_banner", "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{OUT_W}x{OUT_H}", "-r", str(fps), "-i", "-",
         "-c:v", "libx264rgb", "-preset", "ultrafast", "-qp", "0", "-pix_fmt", "rgb24", str(chunk)],
        stdin=subprocess.PIPE,
    )
    for n in range(first, last):
        # Every frame is drawn at its own moment: none is held or repeated.
        enc.stdin.write(stage.frame(n * dt, dt).tobytes())
    enc.stdin.close()
    if enc.wait() != 0:
        raise RuntimeError(f"ffmpeg could not write {chunk}")
    return str(chunk)


def main():
    global STAGE_FOR_WORKERS
    ap = argparse.ArgumentParser()
    ap.add_argument("--cover", default=str(HERE / "pianissimo-cover.png"))
    ap.add_argument("--out", default=str(ROOT / "public" / "pianissimo-made.mp4"))
    ap.add_argument("--fps", type=int, default=FPS)
    ap.add_argument("--crf", type=int, default=CRF)
    ap.add_argument("--jobs", type=int, default=6)
    ap.add_argument("--stills", default="", help="comma-separated times: write PNG frames to --out (a folder) instead of a video")
    ap.add_argument("--silent", action="store_true")
    ap.add_argument("--keep", action="store_true", help="leave the rendered parts (lossless) beside the film, to try other encodings on")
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
    frames = FRAMES * args.fps // FPS
    # Short chunks, handed out as workers come free, so slow stretches of the film do not hold one worker up.
    size = max(args.fps // 2, frames // (args.jobs * 8))
    jobs = [(a, min(a + size, frames), args.fps, work / f"part-{i:03d}.mkv", ff) for i, a in enumerate(range(0, frames, size))]
    STAGE_FOR_WORKERS = stage
    with multiprocessing.get_context("fork").Pool(args.jobs) as pool:
        for done, _ in enumerate(pool.imap(render_chunk, jobs), 1):
            print(f"\rrendered {done}/{len(jobs)} parts", end="", flush=True)
    print()
    listing = work / "parts.txt"
    listing.write_text("".join(f"file '{j[3]}'\n" for j in jobs))
    silent = work / "silent.mp4"
    moments = stage.cam.busiest()
    keys = ["-force_key_frames", ",".join(f"{round(t * args.fps) / args.fps:.4f}" for t in moments)] if moments else []
    # H.264 as link previews expect it: 4:2:0, BT.709 and tagged as such, the index at the front of the file.
    subprocess.run(
        [ff, "-hide_banner", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-r", str(args.fps), "-i", str(listing),
         "-vf", "scale=out_color_matrix=bt709:out_range=tv:flags=lanczos+accurate_rnd+full_chroma_int,format=yuv420p",
         "-c:v", "libx264", "-preset", "slow", "-crf", str(args.crf), "-profile:v", "high", "-pix_fmt", "yuv420p",
         # Key frames only where they cannot be seen: the first frame, and a few moments when the whole picture is on
         # the move. Left to itself the encoder puts one every few seconds, and over a still page each shows as a
         # faint pulse in the print's grain.
         "-g", str(frames), "-keyint_min", str(frames), "-sc_threshold", "0", *keys, "-x264-params", join_zones(frames, args.fps),
         "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv",
         "-r", str(args.fps), "-frames:v", str(frames), "-movflags", "+faststart", "-an", str(silent)],
        check=True,
    )
    if args.silent:
        silent.replace(out)
    else:
        import sound

        wav = work / "sound.wav"
        sound.write(p, wav)
        # The sound is exactly as long as the picture, so neither track is cut or padded at the loop's join.
        subprocess.run(
            [ff, "-hide_banner", "-loglevel", "error", "-y", "-i", str(silent), "-i", str(wav), "-c:v", "copy", "-c:a", "aac", "-b:a", "112k",
             "-movflags", "+faststart", str(out)],
            check=True,
        )
    if not args.keep:
        for f in work.iterdir():
            f.unlink()
        work.rmdir()
    print(f"{out}  {out.stat().st_size / 1e6:.2f} MB, {frames} frames, {frames / args.fps:.2f} s")


if __name__ == "__main__":
    main()
