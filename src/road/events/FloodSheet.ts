import { hash2, lerp, noise2, smoothstep } from '../../core/math';
import type { Flood } from './types';

const SHORE = 3.4;
const SHALLOW = 0.028;
const DEEP = 0.165;
const REACH = 7.5;

export class FloodSheet implements Flood {
  private readonly phase: number;

  constructor(
    seed: number,
    readonly from: number,
    readonly to: number,
    readonly flow: number,
    readonly deepSide: number,
  ) {
    this.phase = hash2(seed, 3, 821) * 90;
  }

  depthAt(s: number, d: number): number {
    if (s <= this.from || s >= this.to) return 0;

    const { phase } = this;
    const near = noise2(d * 0.42 + phase, 1.7, 823) * 2.6 + noise2(d * 1.3 + phase, 4.1, 825) * 0.6;
    const far = noise2(d * 0.38 + phase, 8.3, 827) * 2.8 + noise2(d * 1.2 + phase, 6.9, 829) * 0.6;
    const along = smoothstep(this.from + near, this.from + near + SHORE, s) * (1 - smoothstep(this.to - far - SHORE, this.to - far, s));
    if (along <= 0) return 0;

    const toDeep = d * this.deepSide;
    const channel = smoothstep(-0.7, 1.1, toDeep) * (1 - 0.35 * smoothstep(2.8, 4.8, toDeep));
    const ripple = 0.9 + 0.2 * noise2(s * 0.6 + phase, d * 0.6, 831);
    const across = 1 - smoothstep(REACH - 1.6, REACH, Math.abs(d));

    return lerp(SHALLOW, DEEP, channel) * along * across * ripple;
  }
}
