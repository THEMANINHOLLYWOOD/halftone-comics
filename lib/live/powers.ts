// The arithmetic behind heroes' powers: what an aimed shot goes for, how long
// it takes to land, when a move ends hard enough to land with a thud, and
// where a vine swings from.

/** How far a hero can reach with a shot, in pixels. */
export const RANGE = 280;

interface Point {
  x: number;
  y: number;
}

export interface Target {
  kind: "peer" | "control";
  /** Which peer or control, in the lists given. */
  index: number;
  /** Where the shot lands. */
  x: number;
  y: number;
}

/** What a shot from `from` goes for: another hero in range first, else the nearest control in range. */
export function pickTarget(from: Point, peers: (Point & { id: string })[], controls: { x: number; y: number; w: number; h: number }[]): Target | null {
  let best: Target | null = null;
  let bestD = RANGE;
  peers.forEach((p, index) => {
    const d = Math.hypot(p.x - from.x, p.y - from.y);
    if (d < bestD) {
      bestD = d;
      best = { kind: "peer", index, x: p.x, y: p.y };
    }
  });
  if (best) return best;
  controls.forEach((c, index) => {
    const x = c.x + c.w / 2;
    const y = c.y + c.h / 2;
    const d = Math.hypot(x - from.x, y - from.y);
    if (d < bestD) {
      bestD = d;
      best = { kind: "control", index, x, y };
    }
  });
  return best;
}

/** Speeds in pixels per millisecond: was it going fast, and has it all but stopped? */
export function hardStop(peak: number, speed: number): boolean {
  return peak > 1 && speed < 0.15;
}

/** How long a shot takes to cross `distance` pixels. */
export function shotMs(distance: number): number {
  return Math.round(Math.max(120, Math.min(340, distance / 1.3)));
}

/** Where a swinging vine latches next: a control up ahead if one is near, else a point above and ahead. */
export function latchPoint(tip: Point, dir: Point, anchors: Point[], width: number, height: number): Point {
  let best: Point | null = null;
  let bestD = 260;
  for (const a of anchors) {
    const dx = a.x - tip.x;
    const dy = a.y - tip.y;
    // Up, and not behind.
    if (dy > -30 || dx * dir.x + dy * dir.y < -20) continue;
    const d = Math.hypot(dx, dy);
    if (d < bestD) {
      bestD = d;
      best = a;
    }
  }
  if (best) return best;
  return {
    x: Math.max(8, Math.min(width - 8, tip.x + dir.x * 120)),
    y: Math.max(8, Math.min(height - 8, tip.y - 130 + Math.min(0, dir.y) * 40)),
  };
}
