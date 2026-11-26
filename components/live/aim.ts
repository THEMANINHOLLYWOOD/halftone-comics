// What the cursor is over, as far as a hero cares: a control to press, a
// switch, a link, a control that is switched off, a field to type in, the
// comic, or nothing in particular. Each gets its own reaction.

export type AimKind = "none" | "press" | "toggle" | "link" | "blocked" | "field" | "comic";

export interface Aim {
  kind: AimKind;
  /** The control or field (null for the comic and for nothing). */
  el: Element | null;
  /** What the HUD reads out over it. */
  label: string;
}

/** Things a hero can press. */
export const PRESSABLE = 'button, a[href], [role="button"], label, summary, select';
/** Where you type: the hero docks beside it and the text caret takes over. */
export const TYPING = 'input:not([type="file"]):not([type="range"]), textarea, [contenteditable="true"]';

export const NO_AIM: Aim = { kind: "none", el: null, label: "" };

interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

function labelOf(el: Element): string {
  const raw = el.getAttribute("aria-label") || el.getAttribute("title") || el.textContent || "";
  const text = raw.replace(/\s+/g, " ").trim();
  return text.length > 24 ? `${text.slice(0, 23)}…` : text;
}

export function aimAt(target: Element | null, x: number, y: number, sheet: Rect | null): Aim {
  if (!target?.closest) return NO_AIM;
  const field = target.closest(TYPING);
  if (field) return { kind: "field", el: field, label: "" };
  const control = target.closest(PRESSABLE);
  if (control) {
    const label = labelOf(control);
    if (control.matches(':disabled, [aria-disabled="true"]')) return { kind: "blocked", el: control, label };
    if (control.matches("a[href]")) return { kind: "link", el: control, label };
    const pressed = control.getAttribute("aria-pressed");
    if (pressed !== null) return { kind: "toggle", el: control, label: `${label}${pressed === "true" ? " · on" : ""}` };
    return { kind: "press", el: control, label };
  }
  if (target.tagName === "CANVAS" && sheet && x >= sheet.left && x <= sheet.left + sheet.width && y >= sheet.top && y <= sheet.top + sheet.height) {
    return { kind: "comic", el: null, label: "" };
  }
  return NO_AIM;
}

/** Is this the same thing to aim at as before (so the HUD need not lock on again)? */
export function sameAim(a: Aim, b: Aim): boolean {
  return a.kind === b.kind && a.el === b.el && a.label === b.label;
}
