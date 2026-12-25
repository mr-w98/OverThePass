const COUNT = 84;
const STEP = 0.1;
const SHORTEST = 15;
const LONGEST = 50;
const WIDE = 0.36;
const ALIKE = 0.68;

export class Weave {
  steady = false;

  private readonly line = new Float64Array(COUNT);
  private readonly centred = new Float64Array(COUNT);
  private head = 0;
  private filled = 0;
  private clock = 0;
  private period = 0;

  reset(): void {
    this.filled = 0;
    this.clock = 0;
    this.steady = false;
  }

  note(d: number, dt: number): void {
    this.clock += dt;
    if (this.clock < STEP) return;

    this.clock -= STEP;
    this.head = (this.head + 1) % COUNT;
    this.line[this.head] = d;
    this.filled = Math.min(COUNT, this.filled + 1);
    this.steady = this.filled > LONGEST && this.search();
  }

  private ago(steps: number): number {
    return this.line[(this.head - steps + COUNT * 2) % COUNT];
  }

  private search(): boolean {
    const { centred, filled } = this;
    let mean = 0;
    let power = 0;

    for (let i = 0; i < filled; i++) {
      mean += this.ago(i) / filled;
    }

    for (let i = 0; i < filled; i++) {
      centred[i] = this.ago(i) - mean;
      power += centred[i] ** 2;
    }

    if (power / filled < WIDE * WIDE) return false;

    let best = ALIKE;
    this.period = 0;

    for (let lag = SHORTEST; lag <= LONGEST && lag < filled * 0.62; lag++) {
      const alike = this.compare(lag);
      if (alike <= best) continue;

      best = alike;
      this.period = lag;
    }

    return this.period > 0;
  }

  private compare(lag: number): number {
    const { centred, filled } = this;
    let product = 0;
    let here = 1e-6;
    let there = 1e-6;

    for (let i = 0; i + lag < filled; i++) {
      product += centred[i] * centred[i + lag];
      here += centred[i] ** 2;
      there += centred[i + lag] ** 2;
    }

    return product / Math.sqrt(here * there);
  }

  ahead(seconds: number): number {
    const { period } = this;
    const back = period - ((seconds / STEP) % period);
    const near = Math.floor(back);
    const share = back - near;

    return this.ago(near) * (1 - share) + this.ago(near + 1) * share;
  }
}
