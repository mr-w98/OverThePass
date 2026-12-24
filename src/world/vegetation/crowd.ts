import type { Placed } from './vegetationJobs';

const HOLD = 1.13;

export const fadeSeconds = (speed: number): number => Math.min(0.7, Math.max(0.32, 9 / Math.max(1, Math.abs(speed))));

export class Crowd {
  readonly level: Uint8Array;
  readonly before: Uint8Array;
  readonly mix: Float32Array;

  constructor(
    readonly placed: Placed,
    readonly hidden: number,
  ) {
    const count = placed.kinds.length;
    this.level = new Uint8Array(count).fill(hidden);
    this.before = new Uint8Array(count).fill(hidden);
    this.mix = new Float32Array(count).fill(1);
  }

  pick(i: number, pixels: number, limits: readonly number[]): number {
    let level = this.level[i];

    while (level > 0 && pixels > limits[level - 1]) {
      level--;
    }

    while (level < this.hidden && pixels < limits[level] / HOLD) {
      level++;
    }

    return level;
  }

  settle(i: number, level: number): boolean {
    const changed = this.level[i] !== level || this.mix[i] < 1;
    this.level[i] = level;
    this.before[i] = level;
    this.mix[i] = 1;

    return changed;
  }

  advance(i: number, wanted: number, step: number): boolean {
    if (this.mix[i] < 1) {
      this.mix[i] = Math.min(1, this.mix[i] + step);

      return true;
    }

    if (wanted === this.level[i]) return false;

    this.before[i] = this.level[i];
    this.level[i] = wanted;
    this.mix[i] = Math.min(0.999, Math.max(0.004, step));

    return true;
  }

  shown(i: number, level: number): number {
    if (this.mix[i] >= 1) return this.level[i] === level ? 1 : 0;
    if (this.level[i] === level) return this.mix[i];

    return this.before[i] === level ? -this.mix[i] : 0;
  }
}
