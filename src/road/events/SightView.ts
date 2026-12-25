import { clamp } from '../../core/math';

const OPEN_ROAD = 5;
const LOWEST = 0.3;

export class SightView {
  readonly from: number;
  readonly to: number;

  private readonly low: Float32Array;
  private readonly high: Float32Array;
  private readonly gap: Float32Array;

  constructor(from: number, to: number) {
    this.from = Math.floor(from);
    this.to = Math.ceil(to);
    const count = this.to - this.from + 1;
    this.low = new Float32Array(count).fill(Infinity);
    this.high = new Float32Array(count).fill(-Infinity);
    this.gap = new Float32Array(count).fill(Infinity);
  }

  add(s: number, d: number, clearance: number): void {
    const at = Math.floor(s) - this.from;

    for (let i = Math.max(0, at - 1); i <= Math.min(this.low.length - 1, at + 2); i++) {
      this.low[i] = Math.min(this.low[i], d);
      this.high[i] = Math.max(this.high[i], d);
      this.gap[i] = Math.min(this.gap[i], clearance);
    }
  }

  gapAt(s: number, d: number, reach: number): number {
    if (s <= this.from || s >= this.to || Math.abs(d) + reach < OPEN_ROAD) return Infinity;

    const i = clamp(Math.floor(s) - this.from, 0, this.low.length - 1);
    if (d + reach < this.low[i] || d - reach > this.high[i]) return Infinity;

    return Math.max(LOWEST, this.gap[i]);
  }
}
