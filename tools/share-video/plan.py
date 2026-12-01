"""The film's plan: where the cursor goes, and when every mark appears.

One cursor makes the PIANISSIMO cover the way a person would:
  1. pencil  a loose blue under-drawing: big construction shapes first, then
             the main lines, roughed in;
  2. ink     over the pencil, the focal figure first, area by area; the pen
             follows the long contours while the short strokes around it are
             put down in its wake, each along its own length;
  3. wash    broad brush strokes lay flat colour in, region by region;
  4. glaze   one long pass that brings the rendering and the print up.

The output of this module is a set of "time maps" (for every pixel, the moment
it appears) and the cursor's path, so the renderer only has to compare against
the clock. Times are in seconds, places in page pixels.
"""

from __future__ import annotations

import bisect
from dataclasses import dataclass, field

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

import prep
from prep import H, HALF_H, HALF_W, W

# ---- the running order ------------------------------------------------------
T_INTRO = 0.8
T_PENCIL = 6.4
T_INK = 12.0
T_WASH = 7.2
T_GLAZE = 2.4
T_HOLD = 2.8
T_OUT = 1.6
PENCIL_AT = T_INTRO
INK_AT = PENCIL_AT + T_PENCIL
WASH_AT = INK_AT + T_INK
GLAZE_AT = WASH_AT + T_WASH
HOLD_AT = GLAZE_AT + T_GLAZE
OUT_AT = HOLD_AT + T_HOLD
TOTAL = OUT_AT + T_OUT

# How fast a hand moves, in pixels a second as seen on the finished frame: this is
# what keeps the cursor calm. A pass is given as many strokes as fit at these speeds.
ZOOM = {"pencil": 0.48, "ink": 0.86}
DRAW_SPEED = {"pencil": 760.0, "ink": 500.0}
AIR_SPEED = 900.0
AIR_SETTLE = 0.14

# ---- the cover's areas, in the order a pixel is matched to them -------------------
ZONES = [
    ("corner", (0.00, 0.00, 0.145, 0.245)),
    ("title", (0.145, 0.00, 1.00, 0.245)),
    ("lamp", (0.33, 0.19, 0.61, 0.33)),
    ("burst", (0.00, 0.245, 0.37, 0.45)),
    ("head", (0.24, 0.40, 0.63, 0.665)),
    ("keys", (0.00, 0.875, 1.00, 1.00)),
    ("hands", (0.05, 0.69, 0.97, 0.875)),
    ("woman", (0.62, 0.24, 1.00, 0.74)),
    ("shirt", (0.00, 0.53, 0.80, 0.86)),
]
NAMES = [name for name, _ in ZONES] + ["back"]
# The order they are inked in: the figure first, the lettering near the end, the background last.
INK_ORDER = ["head", "shirt", "hands", "keys", "woman", "lamp", "burst", "title", "corner", "back"]


def zone_at(x: float, y: float) -> int:
    nx, ny = x / W, y / H
    for i, (_, (x0, y0, x1, y1)) in enumerate(ZONES):
        if x0 <= nx < x1 and y0 <= ny < y1:
            return i
    return len(ZONES)


def zone_map(shape) -> np.ndarray:
    h, w = shape
    out = np.full((h, w), len(ZONES), dtype=np.int32)
    for i, (_, (x0, y0, x1, y1)) in reversed(list(enumerate(ZONES))):
        out[int(y0 * h) : int(np.ceil(y1 * h)), int(x0 * w) : int(np.ceil(x1 * w))] = i
    return out


# ---- the cursor's path --------------------------------------------------------

def ease(u: float) -> float:
    """A hand's move: off the mark gently, never quite stopping dead."""
    u = min(max(u, 0.0), 1.0)
    return 0.3 * u + 0.7 * (u * u * (3 - 2 * u))


_US = np.linspace(0.0, 1.0, 512)
_VS = 0.3 * _US + 0.7 * (_US * _US * (3 - 2 * _US))


def unease(v):
    """How far through its time a move is when it is this far along its line (the inverse of `ease`)."""
    return np.interp(v, _VS, _US)


@dataclass
class Move:
    t0: float
    t1: float
    pts: np.ndarray  # N x 2
    tool: str  # pencil | ink | brush | glaze | none
    down: bool
    colour: tuple = (20, 20, 20)
    s: np.ndarray = field(default=None, repr=False)  # cumulative length

    def __post_init__(self):
        if len(self.pts) < 2:
            self.pts = np.repeat(self.pts[:1], 2, axis=0)
        seg = np.hypot(*np.diff(self.pts, axis=0).T)
        self.s = np.concatenate([[0.0], np.cumsum(seg)])

    @property
    def length(self) -> float:
        return float(self.s[-1])

    def at(self, t: float) -> np.ndarray:
        u = (t - self.t0) / max(self.t1 - self.t0, 1e-6)
        u = min(max(u, 0.0), 1.0)
        d = (ease(u) if self.down else u * u * (3 - 2 * u)) * self.s[-1]
        i = int(np.searchsorted(self.s, d, side="right")) - 1
        i = min(max(i, 0), len(self.pts) - 2)
        span = self.s[i + 1] - self.s[i]
        k = (d - self.s[i]) / span if span > 0 else 0.0
        return self.pts[i] + (self.pts[i + 1] - self.pts[i]) * k


class Path:
    """Everything the cursor does, end to end, with no jumps."""

    def __init__(self, start: np.ndarray):
        self.moves: list[Move] = []
        self.here = np.array(start, dtype=np.float32)
        self.now = 0.0

    def wait(self, until: float, tool: str = "none"):
        if until > self.now + 1e-6:
            self.moves.append(Move(self.now, until, np.stack([self.here, self.here]), tool, False))
            self.now = until

    def glide(self, to: np.ndarray, t1: float, tool: str = "none", colour=(20, 20, 20), bow: float = 0.16):
        """Lift and cross to somewhere, on a slight arc."""
        to = np.array(to, dtype=np.float32)
        a, b = self.here, to
        mid = (a + b) / 2
        d = b - a
        normal = np.array([-d[1], d[0]], dtype=np.float32)
        ctrl = mid + normal * bow
        u = np.linspace(0, 1, 24)[:, None]
        pts = (1 - u) ** 2 * a + 2 * (1 - u) * u * ctrl + u**2 * b
        self.moves.append(Move(self.now, max(t1, self.now + 1e-3), pts.astype(np.float32), tool, False, colour))
        self.here, self.now = to, max(t1, self.now + 1e-3)

    def cross(self, to: np.ndarray, zoom: float, tool: str = "none", bow: float = 0.16):
        """Cross to somewhere at an unhurried pace, however far it is."""
        dist = float(np.hypot(*(np.array(to, dtype=np.float32) - self.here)))
        self.glide(to, self.now + AIR_SETTLE + dist * zoom / AIR_SPEED, tool, bow=bow)

    def draw(self, pts: np.ndarray, t1: float, tool: str, colour=(20, 20, 20)):
        pts = np.asarray(pts, dtype=np.float32)
        self.moves.append(Move(self.now, max(t1, self.now + 1e-3), pts, tool, True, colour))
        self.here, self.now = pts[-1].copy(), max(t1, self.now + 1e-3)

    def finish(self):
        self.starts = [m.t0 for m in self.moves]

    def move_at(self, t: float) -> Move:
        if len(getattr(self, "starts", ())) != len(self.moves):
            self.starts = [m.t0 for m in self.moves]
        i = bisect.bisect_right(self.starts, t) - 1
        return self.moves[min(max(i, 0), len(self.moves) - 1)]

    def at(self, t: float) -> np.ndarray:
        return self.move_at(t).at(t)

    def sample(self, t0: float, t1: float, hz: float = 240.0):
        ts = np.arange(t0, t1, 1.0 / hz)
        return ts, np.array([self.at(float(t)) for t in ts], dtype=np.float32)


# ---- strokes --------------------------------------------------------------

@dataclass
class Stroke:
    pts: np.ndarray  # smoothed, page pixels
    length: float
    zone: int
    t0: float = 0.0
    dur: float = 0.1
    flip: bool = False  # drawn from its far end


def make_strokes(lines) -> list[Stroke]:
    out = []
    for line in lines:
        pts = prep.smooth(line) * 2.0 + 1.0
        mid = pts[len(pts) // 2]
        out.append(Stroke(pts, prep.length_of(pts), zone_at(float(mid[0]), float(mid[1]))))
    return out


def pass_over(path: Path, strokes: list[Stroke], order_names: list[str], at: float, total: float, tool: str,
              min_len: float, wake: float, rng, colour=(20, 20, 20), shortest: float = 0.9) -> dict:
    """
    One pass over the page: zone by zone, the cursor draws the long strokes it has
    time for at a hand's pace, and the rest go down around it, each along its own length.
    """
    zoom = ZOOM[tool]
    by_zone: dict[int, list[int]] = {}
    for i, s in enumerate(strokes):
        by_zone.setdefault(s.zone, []).append(i)
    zones = [NAMES.index(n) for n in order_names if NAMES.index(n) in by_zone]
    weight = {z: sum(strokes[i].length for i in by_zone[z]) ** 0.5 for z in zones}
    whole = sum(weight.values())
    spans = {z: total * weight[z] / whole for z in zones}
    # No area is rushed: short ones are topped up from the long ones.
    short = sum(max(0.0, shortest - v) for v in spans.values())
    spare = sum(max(0.0, v - shortest) for v in spans.values())
    spans = {z: (shortest if v < shortest else v - (v - shortest) * short / spare) for z, v in spans.items()} if spare > short else spans
    windows = {}
    t = at
    for z in zones:
        windows[z] = (t, t + spans[z])
        t += spans[z]

    for z in zones:
        a, b = windows[z]
        mine = by_zone[z]
        left = sorted((i for i in mine if strokes[i].length >= min_len), key=lambda i: -strokes[i].length)
        picks: list[tuple[int, float, float]] = []  # stroke, time to reach it, time to draw it
        here, spent = path.here, 0.0
        while left:
            # Of the longest few left, the nearest: long lines, little travel.
            best, best_d, best_flip = None, 1e18, False
            for i in left[:5]:
                p = strokes[i].pts
                for flip, tip in ((False, p[0]), (True, p[-1])):
                    d = float(np.hypot(*(tip - here)))
                    if d < best_d:
                        best, best_d, best_flip = i, d, flip
            air = AIR_SETTLE + best_d * zoom / AIR_SPEED
            draw = strokes[best].length * zoom / DRAW_SPEED[tool]
            if picks and spent + air + draw > (b - a) * 1.08:
                break
            strokes[best].flip = best_flip
            picks.append((best, air, draw))
            spent += air + draw
            left.remove(best)
            here = strokes[best].pts[0] if best_flip else strokes[best].pts[-1]
            if spent >= (b - a) * 0.92:
                break
        if picks:
            # Fill the time exactly: a little slower or quicker than the nominal pace, never rushed.
            scale = (b - a) / spent
            for i, air, draw in picks:
                p = strokes[i].pts if not strokes[i].flip else strokes[i].pts[::-1]
                path.glide(p[0], path.now + air * scale, tool, colour)
                strokes[i].t0 = path.now
                strokes[i].dur = draw * scale
                path.draw(p, path.now + draw * scale, tool, colour)
        path.wait(b, tool)

        # Everything else in the zone goes down in the cursor's wake: when it is nearest, a touch later the further off.
        picked = {i for i, _, _ in picks}
        rest = [i for i in mine if i not in picked]
        if not rest:
            continue
        ts, ps = path.sample(a, b)
        mids = np.array([strokes[i].pts[len(strokes[i].pts) // 2] for i in rest], dtype=np.float32)
        for start in range(0, len(rest), 512):
            block = mids[start : start + 512]
            d = np.hypot(block[:, None, 0] - ps[None, :, 0], block[:, None, 1] - ps[None, :, 1])
            near = d.argmin(axis=1)
            for j, i in enumerate(rest[start : start + 512]):
                s = strokes[i]
                reach = float(d[j, near[j]])
                s.dur = float(np.clip(s.length / 1300.0, 0.06, 0.42))
                s.t0 = float(min(ts[near[j]] + reach / wake + rng.uniform(0.0, 0.22), b + 0.25 - s.dur))
                tip = ps[near[j]]
                s.flip = bool(np.hypot(*(s.pts[-1] - tip)) < np.hypot(*(s.pts[0] - tip)))
    return {NAMES[z]: w for z, w in windows.items()}


# ---- pencils ----------------------------------------------------------------

def ellipse(cx, cy, rx, ry, turns=1.12, start=-2.2, n=48):
    a = start + np.linspace(0, 2 * np.pi * turns, n)
    return np.stack([(cx + np.cos(a) * rx) * W, (cy + np.sin(a) * ry) * H], axis=1).astype(np.float32)


def through(points: np.ndarray, n: int = 160) -> np.ndarray:
    """One flowing line through a few points (a Catmull-Rom spline)."""
    p = np.concatenate([points[:1], points, points[-1:]])
    out = []
    per = max(2, n // (len(points) - 1))
    for i in range(1, len(p) - 2):
        t = np.linspace(0, 1, per, endpoint=False)[:, None]
        a, b, c, d = p[i - 1], p[i], p[i + 1], p[i + 2]
        out.append(0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t**2 + (-a + 3 * b - 3 * c + d) * t**3))
    out.append(points[-1:])
    return np.concatenate(out).astype(np.float32)


def curve(*pts, n=64):
    """A flowing line through a few points (given 0..1 across the page)."""
    return through(np.array(pts, dtype=np.float32) * np.array([W, H], dtype=np.float32), n)


# The under-drawing's first gestures: the head, the reach of the arms, the hands on the keys, the light, the title.
CONSTRUCTION = [
    ellipse(0.44, 0.545, 0.150, 0.110, turns=1.06),
    curve((0.05, 0.76), (0.22, 0.66), (0.44, 0.62), (0.66, 0.67), (0.80, 0.74)),
    curve((0.10, 0.83), (0.26, 0.77), (0.44, 0.86), (0.62, 0.81), (0.78, 0.79), (0.94, 0.87)),
    curve((0.20, 0.74), (0.33, 0.52), (0.45, 0.30), (0.52, 0.29), (0.66, 0.50), (0.78, 0.66)),
    curve((0.17, 0.215), (0.56, 0.205), (0.97, 0.195)),
]


def wobble(pts: np.ndarray, rng, amount: float) -> np.ndarray:
    """A line as a quick hand would rough it in: nearly right, a little off."""
    n = len(pts)
    if n < 3:
        return pts
    knots = max(3, n // 12)
    off = rng.normal(0, amount, size=(knots, 2)).astype(np.float32)
    x = np.linspace(0, knots - 1, n)
    i = np.clip(x.astype(int), 0, knots - 2)
    f = (x - i)[:, None]
    return pts + off[i] * (1 - f) + off[i + 1] * f


def rasterise(strokes: list[tuple[np.ndarray, float, float]], width: float):
    """Lines into a coverage image and a time map: each pixel carries the moment its bit of line is first drawn."""
    big = 2
    cover = Image.new("L", (W * big, H * big), 0)
    when = Image.new("F", (W, H), 1e9)
    dc, dw = ImageDraw.Draw(cover), ImageDraw.Draw(when)
    pieces = []
    for pts, t0, dur in strokes:
        if len(pts) < 2:
            continue
        seg = np.hypot(*np.diff(pts, axis=0).T)
        s = np.concatenate([[0.0], np.cumsum(seg)])
        total = s[-1] if s[-1] > 0 else 1.0
        dc.line([(float(x) * big, float(y) * big) for x, y in pts], fill=255, width=int(round(width * big)), joint="curve")
        step = max(1, len(pts) // 40)
        for i in range(0, len(pts) - 1, step):
            j = min(i + step, len(pts) - 1)
            pieces.append((float(t0 + dur * unease(s[j] / total)), tuple(map(float, pts[i])), tuple(map(float, pts[j]))))
    # Latest first, so where lines cross the earlier one's time is the one that stays.
    for t, a, b in sorted(pieces, reverse=True):
        dw.line([a, b], fill=t, width=int(width + 3))
    cover = cover.resize((W, H), Image.LANCZOS).filter(ImageFilter.GaussianBlur(0.5))
    return np.asarray(cover, dtype=np.float32) / 255.0, np.asarray(when, dtype=np.float32)


# ---- colour -----------------------------------------------------------------

def soak(when: np.ndarray, mask: np.ndarray, per_step: float, steps: int = 90) -> np.ndarray:
    """Colour creeps from where the brush went into the corners of its area that it missed."""
    out = when.copy()
    for _ in range(steps):
        todo = mask & (out > 1e8)
        if not todo.any():
            break
        p = np.pad(out, 1, constant_values=1e9)
        near = np.minimum(np.minimum(p[:-2, 1:-1], p[2:, 1:-1]), np.minimum(p[1:-1, :-2], p[1:-1, 2:]))
        take = todo & (near < 1e8)
        if not take.any():
            break
        out[take] = near[take] + per_step
    return out


def stamp(when: np.ndarray, pts: np.ndarray, times: np.ndarray, radius: float, scale: float = 0.25):
    """Run a round brush along a route: every pixel it covers gets the moment the brush reached it (the edge a beat later)."""
    h, w = when.shape
    r = radius * scale
    ri = int(np.ceil(r))
    yy, xx = np.mgrid[-ri : ri + 1, -ri : ri + 1].astype(np.float32)
    for (px, py), t in zip(pts * scale, times):
        cx, cy = int(round(float(px))), int(round(float(py)))
        x0, x1, y0, y1 = max(cx - ri, 0), min(cx + ri + 1, w), max(cy - ri, 0), min(cy + ri + 1, h)
        if x0 >= x1 or y0 >= y1:
            continue
        d = np.hypot(xx[y0 - cy + ri : y1 - cy + ri, x0 - cx + ri : x1 - cx + ri] + (cx - px), yy[y0 - cy + ri : y1 - cy + ri, x0 - cx + ri : x1 - cx + ri] + (cy - py)) / r
        patch = when[y0:y1, x0:x1]
        np.minimum(patch, np.where(d <= 1.0, t + 0.10 * d * d, 1e9), out=patch)


# ---- putting it together ------------------------------------------------------

def build(cover_path, seed: int = 7) -> dict:
    rng = np.random.default_rng(seed)
    page = prep.load_page(cover_path)
    ink, under = prep.split_ink(page)
    flats = prep.flat_colours(under)

    lum = prep.luminance(page)
    half = np.asarray(Image.fromarray((lum * 255).astype(np.uint8)).resize((HALF_W, HALF_H), Image.BOX), dtype=np.float32) / 255.0
    core = half < 0.27
    lines = prep.join(prep.trace(prep.thin(core)))
    strokes = make_strokes(lines)
    stroke_id, along = prep.assign(core.shape, lines, half < 0.42)
    depth = prep.depth_of(core)

    # The cursor waits beside the blank page, and comes back there when the page is done.
    rest = np.array([W * 1.13, H * 0.80], dtype=np.float32)
    path = Path(rest)
    path.wait(0.2)

    # 1. Pencil. First the big shapes, drawn by the cursor itself at a sketching pace...
    pencil_strokes: list[tuple[np.ndarray, float, float]] = []
    build_for = T_PENCIL * 0.64
    path.glide(CONSTRUCTION[0][0], PENCIL_AT, "pencil", bow=-0.1)
    zoom = ZOOM["pencil"]
    draws = [prep.length_of(c) * zoom / DRAW_SPEED["pencil"] for c in CONSTRUCTION]
    airs = [0.0] + [AIR_SETTLE + float(np.hypot(*(CONSTRUCTION[i][0] - CONSTRUCTION[i - 1][-1]))) * zoom / AIR_SPEED for i in range(1, len(CONSTRUCTION))]
    scale = build_for / (sum(draws) + sum(airs))
    for shape, draw, air in zip(CONSTRUCTION, draws, airs):
        if air:
            path.glide(shape[0], path.now + air * scale, "pencil")
        pencil_strokes.append((wobble(shape, rng, 3.0), path.now, draw * scale))
        path.draw(shape, path.now + draw * scale, "pencil")
    # ...then the main lines are roughed in, in the wake of one unhurried pass over the page.
    rough = [Stroke(s.pts.copy(), s.length, s.zone) for s in strokes if s.length >= 46]
    centres = np.array([[0.44, 0.50], [0.30, 0.74], [0.66, 0.84], [0.82, 0.50], [0.56, 0.14], [0.20, 0.24]], dtype=np.float32) * np.array([W, H], dtype=np.float32)
    tour = through(centres)
    a, b = path.now + 0.45, PENCIL_AT + T_PENCIL
    path.glide(tour[0], a, "pencil")
    path.draw(tour, b, "none")
    ts, ps = path.sample(a, b)
    for s in rough:
        mid = s.pts[len(s.pts) // 2]
        d = np.hypot(ps[:, 0] - mid[0], ps[:, 1] - mid[1])
        near = int(d.argmin())
        s.dur = float(np.clip(s.length / 1700.0, 0.06, 0.32))
        s.t0 = float(min(ts[near] + d[near] / 2600.0 + rng.uniform(0.0, 0.2), b + 0.1 - s.dur))
        s.flip = bool(np.hypot(*(s.pts[-1] - ps[near])) < np.hypot(*(s.pts[0] - ps[near])))
        pts = s.pts[:: max(1, len(s.pts) // 24)]
        pts = wobble(pts[::-1] if s.flip else pts, rng, 2.2)
        pencil_strokes.append((pts, s.t0, s.dur))
        if s.length > 120:  # gone over twice, as roughs are
            pencil_strokes.append((wobble(pts, rng, 2.6)[: max(2, int(len(pts) * 0.8))], s.t0 + s.dur * 0.6, s.dur * 0.7))
    pencil_cover, pencil_when = rasterise(pencil_strokes, 3.4)

    # 2. Ink.
    path.wait(INK_AT, "ink")
    windows = pass_over(path, strokes, INK_ORDER, INK_AT, T_INK, "ink", min_len=110, wake=1700.0, rng=rng)
    t0 = np.array([s.t0 for s in strokes], dtype=np.float32)
    dur = np.array([s.dur for s in strokes], dtype=np.float32)
    flip = np.array([s.flip for s in strokes], dtype=bool)
    have = stroke_id >= 0
    sid = np.where(have, stroke_id, 0)
    run = unease(np.where(flip[sid], 1.0 - along, along)).astype(np.float32)
    # Thick blacks are filled in after their outlines, hatched across.
    yy, xx = np.mgrid[0:HALF_H, 0:HALF_W].astype(np.float32)
    fill = np.clip(depth - 2.0, 0, None)
    hatch = ((xx - yy) / 11.0) % 1.0
    ink_when = t0[sid] + dur[sid] * run + np.minimum(fill * 0.05, 1.0) + np.where(fill > 2, hatch * 0.25, 0.0)
    zones_half = zone_map(core.shape)
    ends = np.array([windows.get(n, (INK_AT, INK_AT + T_INK))[1] for n in NAMES], dtype=np.float32)
    ink_when = np.where(have, ink_when, ends[zones_half] - 0.1)
    ink_when = np.minimum(ink_when, INK_AT + T_INK + 0.5)
    ink_when = np.repeat(np.repeat(ink_when, 2, axis=0), 2, axis=1).astype(np.float32)
    # The pencil under an area is rubbed out once that area is inked.
    rub = Image.fromarray(ends[zone_map((H // 8, W // 8))].astype(np.float32), mode="F").resize((W, H), Image.BILINEAR)
    pencil_until = np.asarray(rub, dtype=np.float32)

    # 3. Wash: flat colour laid in with a broad brush, in a few long strokes down the page.
    path.wait(WASH_AT, "brush")
    rows = 7
    spacing = H / rows
    radius = spacing * 0.78
    tilt = np.deg2rad(-7.0)
    route_parts = []
    for k in range(rows):
        yc = spacing * (k + 0.5)
        x0, x1 = (W * 0.06, W * 0.94) if k % 2 == 0 else (W * 0.94, W * 0.06)
        n = 60
        xs = np.linspace(x0, x1, n)
        # Each stroke leans and bows a little, as an arm's sweep does.
        ys = yc + (xs - W / 2) * np.tan(tilt) + np.sin(np.linspace(0, np.pi, n)) * spacing * 0.10 * (1 if k % 2 == 0 else -1)
        row = np.stack([xs, ys], axis=1)
        if route_parts:
            p0, p3 = route_parts[-1][-1], row[0]
            out = np.array([1.0 if (k - 1) % 2 == 0 else -1.0, 0.0]) * radius * 0.5
            t = np.linspace(0, 1, 14)[1:-1, None]
            route_parts.append((1 - t) ** 3 * p0 + 3 * (1 - t) ** 2 * t * (p0 + out) + 3 * (1 - t) * t**2 * (p3 + out) + t**3 * p3)
        route_parts.append(row)
    route = np.concatenate(route_parts).astype(np.float32)
    path.cross(route[0], 0.5, "brush")
    a, b = path.now, WASH_AT + T_WASH - 0.15
    seg = np.hypot(*np.diff(route, axis=0).T)
    s = np.concatenate([[0.0], np.cumsum(seg)])
    us = np.linspace(0, 1, max(8, int(s[-1] / 6)))
    times = a + (b - a) * us
    d = np.array([ease(float(u)) for u in us]) * s[-1]
    pts = np.stack([np.interp(d, s, route[:, 0]), np.interp(d, s, route[:, 1])], axis=1)
    wash_when = np.full((H // 4, W // 4), 1e9, dtype=np.float32)
    stamp(wash_when, pts, times, radius)
    wash_when = soak(wash_when, np.ones_like(wash_when, dtype=bool), 0.012)
    path.draw(route, b, "brush")
    # Bristles: the leading edge of a stroke is ragged along its length.
    streak = prep._box(prep.blur(rng.normal(0, 1, size=wash_when.shape).astype(np.float32), 1.2), 9, 1)
    wash_when = wash_when + streak / (np.abs(streak).max() + 1e-6) * 0.10
    wash_when = np.asarray(Image.fromarray(wash_when.astype(np.float32), mode="F").resize((W, H), Image.BILINEAR), dtype=np.float32)

    # 4. Glaze: one long S back up the page; the rendering comes up behind the cursor.
    path.wait(GLAZE_AT, "glaze")
    p = np.linspace(0, 1, 80)
    glide = np.stack([(0.5 + 0.34 * np.sin(p * 2 * np.pi * 1.0 + 2.6)) * W, (0.97 - 0.93 * p) * H], axis=1).astype(np.float32)
    path.cross(glide[0], 0.44, "glaze")
    glaze_from, glaze_to = path.now, GLAZE_AT + T_GLAZE - 0.2
    path.draw(glide, glaze_to, "glaze")
    yy = np.mgrid[0:H, 0:W][0].astype(np.float32)
    front = np.clip((0.97 - yy / H) / 0.93, 0, 1)
    # Where on its way up the cursor is at each moment (it eases), so the front keeps pace with it.
    glaze_when = (glaze_from + (glaze_to - glaze_from) * unease(front)).astype(np.float32)
    glaze_when += prep.blur(rng.normal(0, 1, size=(H // 8, W // 8)).astype(np.float32), 2.0).repeat(8, 0).repeat(8, 1)[:H, :W] * 0.25

    # Back to rest beside the finished page.
    path.cross(rest, 0.42, "none", bow=0.22)
    path.wait(TOTAL + 0.5)
    path.finish()

    return {
        "page": page, "ink": ink, "under": under, "flats": flats,
        "pencil_cover": pencil_cover, "pencil_when": pencil_when, "pencil_until": pencil_until,
        "ink_when": ink_when, "wash_when": wash_when, "glaze_when": glaze_when,
        "path": path, "windows": windows, "brush_radius": radius,
    }
