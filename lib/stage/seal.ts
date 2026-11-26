// Tearing a bagged comic out of its sleeve, down the middle from the tape.
// The tear follows a pull (it only ever grows); let go far enough along and it
// rips the rest of the way, the two torn halves swing open and fall away.

const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const span = (p: number, from: number, to: number) => ease((p - from) / (to - from));

/** How far down the bag is torn after pulling `dy` pixels down a comic `height` pixels tall, from a tear at `from`. */
export function tearFromDrag(from: number, dy: number, height: number): number {
  return Math.min(1, Math.max(from, from + dy / Math.max(height * 0.8, 1)));
}

/** Let go of a tear this far along and it rips through on its own. */
export const RIP_THROUGH = 0.45;

export function ripsThrough(tear: number): boolean {
  return tear >= RIP_THROUGH;
}

/**
 * The rest of the bag for a tear depth (0 top, 1 torn through) and how far the
 * torn halves have swung open (0 shut, 1 gone): the tape parts as soon as the
 * tear starts, the flap pops up, and the halves fade as they fall away.
 */
export function tearPose(tear: number, open: number): { tapeSplit: number; flap: number; fade: number } {
  return {
    tapeSplit: span(tear, 0, 0.1),
    flap: span(tear, 0.02, 0.3),
    fade: span(open, 0.55, 1),
  };
}
