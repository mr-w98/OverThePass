export const RATE = (globalThis as { sampleRate?: number }).sampleRate ?? 48000;

export const TAU = Math.PI * 2;

export const MAX_FRAMES = 1024;

export const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));

export const smooth = (a: number, b: number, value: number): number => {
  const t = clamp((value - a) / (b - a), 0, 1);

  return t * t * (3 - 2 * t);
};

export const easing = (seconds: number, time: number): number => 1 - Math.exp(-seconds / time);

export const soft = (x: number): number => {
  if (x > 3) return 1;
  if (x < -3) return -1;

  const square = x * x;

  return (x * (27 + square)) / (27 + 9 * square);
};

export const wave = (turns: number): number => {
  const x = turns - Math.floor(turns);
  const y = x < 0.5 ? 16 * x * (0.5 - x) : -16 * (x - 0.5) * (1 - x);

  return y * (0.775 + 0.225 * Math.abs(y));
};

export class Random {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0 || 1;
  }

  next(): number {
    let x = this.state;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.state = x >>> 0;

    return this.state / 4294967296;
  }

  bipolar(): number {
    return this.next() * 2 - 1;
  }

  range(low: number, high: number): number {
    return low + (high - low) * this.next();
  }

  gauss(): number {
    return (this.next() + this.next() + this.next() + this.next() - 2) * 0.8660254 * 2;
  }

  heavy(): number {
    return 0.24 * Math.pow(1 - this.next() * 0.992, -0.36);
  }

  wait(mean: number): number {
    return -Math.log(1 - this.next() * 0.9999) * mean;
  }

  sign(): number {
    return this.next() < 0.5 ? -1 : 1;
  }
}

const TABLE = 1 << 17;

export class NoiseTable {
  private readonly table = new Float32Array(TABLE);

  constructor(private readonly random: Random) {
    for (let i = 0; i < TABLE; i++) {
      this.table[i] = random.bipolar();
    }
  }

  fill(out: Float32Array, frames: number): void {
    const table = this.table;
    let at = Math.floor(this.random.next() * TABLE);

    for (let i = 0; i < frames; i++) {
      out[i] = table[at & (TABLE - 1)];
      at++;
    }
  }
}

export class Svf {
  low = 0;
  band = 0;
  high = 0;
  private ic1 = 0;
  private ic2 = 0;
  private k = 1;
  private a1 = 0;
  private a2 = 0;
  private a3 = 0;

  constructor(frequency: number, q: number) {
    this.set(frequency, q);
  }

  set(frequency: number, q: number): void {
    const g = Math.tan((Math.PI * clamp(frequency, 10, RATE * 0.45)) / RATE);
    this.k = 1 / q;
    this.a1 = 1 / (1 + g * (g + this.k));
    this.a2 = g * this.a1;
    this.a3 = g * this.a2;
  }

  tick(x: number): void {
    const v3 = x - this.ic2;
    const v1 = this.a1 * this.ic1 + this.a2 * v3;
    const v2 = this.ic2 + this.a2 * this.ic1 + this.a3 * v3;
    this.ic1 = 2 * v1 - this.ic1;
    this.ic2 = 2 * v2 - this.ic2;
    this.low = v2;
    this.band = v1 * this.k;
    this.high = x - this.k * v1 - v2;
  }

  clear(): void {
    this.ic1 = 0;
    this.ic2 = 0;
    this.low = 0;
    this.band = 0;
    this.high = 0;
  }
}

export class Pink {
  private b0 = 0;
  private b1 = 0;
  private b2 = 0;

  next(white: number): number {
    this.b0 = 0.99765 * this.b0 + white * 0.099046;
    this.b1 = 0.963 * this.b1 + white * 0.2965164;
    this.b2 = 0.57 * this.b2 + white * 1.0526913;

    return (this.b0 + this.b1 + this.b2 + white * 0.1848) * 0.32;
  }
}

export class Drift {
  value = 0;
  private first = 0;

  constructor(private readonly random: Random, private readonly period: number) {}

  step(seconds: number, scale = 1): number {
    const rate = Math.min(0.9, (seconds * scale) / this.period);
    const gain = 1.6 / Math.sqrt(Math.max(rate, 1e-6));
    this.first += (this.random.bipolar() * gain * 0.72 - this.first) * rate;
    this.value += (this.first - this.value) * Math.min(0.9, rate * 2);

    return clamp(this.value, -1.6, 1.6);
  }
}

export class Trail {
  private from = 0;
  private to = 0;
  private travelled = 0;

  constructor(private readonly random: Random, private readonly length: number, private readonly memory = 0.25) {}

  step(distance: number): number {
    this.travelled += distance / this.length;

    if (this.travelled >= 1) {
      this.travelled = Math.min(this.travelled - 1, 1);
      this.from = this.to;
      this.to = this.random.gauss() * 0.7 + this.from * this.memory;
    }

    const part = this.travelled * this.travelled * (3 - 2 * this.travelled);

    return this.from + (this.to - this.from) * part;
  }
}

export class Arrival {
  private sum = 0;
  private threshold = 0.5;

  constructor(private readonly random: Random) {}

  add(expected: number): void {
    this.sum += expected;
  }

  take(): boolean {
    if (this.sum < this.threshold) return false;

    this.sum -= this.threshold;
    this.threshold = this.random.wait(1);

    return true;
  }
}

export class Line {
  private readonly buffer: Float32Array;
  private index = 0;

  constructor(seconds: number) {
    this.buffer = new Float32Array(Math.max(2, Math.round(seconds * RATE)));
  }

  read(): number {
    return this.buffer[this.index];
  }

  write(value: number): void {
    this.buffer[this.index] = value;
    this.index = this.index + 1 === this.buffer.length ? 0 : this.index + 1;
  }
}

export class Tap {
  private readonly buffer: Float32Array;
  private readonly mask: number;
  private index = 0;

  constructor(size: number) {
    this.buffer = new Float32Array(size);
    this.mask = size - 1;
  }

  write(value: number): void {
    this.index = (this.index + 1) & this.mask;
    this.buffer[this.index] = value;
  }

  read(delay: number): number {
    const whole = Math.floor(delay);
    const part = delay - whole;
    const a = this.buffer[(this.index - whole) & this.mask];
    const b = this.buffer[(this.index - whole - 1) & this.mask];

    return a + (b - a) * part;
  }
}

export class LayerBuffer {
  readonly left = new Float32Array(MAX_FRAMES);
  readonly right = new Float32Array(MAX_FRAMES);
  active = false;

  clear(frames: number): void {
    if (!this.active) return;

    this.left.fill(0, 0, frames);
    this.right.fill(0, 0, frames);
    this.active = false;
  }
}

const VOICES = 192;
const SILENT = 0.00009;

export class Voices {
  private count = 0;
  private readonly layer = new Uint8Array(VOICES);
  private readonly delay = new Int32Array(VOICES);
  private readonly y1 = new Float64Array(VOICES);
  private readonly y2 = new Float64Array(VOICES);
  private readonly angle = new Float64Array(VOICES);
  private readonly radius = new Float64Array(VOICES);
  private readonly level = new Float64Array(VOICES);
  private readonly noise = new Float32Array(VOICES);
  private readonly bend = new Float32Array(VOICES);
  private readonly left = new Float32Array(VOICES);
  private readonly right = new Float32Array(VOICES);

  constructor(private readonly layers: LayerBuffer[]) {}

  spawn(layer: number, delay: number, frequency: number, decay: number, amplitude: number, pan: number, noise = 0, sweep = 0): void {
    if (this.count >= VOICES || !(amplitude > 0.0003)) return;

    const i = this.count++;
    const angle = (TAU * Math.min(frequency, RATE * 0.42)) / RATE;
    const radius = Math.exp(-1 / (decay * RATE));
    this.layer[i] = layer;
    this.delay[i] = Math.max(0, Math.floor(delay));
    this.y1[i] = 0;
    this.y2[i] = (-amplitude * Math.sin(angle)) / radius;
    this.angle[i] = angle;
    this.radius[i] = radius;
    this.level[i] = amplitude;
    this.noise[i] = noise;
    this.bend[i] = sweep;
    this.left[i] = Math.cos((clamp(pan, -1, 1) + 1) * Math.PI * 0.25) * 1.2;
    this.right[i] = Math.sin((clamp(pan, -1, 1) + 1) * Math.PI * 0.25) * 1.2;
  }

  render(frames: number, white: Float32Array): void {
    let i = 0;

    while (i < this.count) {
      if (this.delay[i] >= frames) {
        this.delay[i] -= frames;
        i++;

        continue;
      }

      const target = this.layers[this.layer[i]];
      target.active = true;
      const outLeft = target.left;
      const outRight = target.right;
      const start = this.delay[i];
      const radius = this.radius[i];
      const a = 2 * radius * Math.cos(this.angle[i]);
      const b = -radius * radius;
      const left = this.left[i];
      const right = this.right[i];
      const noise = this.noise[i];
      let level = this.level[i];
      let y1 = this.y1[i];
      let y2 = this.y2[i];
      let rough = 0;

      for (let k = start; k < frames; k++) {
        const y = a * y1 + b * y2;
        y2 = y1;
        y1 = y;
        level *= radius;
        rough += (white[k] - rough) * 0.5;
        const value = y + rough * noise * level;
        outLeft[k] += value * left;
        outRight[k] += value * right;
      }

      this.delay[i] = 0;
      this.y1[i] = y1;
      this.y2[i] = y2;
      this.level[i] = level;

      if (this.bend[i] !== 0) {
        this.angle[i] = Math.min(this.angle[i] * (1 + (this.bend[i] * (frames - start)) / RATE), 2.4);
      }

      if (level < SILENT) {
        this.remove(i);
      } else {
        i++;
      }
    }
  }

  private remove(i: number): void {
    const last = --this.count;

    if (i === last) return;

    this.layer[i] = this.layer[last];
    this.delay[i] = this.delay[last];
    this.y1[i] = this.y1[last];
    this.y2[i] = this.y2[last];
    this.angle[i] = this.angle[last];
    this.radius[i] = this.radius[last];
    this.level[i] = this.level[last];
    this.noise[i] = this.noise[last];
    this.bend[i] = this.bend[last];
    this.left[i] = this.left[last];
    this.right[i] = this.right[last];
  }

  clear(): void {
    this.count = 0;
  }
}
