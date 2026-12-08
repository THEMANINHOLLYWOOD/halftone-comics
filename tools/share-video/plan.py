"""The film's plan: where the cursor goes, and when every mark appears.

One cursor makes the PIANISSIMO cover the way a person would:
  1. pencil  a loose blue under-drawing: big construction shapes first, then
             the main lines, roughed in;
  2. ink     over the pencil, the focal figure first, area by area; the pen
             follows the long contours while the short strokes around it are
             put down in its wake, each along its own length;
  3. wash    broad brush strokes lay flat colour in, band by band;
  4. glaze   one long pass that brings the rendering and the print up.
Then the cursor leaves the page, the page clears, and it all comes round again.

The film is a loop, and nothing in it stops or jumps. The cursor's whole path is
one line: it slows into the end of a stroke without stopping, swings through the
air to the next and lands already moving the way that stroke goes. The path ends
where and as it began (beside the blank sheet, at its slowest), and that is where
the film's first frame is.

The output of this module is a set of "time maps" (for every pixel, the moment
it appears) and the cursor's path, so the renderer only has to compare against
the clock. Times are in seconds, places in page pixels.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

import prep
from prep import H, HALF_H, HALF_W, W

# ---- the running order ------------------------------------------------------
FPS = 60
FRAMES = 1920  # a multiple of 32, which makes the sound a whole number of AAC frames: both tracks end together
TOTAL = FRAMES / FPS
T_IN = 1.2  # the cursor comes in over the blank sheet
T_PENCIL = 7.4
T_INK = 11.2
T_WASH = 5.8
T_GLAZE = 2.4
T_HOLD = 1.95  # the finished page, the cursor drawing away from it
T_OUT = 1.75  # the page clears: the rendering goes, then the colour, then the ink
PENCIL_AT = T_IN
INK_AT = PENCIL_AT + T_PENCIL
WASH_AT = INK_AT + T_INK
GLAZE_AT = WASH_AT + T_WASH
HOLD_AT = GLAZE_AT + T_GLAZE
OUT_AT = HOLD_AT + T_HOLD
BLANK_AT = OUT_AT + T_OUT  # blank paper from here, for a moment before the loop comes round
assert BLANK_AT < TOTAL

# How close the camera is in each part (frame pixels per page pixel). The page fits the frame below 0.469.
Z_WIDE = 0.440
Z_PENCIL = 0.468
Z_INK = 0.70

# How fast a hand moves, in pixels a second as seen on the finished frame: this is
# what keeps the cursor calm. A pass is given as many strokes as fit at these speeds.
ZOOM = {"pencil": Z_PENCIL, "rough": Z_PENCIL, "ink": Z_INK, "brush": 0.49, "glaze": 0.455}
DRAW_SPEED = {"pencil": 700.0, "rough": 640.0, "ink": 430.0, "brush": 580.0, "glaze": 580.0}
AIR_SPEED = 620.0
AIR_SETTLE = 0.16

# How the hand takes a line.
JOIN = 0.40  # the share of its pace the hand keeps where one line runs straight on into the next: it never stops
JOIN_BACK = 0.09  # and where the next line doubles back on it
RAMP_TIME = 0.22  # seconds it takes to gather pace, and to lose it
TURN = 8000.0  # the hardest the hand is ever pulled sideways round a bend, in frame pixels a second per second
SWING = 0.30  # how far the hand follows through after a line, and leads into the next (as a share of the way between)
ROUNDING = 0.030  # seconds: a last rounding-off of the whole path, so no join has a corner in it
REST_SPEED = 64.0  # page pixels a second at the cursor's slowest, out beside the sheet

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
# The order they are inked in: the figure first, down to the keys; then up the page to the lettering.
# One slow way down and one slow way up for the camera. (What is in none of these areas, the odd bit of
# background, is inked whenever the pen is working nearest it.)
INK_ORDER = ["head", "shirt", "hands", "keys", "woman", "burst", "lamp", "title", "corner"]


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


# ---- easing and smoothing -----------------------------------------------------

def smoothstep(u):
    u = np.clip(u, 0.0, 1.0)
    return u * u * (3.0 - 2.0 * u)


def smoother(u):
    """Smoothstep's gentler cousin: no speed and no acceleration at either end."""
    u = np.clip(u, 0.0, 1.0)
    return u * u * u * (u * (6.0 * u - 15.0) + 10.0)


# A stroke that is put down without the cursor goes off the mark gently and never quite stops dead: this far along
# its line (_VS) when it is this far through its time (_US).
_US = np.linspace(0.0, 1.0, 512)
_VS = 0.3 * _US + 0.7 * (_US * _US * (3 - 2 * _US))


def unease(v):
    """How far through its time such a stroke is when it is this far along its line."""
    return np.interp(v, _VS, _US)


def gauss_wrap(a, sigma: float) -> np.ndarray:
    """Smooth a looping signal in time, so its end meets its start (sigma in samples)."""
    a = np.asarray(a, dtype=np.float64)
    f = np.fft.rfftfreq(a.shape[0])
    g = np.exp(-2.0 * (np.pi * f * sigma) ** 2).reshape((-1,) + (1,) * (a.ndim - 1))
    return np.fft.irfft(np.fft.rfft(a, axis=0) * g, a.shape[0], axis=0)


def gauss_edge(a: np.ndarray, sigma: float) -> np.ndarray:
    """Smooth a signal that does not loop (its ends are held)."""
    k = max(1, int(sigma * 3.5))
    x = np.arange(-k, k + 1)
    g = np.exp(-0.5 * (x / max(sigma, 1e-6)) ** 2)
    return np.convolve(np.pad(a, k, mode="edge"), g / g.sum(), mode="valid")


def least_near(a: np.ndarray, reach: float) -> np.ndarray:
    """The least value within `reach` points either side of each point."""
    k = int(round(reach))
    if k < 1 or len(a) < 2:
        return a
    padded = np.concatenate([np.full(k, a[0]), a, np.full(k, a[-1])])
    return np.lib.stride_tricks.sliding_window_view(padded, 2 * k + 1).min(axis=1)


def unit(v) -> np.ndarray:
    v = np.asarray(v, dtype=np.float64)
    n = float(np.hypot(*v))
    return v / n if n > 1e-9 else np.array([1.0, 0.0])


# ---- the cursor's path --------------------------------------------------------

def resample(pts, step: float = 3.0):
    """A line in even steps, and how far along it each point is."""
    pts = np.asarray(pts, dtype=np.float64)
    seg = np.hypot(*np.diff(pts, axis=0).T) if len(pts) > 1 else np.zeros(0)
    pts = pts[np.concatenate([[True], seg > 1e-6])]
    if len(pts) < 2:
        pts = np.stack([pts[0], pts[0] + [0.5, 0.0]])
    s = np.concatenate([[0.0], np.cumsum(np.hypot(*np.diff(pts, axis=0).T))])
    n = max(3, int(np.ceil(s[-1] / step)) + 1)
    si = np.linspace(0.0, s[-1], n)
    return np.stack([np.interp(si, s, pts[:, 0]), np.interp(si, s, pts[:, 1])], axis=1), si


def bends(pts: np.ndarray, s: np.ndarray) -> np.ndarray:
    """How tightly a line (in even steps) is turning at each of its points: one over the radius, in page pixels."""
    if len(pts) < 8:
        return np.zeros(len(pts))
    step = s[-1] / (len(pts) - 1)
    d = np.diff(pts, axis=0)
    turn = gauss_edge(np.unwrap(np.arctan2(d[:, 1], d[:, 0])), 12.0 / step)
    bend = np.abs(np.gradient(turn, step))
    return np.concatenate([bend[:1], (bend[1:] + bend[:-1]) / 2, bend[-1:]])


def lay(pts: np.ndarray, s: np.ndarray, ends, tool: str, duration: float = None):
    """When the cursor is at each point of a line, and its speed at either end.

    A hand gathers pace off the mark and loses it into the end (never stopping: `ends` is the share of its
    pace it keeps there), and goes slower round a bend than on the straight: it is never pulled sideways
    harder than TURN. Without a duration, the line is taken at the tool's own pace; with one, the same
    way but stretched to take exactly that long."""
    length = s[-1]
    step = length / (len(pts) - 1)
    full = DRAW_SPEED[tool] / ZOOM[tool]  # page pixels a second
    cap = np.minimum(1.0, np.sqrt(TURN / ZOOM[tool] / np.maximum(bends(pts, s), 1e-9)) / full)
    w = gauss_edge(least_near(cap, 12.0 / step), 14.0 / step)  # slowed in good time before the bend, and smoothly
    r = max(min(RAMP_TIME * 0.68 * full, 0.46 * length), 1e-6)
    w = w * (ends[0] + (1 - ends[0]) * smoothstep(s / r)) * (ends[1] + (1 - ends[1]) * smoothstep((length - s) / r))
    slow = 1.0 / (w * full)
    t = np.concatenate([[0.0], np.cumsum(0.5 * (slow[1:] + slow[:-1]) * np.diff(s))])
    c = 1.0 if duration is None else duration / t[-1]
    return t * c, float(w[0] * full / c), float(w[-1] * full / c)


def takes(line, tool: str) -> float:
    """How long a hand takes over a line with a tool, at that tool's own pace."""
    pts, s = resample(line)
    return float(lay(pts, s, (JOIN * 0.6, JOIN * 0.6), tool)[0][-1])


def carry(heading, travel) -> float:
    """How far one direction carries on into another: 1 straight on, 0 doubling back."""
    return float((1.0 + np.clip(np.dot(unit(heading), unit(travel)), -1.0, 1.0)) / 2.0)


def join_share(heading, travel) -> float:
    """The share of its pace the hand keeps through a join: most where it carries straight on, little where it doubles back."""
    return JOIN_BACK + (JOIN - JOIN_BACK) * carry(heading, travel) ** 2


def _air(length: float, v0: float, v1: float, duration: float, u: np.ndarray):
    """Speed through a crossing: from the speed it left the last line at to the speed the next begins at,
    quicker (or, with time to spare, slower) in between, and changing gently at both ends."""
    a = length / duration - (v0 + v1) / 2
    return v0 + (v1 - v0) * smoother(u) + a * 30.0 * u * u * (1 - u) ** 2, a


def most_air(length: float, v0: float, v1: float) -> float:
    """The longest a crossing can take without the cursor all but stopping on the way."""
    u = np.linspace(0.0, 1.0, 129)
    lo = 2.0 * length / (v0 + v1)
    hi = lo * 8.0
    for _ in range(30):
        mid = (lo + hi) / 2
        if _air(length, v0, v1, mid, u)[0].min() >= 0.3 * min(v0, v1):
            lo = mid
        else:
            hi = mid
    return lo


@dataclass
class Seg:
    """One piece of the cursor's path: a line drawn, or the crossing to it."""

    t0: float
    t1: float
    pts: np.ndarray  # the line, in even steps
    s: np.ndarray  # how far along it each point is
    t: np.ndarray  # and when the cursor is there, in seconds after t0
    tool: str  # pencil | rough | ink | brush | glaze | none
    down: bool

    def at(self, t) -> np.ndarray:
        d = np.interp(np.asarray(t, dtype=np.float64) - self.t0, self.t, self.s)
        return np.stack([np.interp(d, self.s, self.pts[:, 0]), np.interp(d, self.s, self.pts[:, 1])], axis=-1)

    def when(self, part):
        """The moment the cursor is this far along the line (0 at its start, 1 at its end)."""
        return self.t0 + np.interp(np.asarray(part, dtype=np.float64) * self.s[-1], self.s, self.t)


class Path:
    """Everything the cursor does, as one line with no stop, corner or jump in it. It ends as it began, so it loops."""

    HZ = 240

    def __init__(self, start, heading, speed: float):
        self.segs: list[Seg] = []
        self.here = np.array(start, dtype=np.float64)
        self.heading = unit(heading)
        self.speed = float(speed)
        self.now = 0.0
        self.home = (self.here.copy(), self.heading.copy(), self.speed)

    # -- building it --

    def _curve(self, to, heading, swing):
        """The way through the air to a point: following through from the last line, leading into the next.
        Where it has to double back, the follow-through is kept short: a small turn, taken slowly."""
        a, b = self.here, np.asarray(to, dtype=np.float64)
        dist = float(np.hypot(*(b - a)))
        out = self.heading * min(max(swing[0] * dist * (0.3 + 0.7 * carry(self.heading, b - a)), 6.0), 150.0)
        into = unit(heading) * min(max(swing[1] * dist * (0.3 + 0.7 * carry(heading, b - a)), 6.0), 150.0)
        u = np.linspace(0.0, 1.0, 96)[:, None]
        return resample((1 - u) ** 3 * a + 3 * (1 - u) ** 2 * u * (a + out) + 3 * (1 - u) * u**2 * (b - into) + u**3 * b)

    def _cross(self, pts, s, heading, speed: float, duration: float, tool: str):
        u = np.linspace(0.0, 1.0, 513)
        a = s[-1] / duration - (self.speed + speed) / 2
        # How far along it is at each moment (the speed above, added up).
        d = duration * (self.speed * u + (speed - self.speed) * (2.5 * u**4 - 3 * u**5 + u**6) + a * smoother(u))
        assert np.all(np.diff(d) > 0), "a crossing that doubles back: give it less time"
        t = np.interp(s, d, u) * duration
        self.segs.append(Seg(self.now, self.now + duration, pts, s, t, tool, False))
        self.here, self.heading, self.speed, self.now = pts[-1].copy(), unit(heading), float(speed), self.now + duration

    def to(self, point, heading, speed: float, until: float, tool: str = "none", swing=(SWING, SWING)):
        """Cross to a point, arriving at a moment, heading a way, at a speed."""
        pts, s = self._curve(point, heading, swing)
        self._cross(pts, s, heading, speed, until - self.now, tool)

    def stroke(self, line, air: float, draw: float, tool: str, then=None, down: bool = True, swing=(SWING, SWING)) -> Seg:
        """Cross to the start of a line (taking `air` seconds) and go along it (taking `draw`).
        `then` is where the hand goes next, if that is known: it lets the end of the line be taken at the right pace."""
        pts, s = resample(line)
        k = min(len(pts) - 1, 5)
        head, tail = unit(pts[k] - pts[0]), unit(pts[-1] - pts[-1 - k])
        ends = (join_share(head, pts[0] - self.here), join_share(tail, np.asarray(then, dtype=np.float64) - pts[-1]) if then is not None else JOIN * 0.6)
        way, way_s = self._curve(pts[0], head, swing)
        t, v0, v1 = lay(pts, s, ends, tool, draw)
        # A short hop with time to spare is not dawdled over: the line itself is taken more slowly instead.
        most = most_air(way_s[-1], self.speed, v0)
        if air > most:
            draw, air = draw + air - most, most
            t, v0, v1 = lay(pts, s, ends, tool, draw)
        self._cross(way, way_s, head, v0, air, tool)
        seg = Seg(self.now, self.now + draw, pts, s, t, tool, down)
        self.segs.append(seg)
        self.here, self.heading, self.speed, self.now = pts[-1].copy(), tail, v1, self.now + draw
        return seg

    def close(self, swing=(SWING, SWING)):
        """Back to where, and how, it all began: the loop's join."""
        self.to(self.home[0], self.home[1], self.home[2], TOTAL, "none", swing)
        self._tabulate()

    def raw(self, ts) -> np.ndarray:
        """Where the path is at these moments, before its last rounding-off (used while planning)."""
        ts = np.asarray(ts, dtype=np.float64)
        out = np.zeros((len(ts), 2))
        for seg in self.segs:
            m = (ts >= seg.t0 - 1e-9) & (ts <= seg.t1 + 1e-9)
            if m.any():
                out[m] = seg.at(ts[m])
        return out

    def sample(self, t0: float, t1: float, hz: float = 240.0):
        ts = np.arange(t0, t1, 1.0 / hz)
        return ts, self.raw(ts)

    def _tabulate(self):
        n = int(round(TOTAL * self.HZ))
        ts = np.arange(n) / self.HZ
        starts = np.array([seg.t0 for seg in self.segs])
        self.which = np.clip(np.searchsorted(starts, ts, side="right") - 1, 0, len(self.segs) - 1)
        self.table = gauss_wrap(self.raw(ts), ROUNDING * self.HZ)
        down = np.array([seg.down for seg in self.segs], dtype=np.float64)[self.which]
        tools = np.array([seg.tool for seg in self.segs])[self.which]
        # How firmly it is on the page, and which tool is in hand: both come and go over a few frames, never at once.
        self.press = np.clip(gauss_wrap(down, 0.040 * self.HZ), 0.0, 1.0)
        self.hand = {tool: np.clip(gauss_wrap((tools == tool).astype(np.float64), 0.085 * self.HZ), 0.0, 1.0) for tool in set(tools)}

    # -- reading it --

    def _look(self, table: np.ndarray, t: float):
        x = (t % TOTAL) * self.HZ
        i = int(x)
        f = x - i
        n = len(table)
        return table[i % n] * (1 - f) + table[(i + 1) % n] * f

    def at(self, t: float) -> np.ndarray:
        return self._look(self.table, t)

    def many(self, ts) -> np.ndarray:
        x = (np.asarray(ts, dtype=np.float64) % TOTAL) * self.HZ
        i = x.astype(int)
        f = (x - i)[:, None]
        n = len(self.table)
        return self.table[i % n] * (1 - f) + self.table[(i + 1) % n] * f

    def pressed(self, t: float) -> float:
        """How firmly the cursor is on the page: 0 in the air, 1 drawing."""
        return float(self._look(self.press, t))

    def holding(self, tool: str, t: float) -> float:
        """How much a tool is in hand: 0..1."""
        return float(self._look(self.hand[tool], t)) if tool in self.hand else 0.0

    def working(self, tool: str, ts) -> np.ndarray:
        """Whether the cursor is on the page with this tool at these moments (1 or 0)."""
        x = ((np.asarray(ts, dtype=np.float64) % TOTAL) * self.HZ).astype(int) % len(self.which)
        seg = [self.segs[i] for i in self.which[x]]
        return np.array([1.0 if (g.tool == tool and g.down) else 0.0 for g in seg])


# ---- strokes --------------------------------------------------------------

@dataclass
class Stroke:
    pts: np.ndarray  # smoothed, page pixels
    length: float
    zone: int
    t0: float = 0.0
    dur: float = 0.1
    flip: bool = False  # drawn from its far end
    seg: Seg = None  # the cursor's own drawing of it, if it drew it


def make_strokes(lines) -> list[Stroke]:
    out = []
    for line in lines:
        pts = prep.smooth(line) * 2.0 + 1.0
        mid = pts[len(pts) // 2]
        out.append(Stroke(pts, prep.length_of(pts), zone_at(float(mid[0]), float(mid[1]))))
    return out


def choose(strokes: list[Stroke], order_names: list[str], start, at: float, total: float, tool: str, min_len: float, shortest: float = 0.9):
    """
    What the cursor itself will draw in one pass over the page: zone by zone, the long strokes there is
    time for at a hand's pace. Each zone is first given a share of the time by how much there is to draw
    in it; once its strokes are chosen, the time is shared out again by what the cursor has to do in each,
    so that no zone is hurried more than another. Returns the zones in order, each with its window, its
    strokes (stroke, time to reach it, time to draw it) and the time those take at the hand's own pace.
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
    out = []
    here = np.asarray(start, dtype=np.float64)
    for z in zones:
        mine = by_zone[z]
        left = sorted((i for i in mine if strokes[i].length >= min_len), key=lambda i: -strokes[i].length)
        if not left:
            left = [max(mine, key=lambda i: strokes[i].length)]
        picks: list[tuple[int, float, float]] = []
        spent = 0.0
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
            draw = takes(strokes[best].pts, tool)
            if picks and spent + air + draw > spans[z] * 1.08:
                break
            strokes[best].flip = best_flip
            picks.append((best, air, draw))
            spent += air + draw
            left.remove(best)
            here = strokes[best].pts[0] if best_flip else strokes[best].pts[-1]
            if spent >= spans[z] * 0.92:
                break
        out.append([z, picks, spent])
    busy = sum(spent for _, _, spent in out)
    t = at
    for item in out:
        a, t = t, t + total * item[2] / busy
        item[1:1] = [a, t]
    return [tuple(item) for item in out]


def pass_over(path: Path, strokes: list[Stroke], chosen: list, then, tool: str) -> dict:
    """The cursor draws what was chosen for it, zone by zone, each zone filling its window exactly.
    `then` is where it goes after the last stroke."""
    drawn = [(strokes[i].pts[::-1] if strokes[i].flip else strokes[i].pts) for _, _, _, picks, _ in chosen for i, _, _ in picks]
    nexts = [line[0] for line in drawn[1:]] + [then]
    n = 0
    for z, a, b, picks, spent in chosen:
        # A little slower or quicker than the nominal pace, never rushed.
        scale = (b - path.now) / spent
        for k, (i, air, draw) in enumerate(picks):
            last = k == len(picks) - 1
            seg = path.stroke(drawn[n], air * scale, (b - path.now - air * scale) if last else draw * scale, tool, then=nexts[n])
            strokes[i].seg, strokes[i].t0, strokes[i].dur = seg, seg.t0, seg.t1 - seg.t0
            n += 1
    return {NAMES[z]: (a, b) for z, a, b, _, _ in chosen}


def in_wake(path: Path, strokes: list[Stroke], rest: list[int], a: float, b: float, wake: float, rng):
    """Strokes the cursor does not draw itself: each goes down when the cursor is nearest it, a touch later the further off."""
    if not rest:
        return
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


def curve(*pts, n=64, soft: float = 0.0):
    """A flowing line through a few points (given 0..1 across the page), its turns rounded off over `soft` page pixels."""
    line = through(np.array(pts, dtype=np.float32) * np.array([W, H], dtype=np.float32), n)
    if soft:
        even, _ = resample(line, 4.0)
        line = np.stack([gauss_edge(even[:, 0], soft / 4.0), gauss_edge(even[:, 1], soft / 4.0)], axis=1).astype(np.float32)
    return line


# The under-drawing's first gestures: the head, the reach of the arms, the light, the title.
# They run to and fro, each beginning near where the last one ended.
CONSTRUCTION = [
    ellipse(0.44, 0.545, 0.150, 0.110, turns=1.06, n=96),
    curve((0.05, 0.76), (0.22, 0.66), (0.44, 0.62), (0.66, 0.67), (0.80, 0.74))[::-1],
    curve((0.20, 0.74), (0.33, 0.52), (0.435, 0.305), (0.485, 0.262), (0.535, 0.305), (0.66, 0.50), (0.78, 0.66), soft=55.0),
    curve((0.17, 0.215), (0.56, 0.205), (0.97, 0.195))[::-1],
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


def rasterise(strokes: list[tuple], width: float):
    """Lines into a coverage image and a time map: each pixel carries the moment its bit of line is first drawn.
    A line is (points, start, duration), or (points, the cursor's own drawing of it)."""
    big = 2
    cover = Image.new("L", (W * big, H * big), 0)
    when = Image.new("F", (W, H), 1e9)
    dc, dw = ImageDraw.Draw(cover), ImageDraw.Draw(when)
    pieces = []
    for pts, *rest in strokes:
        if len(pts) < 2:
            continue
        seg = np.hypot(*np.diff(pts, axis=0).T)
        s = np.concatenate([[0.0], np.cumsum(seg)])
        total = s[-1] if s[-1] > 0 else 1.0
        dc.line([(float(x) * big, float(y) * big) for x, y in pts], fill=255, width=int(round(width * big)), joint="curve")
        times = rest[0].when(s / total) if len(rest) == 1 else rest[0] + rest[1] * unease(s / total)
        step = 1 if len(rest) == 1 else max(1, len(pts) // 40)  # in fine pieces where the cursor draws it, so the line keeps up with the tip
        for i in range(0, len(pts) - 1, step):
            j = min(i + step, len(pts) - 1)
            pieces.append((float(times[j]), tuple(map(float, pts[i])), tuple(map(float, pts[j]))))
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

def wash_route(rows: int = 5):
    """The broad brush's way down the page: a few long sweeps, to and fro. Returns the route and the brush's radius."""
    spacing = H / rows
    radius = spacing * 0.78
    tilt = np.deg2rad(-7.0)
    parts = []
    for k in range(rows):
        yc = spacing * (k + 0.5)
        x0, x1 = (W * 0.16, W * 0.84) if k % 2 == 0 else (W * 0.84, W * 0.16)
        n = 60
        xs = np.linspace(x0, x1, n)
        # Each stroke leans and bows a little, as an arm's sweep does.
        ys = yc + (xs - W / 2) * np.tan(tilt) + np.sin(np.linspace(0, np.pi, n)) * spacing * 0.10 * (1 if k % 2 == 0 else -1)
        row = np.stack([xs, ys], axis=1)
        if parts:
            p0, p3 = parts[-1][-1], row[0]
            out = np.array([1.0 if (k - 1) % 2 == 0 else -1.0, 0.0]) * radius * 0.5
            t = np.linspace(0, 1, 26)[1:-1, None]
            parts.append((1 - t) ** 3 * p0 + 3 * (1 - t) ** 2 * t * (p0 + out) + 3 * (1 - t) * t**2 * (p3 + out) + t**3 * p3)
        parts.append(row)
    return np.concatenate(parts).astype(np.float32), radius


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

    # ---- First, everything the cursor does, start to finish, as one unbroken line. ----

    # The lines it will follow. Pencil: the big shapes, then one unhurried pass over the page for the roughs.
    centres = np.array([[0.42, 0.47], [0.31, 0.72], [0.64, 0.81], [0.77, 0.50], [0.56, 0.19], [0.25, 0.25]], dtype=np.float32) * np.array([W, H], dtype=np.float32)
    tour = through(centres)
    # Ink: the long strokes of each area in turn.
    chosen = choose(strokes, INK_ORDER, tour[-1], INK_AT, T_INK, "ink", min_len=110)
    first_ink = next(strokes[i].pts[-1 if strokes[i].flip else 0] for _, _, _, picks, _ in chosen for i, _, _ in picks)
    # Wash: a broad brush, in a few long strokes down the page. Glaze: one long S back up it.
    route, radius = wash_route()
    p = np.linspace(0, 1, 120)
    glide = np.stack([(0.5 + 0.27 * np.sin(p * 2 * np.pi + 0.9)) * W, (0.935 - 0.885 * p) * H], axis=1).astype(np.float32)

    # The loop's join: the cursor out beside the blank sheet, at its slowest, already turning in towards the page.
    path = Path(np.array([W * 1.15, H * 0.60]), (-0.50, 0.87), REST_SPEED)

    # 1. Pencil. First the big shapes, drawn by the cursor itself at a sketching pace...
    build_for = T_PENCIL * 0.70  # the rest is for the roughs
    zoom = ZOOM["pencil"]
    draws = [takes(c, "pencil") for c in CONSTRUCTION]
    airs = [0.0] + [AIR_SETTLE + float(np.hypot(*(CONSTRUCTION[i][0] - CONSTRUCTION[i - 1][-1]))) * zoom / AIR_SPEED for i in range(1, len(CONSTRUCTION))]
    scale = build_for / (sum(draws) + sum(airs))
    pace = {"pencil": 1 / scale, "rough": takes(tour, "rough") / (T_PENCIL - build_for - 0.5)}
    nexts = [c[0] for c in CONSTRUCTION[1:]] + [tour[0]]
    shapes = [path.stroke(shape, air * scale if air else T_IN, draw * scale, "pencil", then=then) for shape, draw, air, then in zip(CONSTRUCTION, draws, airs, nexts)]
    # ...then the pass over the page, in whose wake the main lines are roughed in.
    rough_seg = path.stroke(tour, 0.5, PENCIL_AT + T_PENCIL - path.now - 0.5, "rough", then=first_ink)
    # 2. Ink.
    pace["ink"] = max(spent / (b - a) for _, a, b, _, spent in chosen)
    windows = pass_over(path, strokes, chosen, route[0], "ink")
    # 3. Wash.
    air = 1.0
    pace["brush"] = takes(route, "brush") / (WASH_AT + T_WASH - 0.15 - path.now - air)
    wash_seg = path.stroke(route, air, WASH_AT + T_WASH - 0.15 - path.now - air, "brush", then=glide[0])
    # 4. Glaze.
    air = 0.58
    pace["glaze"] = takes(glide, "glaze") / (GLAZE_AT + T_GLAZE - 0.3 - path.now - air)
    glaze_seg = path.stroke(glide, air, GLAZE_AT + T_GLAZE - 0.3 - path.now - air, "glaze", then=path.home[0])
    # Off the top of the finished page, round and down beside it, slower and slower: back to where the loop began.
    path.close(swing=(0.16, 0.44))

    # ---- Then, when every mark appears. ----

    # 1. Pencil: the big shapes as the cursor draws them, the roughs in the wake of its pass.
    pencil_strokes: list[tuple] = [(resample(wobble(shape, rng, 3.0), 6.0)[0], seg) for shape, seg in zip(CONSTRUCTION, shapes)]
    rough = [Stroke(s.pts.copy(), s.length, s.zone) for s in strokes if s.length >= 46]
    a, b = rough_seg.t0, rough_seg.t1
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

    # 2. Ink: what the cursor did not draw itself goes down in its wake, zone by zone...
    by_zone: dict[int, list[int]] = {}
    for i, s in enumerate(strokes):
        if s.seg is None:
            by_zone.setdefault(s.zone, []).append(i)
    for name, (a, b) in windows.items():
        in_wake(path, strokes, by_zone.pop(NAMES.index(name), []), a, b, 1700.0, rng)
    # ...and what belongs to no area in particular, whenever in the whole pass the pen is nearest it.
    in_wake(path, strokes, [i for mine in by_zone.values() for i in mine], INK_AT, INK_AT + T_INK, 1700.0, rng)
    t0 = np.array([s.t0 for s in strokes], dtype=np.float32)
    dur = np.array([s.dur for s in strokes], dtype=np.float32)
    flip = np.array([s.flip for s in strokes], dtype=bool)
    # How far through its time each stroke is at each point along it: the cursor's own pace where it drew the stroke.
    parts = np.linspace(0.0, 1.0, 65)
    paces = np.stack([((s.seg.when(parts) - s.seg.t0) / (s.seg.t1 - s.seg.t0)) if s.seg is not None else unease(parts) for s in strokes]).astype(np.float32)
    have = stroke_id >= 0
    sid = np.where(have, stroke_id, 0)
    x = np.where(flip[sid], 1.0 - along, along) * (len(parts) - 1)
    i = np.clip(x.astype(int), 0, len(parts) - 2)
    run = paces[sid, i] * (1 - (x - i)) + paces[sid, i + 1] * (x - i)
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

    # 3. Wash: flat colour wherever the brush has been.
    times = np.linspace(wash_seg.t0, wash_seg.t1, max(8, int(wash_seg.s[-1] / 5)))
    wash_when = np.full((H // 4, W // 4), 1e9, dtype=np.float32)
    stamp(wash_when, wash_seg.at(times).astype(np.float32), times, radius)
    wash_when = soak(wash_when, np.ones_like(wash_when, dtype=bool), 0.012)
    # Bristles: the leading edge of a stroke is ragged along its length.
    streak = prep._box(prep.blur(rng.normal(0, 1, size=wash_when.shape).astype(np.float32), 1.2), 9, 1)
    wash_when = wash_when + streak / (np.abs(streak).max() + 1e-6) * 0.10
    wash_when = np.asarray(Image.fromarray(wash_when.astype(np.float32), mode="F").resize((W, H), Image.BILINEAR), dtype=np.float32)

    # 4. Glaze: the rendering comes up behind the cursor, keeping pace with it up the page.
    front = np.interp(np.arange(H, dtype=np.float64), glaze_seg.pts[::-1, 1], (glaze_seg.t0 + glaze_seg.t)[::-1])
    glaze_when = np.repeat(front[:, None], W, axis=1).astype(np.float32)
    glaze_when += prep.blur(rng.normal(0, 1, size=(H // 8, W // 8)).astype(np.float32), 2.0).repeat(8, 0).repeat(8, 1)[:H, :W] * 0.25

    return {
        "page": page, "ink": ink, "under": under, "flats": flats,
        "pencil_cover": pencil_cover, "pencil_when": pencil_when, "pencil_until": pencil_until,
        "ink_when": ink_when, "wash_when": wash_when, "glaze_when": glaze_when,
        "path": path, "windows": windows, "brush_radius": radius,
        "pace": pace,  # how hard each part of the film presses the hand: 1 is its own pace, more is hurried
    }
