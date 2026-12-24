export const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));

export const saturate = (value: number): number => clamp(value, 0, 1);

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

export const smoothstep = (a: number, b: number, value: number): number => {
  const t = saturate((value - a) / (b - a));

  return t * t * (3 - 2 * t);
};

export const damp = (current: number, target: number, rate: number, dt: number): number => {
  return target + (current - target) * Math.exp(-rate * dt);
};

export const wrapAngle = (angle: number): number => {
  return angle - Math.PI * 2 * Math.round(angle / (Math.PI * 2));
};

export const hash2 = (x: number, y: number, seed = 0): number => {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b1);

  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);

  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

export const noise2 = (x: number, y: number, seed = 0): number => {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);

  const a = lerp(hash2(ix, iy, seed), hash2(ix + 1, iy, seed), ux);
  const b = lerp(hash2(ix, iy + 1, seed), hash2(ix + 1, iy + 1, seed), ux);

  return lerp(a, b, uy);
};

export const fbm2 = (x: number, y: number, octaves: number, seed = 0): number => {
  let sum = 0;
  let amplitude = 0.5;
  let total = 0;

  for (let i = 0; i < octaves; i++) {
    sum += noise2(x, y, seed + i * 17) * amplitude;
    total += amplitude;
    amplitude *= 0.5;
    x = x * 2.03 + 11.7;
    y = y * 2.03 - 7.3;
  }

  return sum / total;
};

export class Random {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
  }

  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  range(low: number, high: number): number {
    return low + (high - low) * this.next();
  }
}
