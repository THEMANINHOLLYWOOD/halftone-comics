// How a hero's cursor carries its speed: it banks into a sideways move, its
// propulsion stretches with speed, and its trail points back the way it came.
// Velocities are in pixels per millisecond.

/** Lean, in degrees: clockwise when heading right (the tail swings behind), at most 16°. */
export function bank(vx: number): number {
  return Math.max(-16, Math.min(16, vx * 9));
}

/** How hard the propulsion is working, 0 at rest to 1 flat out. */
export function boost(speed: number): number {
  return Math.min(1, speed / 2.4);
}

/** The direction behind the cursor, as long as its boost (at most 1). */
export function trail(vx: number, vy: number): { x: number; y: number } {
  const speed = Math.hypot(vx, vy);
  if (speed < 1e-6) return { x: 0, y: 0 };
  const k = boost(speed) / speed;
  return { x: -vx * k, y: -vy * k };
}

/** Ease `from` toward `to` over a frame of `ms`, the same feel at any frame rate. */
export function glide(from: number, to: number, ms: number): number {
  return to + (from - to) * Math.exp(-ms / 70);
}

/** A knock a cursor took: thrown `kick` pixels at `at`, back in place by `until`. */
export interface Knock {
  kick: { x: number; y: number };
  at: number;
  until: number;
}

const OUT_MS = 140;

/** How far off its spot a knocked cursor is at `now`: out fast, then easing back. */
export function kickAt(knock: Knock | undefined, now: number): { x: number; y: number } {
  if (!knock || now >= knock.until || now < knock.at) return { x: 0, y: 0 };
  const e = now - knock.at;
  const back = Math.max(1, knock.until - knock.at - OUT_MS);
  const k = e < OUT_MS ? e / OUT_MS : Math.pow(Math.max(0, 1 - (e - OUT_MS) / back), 2);
  return { x: knock.kick.x * k, y: knock.kick.y * k };
}
