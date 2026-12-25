export type Key = readonly [at: number, value: number];

export class Cycle {
  private readonly at: Float64Array;
  private readonly value: Float64Array;
  private readonly slope: Float64Array;

  constructor(keys: readonly Key[], scale = 1) {
    const n = keys.length;
    this.at = new Float64Array(n + 1);
    this.value = new Float64Array(n + 1);
    this.slope = new Float64Array(n + 1);

    keys.forEach(([at, value], i) => {
      this.at[i] = at;
      this.value[i] = value * scale;
    });

    this.at[n] = keys[0][0] + 1;
    this.value[n] = this.value[0];

    for (let i = 0; i < n; i++) {
      const back = i === 0 ? n - 1 : i - 1;
      const before = this.at[i] - this.at[back] + (i === 0 ? 1 : 0);
      const after = this.at[i + 1] - this.at[i];
      const rise = (this.value[i] - this.value[back]) / before;
      const fall = (this.value[i + 1] - this.value[i]) / after;
      this.slope[i] = (rise * after + fall * before) / (before + after);
    }

    this.slope[n] = this.slope[0];
  }

  sample(phase: number): number {
    const { at, value, slope } = this;
    let p = phase - Math.floor(phase);
    if (p < at[0]) p += 1;

    let i = 0;

    while (i < at.length - 2 && p >= at[i + 1]) {
      i++;
    }

    const span = at[i + 1] - at[i];
    const t = (p - at[i]) / span;
    const u = 1 - t;

    return value[i] * u * u * (1 + 2 * t) + value[i + 1] * t * t * (3 - 2 * t) + (slope[i] * u - slope[i + 1] * t) * t * u * span;
  }
}

export class Track {
  private readonly at: Float64Array;
  private readonly value: Float64Array;
  private readonly slope: Float64Array;

  constructor(keys: readonly Key[], scale = 1, open = false) {
    const n = keys.length;
    this.at = Float64Array.from(keys, ([at]) => at);
    this.value = Float64Array.from(keys, ([, value]) => value * scale);
    this.slope = new Float64Array(n);

    for (let i = 1; i < n - 1; i++) {
      const before = this.at[i] - this.at[i - 1];
      const after = this.at[i + 1] - this.at[i];
      const rise = (this.value[i] - this.value[i - 1]) / before;
      const fall = (this.value[i + 1] - this.value[i]) / after;
      this.slope[i] = (rise * after + fall * before) / (before + after);
    }

    if (!open) return;

    const secant = (i: number): number => (this.value[i + 1] - this.value[i]) / (this.at[i + 1] - this.at[i]);
    this.slope[0] = secant(0) * 1.5 - this.slope[1] * 0.5;
    this.slope[n - 1] = secant(n - 2) * 1.5 - this.slope[n - 2] * 0.5;
  }

  sample(at: number): number {
    const { value, slope } = this;
    const last = this.at.length - 1;
    if (at <= this.at[0]) return value[0];
    if (at >= this.at[last]) return value[last];

    let i = 0;

    while (at >= this.at[i + 1]) {
      i++;
    }

    const span = this.at[i + 1] - this.at[i];
    const t = (at - this.at[i]) / span;
    const u = 1 - t;

    return value[i] * u * u * (1 + 2 * t) + value[i + 1] * t * t * (3 - 2 * t) + (slope[i] * u - slope[i + 1] * t) * t * u * span;
  }
}
