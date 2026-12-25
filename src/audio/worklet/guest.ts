import { Control } from './controls';
import { MAX_FRAMES, RATE, Svf, clamp, easing } from './dsp';

const GAP = 2300;
const OPEN = 17000;
const ENGINE_SHARE = 0.35;
const COLLAR = 780;
const CROWN = 0.3;
const AIRY = 2.2;
const OPENED = 1.35;
const LIDDED = 950;
const SWOLLEN = 96;
const REDLINE = 9180;
const FAR_OFF = 420;

export class Guest {
  private readonly engineLeft = new Float32Array(MAX_FRAMES);
  private readonly engineRight = new Float32Array(MAX_FRAMES);
  private readonly gap = [new Svf(GAP, 0.5), new Svf(GAP, 0.5)];
  private readonly palm = [new Svf(OPEN, 0.7), new Svf(OPEN, 0.7)];
  private readonly hollow = [new Svf(310, 2.2), new Svf(310, 2.2)];
  private readonly collar = [new Svf(COLLAR, 0.6), new Svf(COLLAR, 0.6)];
  private readonly veiled = [0, 0];
  private readonly crown = [0, 0];
  private readonly lid = [new Svf(LIDDED, 0.6), new Svf(LIDDED, 0.6)];
  private readonly swell = [new Svf(SWOLLEN, 0.7), new Svf(SWOLLEN, 0.7)];
  private readonly far = [new Svf(OPEN, 0.6), new Svf(OPEN, 0.6)];
  private readonly heard = new Float32Array(Control.Count);
  private pressed = 0;
  private gone = 0;
  private uncovered = 0;
  private parted = 0;
  private closed = 0;
  private level = 1;

  urge(value: Float32Array, rev: number): Float32Array {
    if (rev < 0.002) return value;

    const { heard } = this;
    heard.set(value);
    heard[Control.Throttle] += (1 - heard[Control.Throttle]) * rev;
    heard[Control.Load] += (1 - heard[Control.Load]) * rev;
    heard[Control.Rpm] += (REDLINE - heard[Control.Rpm]) * rev;
    heard[Control.Cut] *= 1 - rev;

    return heard;
  }

  leave(left: Float32Array, right: Float32Array, frames: number, wanted: number): void {
    const from = this.gone;
    if (from < 0.0005 && wanted < 0.0005) return;

    const [first, second] = this.far;
    const cutoff = OPEN * Math.pow(FAR_OFF / OPEN, clamp(wanted, 0, 1));
    const step = (wanted - from) / frames;
    first.set(cutoff, 0.6);
    second.set(cutoff, 0.6);

    for (let i = 0; i < frames; i++) {
      const away = from + step * i;
      const near = 1 - away;
      const blend = Math.min(1, away * 8);
      first.tick(left[i]);
      second.tick(right[i]);
      left[i] = (left[i] + (first.low - left[i]) * blend) * near * near;
      right[i] = (right[i] + (second.low - right[i]) * blend) * near * near;
    }

    this.gone = wanted;
  }

  press(left: Float32Array, right: Float32Array, frames: number, wanted: number): void {
    const from = this.pressed;
    if (from < 0.0005 && wanted < 0.0005) return;

    const [lidLeft, lidRight] = this.lid;
    const [swellLeft, swellRight] = this.swell;
    const step = (wanted - from) / frames;

    for (let i = 0; i < frames; i++) {
      const depth = from + step * i;
      const apart = (left[i] - right[i]) * 0.25 * depth;
      const a = left[i] - apart;
      const b = right[i] + apart;
      lidLeft.tick(a);
      lidRight.tick(b);
      swellLeft.tick(a);
      swellRight.tick(b);
      left[i] = a + (lidLeft.low - a) * 0.52 * depth + swellLeft.band * 0.25 * depth;
      right[i] = b + (lidRight.low - b) * 0.52 * depth + swellRight.band * 0.25 * depth;
    }

    this.pressed = wanted;
  }

  keep(left: Float32Array, right: Float32Array, frames: number): void {
    for (let i = 0; i < frames; i++) {
      this.engineLeft[i] = left[i];
      this.engineRight[i] = right[i];
    }
  }

  veil(left: Float32Array, right: Float32Array, frames: number, wantedLeft: number, wantedRight: number): void {
    this.cover(left, this.engineLeft, frames, 0, wantedLeft);
    this.cover(right, this.engineRight, frames, 1, wantedRight);
  }

  private cover(out: Float32Array, engine: Float32Array, frames: number, ear: number, wanted: number): void {
    const from = this.veiled[ear];
    if (from < 0.0005 && wanted < 0.0005) return;

    const filter = this.collar[ear];
    const step = (wanted - from) / frames;

    for (let i = 0; i < frames; i++) {
      const rain = out[i] - engine[i];
      filter.tick(rain);
      out[i] -= (rain - filter.low) * (from + step * i);
    }

    this.veiled[ear] = wanted;
  }

  part(left: Float32Array, right: Float32Array, frames: number, wanted: number): void {
    const [first, second] = this.gap;
    const step = (wanted - this.parted) / frames;

    for (let i = 0; i < frames; i++) {
      this.parted += step;
      first.tick(left[i] - this.engineLeft[i] * (1 - ENGINE_SHARE));
      second.tick(right[i] - this.engineRight[i] * (1 - ENGINE_SHARE));
      left[i] -= first.band * this.parted;
      right[i] -= second.band * this.parted;
    }
  }

  shade(left: Float32Array, right: Float32Array, frames: number, smother: number, still: number): void {
    const seconds = frames / RATE;
    const from = this.closed;
    this.closed += (smother - this.closed) * easing(seconds, 0.03);
    const target = 1 - still;
    const step = (target - this.level) / frames;

    if (this.closed < 0.0005 && from < 0.0005 && this.level === 1 && target === 1) return;

    const cutoff = OPEN * Math.pow(0.028, clamp(this.closed, 0, 1));
    const [first, second] = this.palm;
    const [low, high] = this.hollow;
    first.set(cutoff, 0.75);
    second.set(cutoff, 0.75);
    const bend = (this.closed - from) / frames;

    for (let i = 0; i < frames; i++) {
      const amount = from + bend * i;
      const blend = Math.min(1, amount * 6);
      this.level += step;
      first.tick(left[i]);
      second.tick(right[i]);
      low.tick(first.low);
      high.tick(second.low);
      left[i] = (left[i] + (first.low + low.band * amount * 0.7 - left[i]) * blend) * this.level;
      right[i] = (right[i] + (second.low + high.band * amount * 0.7 - right[i]) * blend) * this.level;
    }

    this.level = target;
  }

  bare(left: Float32Array, right: Float32Array, frames: number, wanted: number): void {
    const { crown } = this;
    const step = (wanted - this.uncovered) / frames;
    if (this.uncovered < 0.0005 && wanted < 0.0005) return;

    for (let i = 0; i < frames; i++) {
      this.uncovered += step;
      const rainLeft = left[i] - this.engineLeft[i];
      const rainRight = right[i] - this.engineRight[i];
      crown[0] += (rainLeft - crown[0]) * CROWN;
      crown[1] += (rainRight - crown[1]) * CROWN;
      const airLeft = rainLeft + (rainLeft - crown[0]) * AIRY;
      const airRight = rainRight + (rainRight - crown[1]) * AIRY;
      const apart = (airLeft - airRight) * 0.5;
      left[i] += (airLeft * OPENED + apart - rainLeft) * this.uncovered;
      right[i] += (airRight * OPENED - apart - rainRight) * this.uncovered;
    }
  }

  join(left: Float32Array, right: Float32Array, frames: number, input: Float32Array[] | undefined): void {
    if (!input || input.length === 0) return;

    const first = input[0];
    const second = input[1] ?? first;

    for (let i = 0; i < frames; i++) {
      left[i] += first[i];
      right[i] += second[i];
    }
  }
}
