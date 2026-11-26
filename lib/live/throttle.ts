// Sending no more often than an interval allows, without ever losing the last
// value: one that arrives too soon waits, replaced by any newer one, and goes
// out as soon as the interval is up. So where a hero stops is always sent.

export class Trailing<T> {
  private last = -Infinity;
  private pending: { value: T } | null = null;
  private waiting = false;

  constructor(
    private send: (value: T) => void,
    private clock: () => number = () => performance.now(),
    private later: (fn: () => void, ms: number) => unknown = (fn, ms) => setTimeout(fn, ms),
  ) {}

  push(value: T, interval: number) {
    const now = this.clock();
    if (!this.waiting && now - this.last >= interval) {
      this.last = now;
      this.send(value);
      return;
    }
    this.pending = { value };
    if (this.waiting) return;
    this.waiting = true;
    this.later(() => {
      this.waiting = false;
      const held = this.pending;
      this.pending = null;
      if (!held) return;
      this.last = this.clock();
      this.send(held.value);
    }, Math.max(0, interval - (now - this.last)));
  }

  /** Forget anything waiting (leaving the room). */
  cancel() {
    this.pending = null;
  }
}
