"""Taking a finished comic page apart so it can be drawn again.

From the printed page this works out, with nothing but numpy and Pillow:
  - the ink (the dark line work and spot blacks) and the colour underneath it;
  - flat colours (what a colourist lays down first) and the rendering on top;
  - the ink as strokes: the line work thinned to its centre lines, traced
    into polylines and joined through crossings into long flowing lines;
  - for every ink pixel, which stroke it belongs to and how far along it.

Everything is in page pixels (W x H); the strokes are traced at half size.
"""

from __future__ import annotations

import numpy as np
from PIL import Image, ImageFilter

W, H = 1024, 1536
HALF_W, HALF_H = W // 2, H // 2


def _box(a: np.ndarray, r: int, axis: int) -> np.ndarray:
    """A running mean of width 2r + 1 along one axis (edges repeated)."""
    pad = [(0, 0)] * a.ndim
    pad[axis] = (r + 1, r)
    c = np.cumsum(np.pad(a, pad, mode="edge"), axis=axis, dtype=np.float64)
    n = a.shape[axis]
    hi = np.take(c, np.arange(2 * r + 1, 2 * r + 1 + n), axis=axis)
    lo = np.take(c, np.arange(0, n), axis=axis)
    return ((hi - lo) / (2 * r + 1)).astype(np.float32)


def blur(a: np.ndarray, sigma: float) -> np.ndarray:
    """Gaussian blur of a float image (three box passes, which is as near as makes no difference)."""
    r = max(1, int(round((np.sqrt(4 * sigma * sigma + 1) - 1) / 2)))
    out = a.astype(np.float32)
    for _ in range(3):
        out = _box(_box(out, r, 0), r, 1)
    return out


def load_page(path) -> np.ndarray:
    im = Image.open(path).convert("RGB")
    if im.size != (W, H):
        im = im.resize((W, H), Image.LANCZOS)
    return np.asarray(im, dtype=np.float32) / 255.0


def luminance(rgb: np.ndarray) -> np.ndarray:
    return rgb @ np.array([0.299, 0.587, 0.114], dtype=np.float32)


def _resize(a: np.ndarray, size, how=Image.BICUBIC) -> np.ndarray:
    im = Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8))
    return np.asarray(im.resize(size, how), dtype=np.float32) / 255.0


def split_ink(page: np.ndarray):
    """The ink's soft coverage, and the page with the ink lifted off (colour filled in from around it)."""
    lum = luminance(page)
    ink = np.clip((0.37 - lum) / (0.37 - 0.17), 0.0, 1.0).astype(np.float32)
    # The fill is soft by nature, so it is worked out at half size.
    small = _resize(page, (HALF_W, HALF_H), Image.BOX)
    keep = 1.0 - np.clip((0.40 - luminance(small)) / (0.40 - 0.20), 0.0, 1.0)
    colour = small * keep[..., None]
    filled = np.zeros_like(small)
    known = np.zeros((HALF_H, HALF_W), dtype=bool)
    # Fill from close by first, then from further out for the wide blacks.
    for sigma in (1.5, 4, 10, 24, 60):
        num = blur(colour, sigma)
        den = blur(keep, sigma)
        ok = (den > 0.03) & ~known
        filled[ok] = num[ok] / den[ok][..., None]
        known |= ok
    filled[~known] = 0.5
    filled = _resize(filled, (W, H))
    under = page * (1.0 - ink[..., None]) + filled * ink[..., None]
    return ink, np.clip(under, 0, 1)


def flat_colours(under: np.ndarray, colours: int = 14) -> np.ndarray:
    """The page's colour as a colourist first lays it down: a few flat colours, no rendering."""
    im = Image.fromarray((under * 255).astype(np.uint8)).resize((HALF_W, HALF_H), Image.BOX)
    for _ in range(2):
        im = im.filter(ImageFilter.MedianFilter(7))
    flat = im.quantize(colors=colours, method=Image.Quantize.MEDIANCUT, kmeans=4, dither=Image.Dither.NONE).convert("RGB")
    # Tidy the speckle the palette leaves at boundaries, then back to full size.
    flat = flat.filter(ImageFilter.ModeFilter(7)).resize((W, H), Image.BICUBIC).filter(ImageFilter.GaussianBlur(0.8))
    return np.asarray(flat, dtype=np.float32) / 255.0


# ---- thinning --------------------------------------------------------------

def _neighbours(img: np.ndarray):
    """The eight neighbours of every pixel, clockwise from north (P2..P9 in Zhang and Suen's naming)."""
    p = np.pad(img, 1)
    return [
        p[:-2, 1:-1], p[:-2, 2:], p[1:-1, 2:], p[2:, 2:],
        p[2:, 1:-1], p[2:, :-2], p[1:-1, :-2], p[:-2, :-2],
    ]


def thin(mask: np.ndarray) -> np.ndarray:
    """Zhang-Suen thinning: line work down to one-pixel centre lines."""
    img = mask.astype(np.uint8).copy()
    while True:
        changed = False
        for step in (0, 1):
            n = _neighbours(img)
            count = sum(n)
            turns = sum(((n[i] == 0) & (n[(i + 1) % 8] == 1)).astype(np.uint8) for i in range(8))
            p2, p4, p6, p8 = n[0], n[2], n[4], n[6]
            if step == 0:
                cond = (p2 * p4 * p6 == 0) & (p4 * p6 * p8 == 0)
            else:
                cond = (p2 * p4 * p8 == 0) & (p2 * p6 * p8 == 0)
            gone = (img == 1) & (count >= 2) & (count <= 6) & (turns == 1) & cond
            if gone.any():
                img[gone] = 0
                changed = True
        if not changed:
            return img.astype(bool)


def depth_of(mask: np.ndarray, most: int = 48) -> np.ndarray:
    """How deep inside the ink each pixel is (0 outside, 1 at the edge...)."""
    depth = np.zeros(mask.shape, dtype=np.float32)
    cur = mask.copy()
    for _ in range(most):
        if not cur.any():
            break
        depth += cur
        p = np.pad(cur, 1)
        cur = cur & p[:-2, 1:-1] & p[2:, 1:-1] & p[1:-1, :-2] & p[1:-1, 2:]
    return depth


# ---- tracing ---------------------------------------------------------------

STEPS = [(-1, 0), (-1, 1), (0, 1), (1, 1), (1, 0), (1, -1), (0, -1), (-1, -1)]


def trace(skeleton: np.ndarray) -> list[np.ndarray]:
    """Centre lines as polylines (arrays of [x, y] at half size), broken at crossings and ends."""
    sk = skeleton
    h, w = sk.shape
    ys, xs = np.nonzero(sk)
    pix = set(zip(ys.tolist(), xs.tolist()))

    def around(p):
        # A diagonal step only counts when there is no square step that gets there too,
        # so a stair-step in a line is not mistaken for a crossing.
        y, x = p
        out = []
        for dy, dx in STEPS:
            q = (y + dy, x + dx)
            if q not in pix:
                continue
            if dy and dx and ((y + dy, x) in pix or (y, x + dx) in pix):
                continue
            out.append(q)
        return out

    degree = {p: len(around(p)) for p in pix}
    nodes = {p for p, d in degree.items() if d != 2}
    seen: set = set()
    lines: list[list[tuple[int, int]]] = []

    def walk(start, nxt):
        line = [start, nxt]
        seen.add((start, nxt))
        seen.add((nxt, start))
        prev, cur = start, nxt
        while cur not in nodes:
            options = [q for q in around(cur) if q != prev]
            if not options:
                break
            # Keep going the straightest way.
            q = min(options, key=lambda o: abs(o[0] - 2 * cur[0] + prev[0]) + abs(o[1] - 2 * cur[1] + prev[1]))
            if (cur, q) in seen:
                break
            seen.add((cur, q))
            seen.add((q, cur))
            line.append(q)
            prev, cur = cur, q
        return line

    for node in nodes:
        for q in around(node):
            if (node, q) not in seen:
                lines.append(walk(node, q))
    # Closed loops with no crossing or end on them.
    covered = {p for line in lines for p in line}
    for p in pix:
        if p in covered or p in nodes:
            continue
        opts = around(p)
        if not opts:
            lines.append([p])
            covered.add(p)
            continue
        line = walk(p, opts[0])
        covered.update(line)
        lines.append(line)
    for node in nodes:
        if degree[node] == 0:
            lines.append([node])
    return [np.array([[x, y] for y, x in line], dtype=np.float32) for line in lines]


def join(lines: list[np.ndarray], reach: float = 2.6, straight: float = 0.55) -> list[np.ndarray]:
    """Join strokes that run on through a crossing into one long line, the way a pen would have drawn them."""
    ends = []  # (line, which end, point, direction pointing out of the line)
    for i, line in enumerate(lines):
        if len(line) < 4:
            continue
        k = min(len(line) - 1, 6)
        for which, tip, inside in ((0, line[0], line[k]), (1, line[-1], line[-1 - k])):
            d = tip - inside
            n = float(np.hypot(*d))
            if n > 0:
                ends.append((i, which, tip, d / n))
    grid: dict = {}
    for e, (_, _, tip, _) in enumerate(ends):
        grid.setdefault((int(tip[0] // 4), int(tip[1] // 4)), []).append(e)
    pairs = []
    for e, (i, _, tip, d) in enumerate(ends):
        cx, cy = int(tip[0] // 4), int(tip[1] // 4)
        for gx in (cx - 1, cx, cx + 1):
            for gy in (cy - 1, cy, cy + 1):
                for f in grid.get((gx, gy), ()):
                    if f <= e or ends[f][0] == i:
                        continue
                    if float(np.hypot(*(ends[f][2] - tip))) > reach:
                        continue
                    score = float(-(d @ ends[f][3]))
                    if score > straight:
                        pairs.append((score, e, f))
    pairs.sort(reverse=True)
    link: dict = {}
    for _, e, f in pairs:
        if e in link or f in link:
            continue
        link[e] = f
        link[f] = e
    end_of = {(i, which): e for e, (i, which, _, _) in enumerate(ends)}
    used = [False] * len(lines)
    out: list[np.ndarray] = []

    def linked(i: int, which: int) -> bool:
        e = end_of.get((i, which))
        return e is not None and e in link

    def follow(i: int, start_end: int) -> None:
        """Collect the chain that starts at this end of line i."""
        chain = []
        cur = i
        while not used[cur]:
            used[cur] = True
            chain.append(lines[cur] if start_end == 0 else lines[cur][::-1])
            e = end_of.get((cur, 1 - start_end))
            if e is None or e not in link:
                break
            cur, start_end = ends[link[e]][0], ends[link[e]][1]
        if chain:
            out.append(np.concatenate(chain))

    # Chains begin at a line with a free end; what is left after that are closed rings.
    for i, line in enumerate(lines):
        if used[i] or len(line) < 4:
            continue
        if linked(i, 0) and linked(i, 1):
            continue
        follow(i, 0 if not linked(i, 0) else 1)
    for i, line in enumerate(lines):
        if not used[i] and len(line) >= 4:
            follow(i, 0)
    for i, line in enumerate(lines):
        if not used[i]:
            out.append(line)
    return out


def smooth(line: np.ndarray, window: int = 7) -> np.ndarray:
    """A traced line with its pixel stair-steps eased out."""
    if len(line) < window + 2:
        return line
    k = np.ones(window) / window
    pad = window // 2
    ext = np.concatenate([np.repeat(line[:1], pad, axis=0), line, np.repeat(line[-1:], pad, axis=0)])
    out = np.stack([np.convolve(ext[:, 0], k, mode="valid"), np.convolve(ext[:, 1], k, mode="valid")], axis=1)
    out[0], out[-1] = line[0], line[-1]
    return out.astype(np.float32)


def length_of(line: np.ndarray) -> float:
    if len(line) < 2:
        return 0.0
    return float(np.hypot(*np.diff(line, axis=0).T).sum())


def assign(shape, lines: list[np.ndarray], mask: np.ndarray):
    """For every ink pixel: the stroke it belongs to and how far along it (0..1), spread out from the centre lines."""
    h, w = shape
    stroke = np.full((h, w), -1, dtype=np.int32)
    along = np.zeros((h, w), dtype=np.float32)
    for i, line in enumerate(lines):
        if len(line) == 1:
            x, y = int(line[0][0]), int(line[0][1])
            stroke[y, x] = i
            continue
        seg = np.hypot(*np.diff(line, axis=0).T)
        s = np.concatenate([[0.0], np.cumsum(seg)])
        total = s[-1] if s[-1] > 0 else 1.0
        xs = np.clip(np.round(line[:, 0]).astype(int), 0, w - 1)
        ys = np.clip(np.round(line[:, 1]).astype(int), 0, h - 1)
        stroke[ys, xs] = i
        along[ys, xs] = s / total
    todo = mask & (stroke < 0)
    for _ in range(64):
        if not todo.any():
            break
        ps = np.pad(stroke, 1, constant_values=-1)
        pa = np.pad(along, 1)
        grew = False
        for dy, dx in STEPS:
            ns = ps[1 + dy : 1 + dy + h, 1 + dx : 1 + dx + w]
            na = pa[1 + dy : 1 + dy + h, 1 + dx : 1 + dx + w]
            take = todo & (ns >= 0)
            if take.any():
                stroke[take] = ns[take]
                along[take] = na[take]
                todo &= ~take
                grew = True
        if not grew:
            break
    return stroke, along
