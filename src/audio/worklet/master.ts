import { RATE, Svf, TAU, easing } from './dsp';

export class Hearing {
  private readonly filters = [new Svf(18000, 0.7), new Svf(18000, 0.7)];
  private readonly shelf = [0, 0];
  private readonly narrowing = easing(1, RATE / (TAU * 210));
  private apart = 0;
  private daze = 0;
  private pending = 0;
  private delay = 0;
  private ring = 0;
  private phase = 0;
  private second = 0;

  strike(severity: number): void {
    if (severity < 0.5) return;

    this.pending = 0.25 + 0.6 * severity;
    this.delay = 0.14;
  }

  settle(): void {
    this.daze = 0;
    this.pending = 0;
    this.ring = 0;
  }

  render(left: Float32Array, right: Float32Array, frames: number): void {
    const seconds = frames / RATE;
    const air = 0.4;

    for (let i = 0; i < frames; i++) {
      this.shelf[0] += (left[i] - this.shelf[0]) * 0.48;
      this.shelf[1] += (right[i] - this.shelf[1]) * 0.48;
      left[i] = this.shelf[0] + (left[i] - this.shelf[0]) * (1 - air);
      right[i] = this.shelf[1] + (right[i] - this.shelf[1]) * (1 - air);
      this.apart += ((left[i] - right[i]) * 0.5 - this.apart) * this.narrowing;
      left[i] -= this.apart * 0.72;
      right[i] += this.apart * 0.72;
    }

    if (this.pending > 0) {
      this.delay -= seconds;

      if (this.delay <= 0) {
        this.daze += (this.pending - this.daze) * easing(seconds, 0.07);
        this.ring = Math.max(this.ring, this.daze);
        if (this.daze > this.pending * 0.96) this.pending = 0;
      }
    }

    if (this.daze < 0.004) return;

    const depth = this.daze * this.daze * (3 - 2 * Math.min(1, this.daze));
    const cutoff = 17000 * Math.pow(0.075, Math.min(1, depth));
    this.filters[0].set(cutoff, 0.62);
    this.filters[1].set(cutoff, 0.62);
    const level = 1 - 0.22 * Math.min(1, depth);
    const tone = this.ring * 0.0055;

    for (let i = 0; i < frames; i++) {
      this.filters[0].tick(left[i]);
      this.filters[1].tick(right[i]);
      this.phase += 4130 / RATE;
      if (this.phase >= 1) this.phase -= 1;
      this.second += 5870 / RATE;
      if (this.second >= 1) this.second -= 1;
      const whine = Math.sin(this.phase * TAU) * tone;
      const thin = Math.sin(this.second * TAU) * tone * 0.4;
      left[i] = this.filters[0].low * level + whine;
      right[i] = this.filters[1].low * level + whine * 0.8 + thin;
    }

    if (this.pending === 0) this.daze -= this.daze * easing(seconds, 1.7) + seconds * 0.03;
    this.ring -= this.ring * easing(seconds, 2.4);
    if (this.daze < 0) this.daze = 0;
  }
}

export class Limiter {
  private readonly window = Math.max(32, Math.round(RATE * 0.003));
  private readonly ceiling = 0.8;
  private readonly delay = [new Float32Array(this.window), new Float32Array(this.window)];
  private readonly queueValue = new Float32Array(this.window + 1);
  private readonly queueTime = new Float64Array(this.window + 1);
  private readonly box = new Float32Array(this.window).fill(1);
  private readonly release = 1 - Math.exp(-1 / (RATE * 0.22));
  private readonly pole = Math.exp((-2 * Math.PI * 30) / RATE);
  private readonly input = [0, 0];
  private readonly output = [0, 0];
  private head = 0;
  private size = 0;
  private sum = this.window;
  private time = 0;
  private index = 0;
  private held = 1;

  private slide(value: number): number {
    const length = this.window + 1;

    while (this.size > 0 && this.queueValue[(this.head + this.size - 1) % length] >= value) {
      this.size--;
    }

    const tail = (this.head + this.size) % length;
    this.queueValue[tail] = value;
    this.queueTime[tail] = this.time;
    this.size++;

    while (this.queueTime[this.head] <= this.time - this.window) {
      this.head = (this.head + 1) % length;
      this.size--;
    }

    return this.queueValue[this.head];
  }

  render(left: Float32Array, right: Float32Array, frames: number): void {
    const { window, ceiling, delay, box, pole } = this;

    for (let i = 0; i < frames; i++) {
      const cleanLeft = Number.isFinite(left[i]) ? left[i] : 0;
      const cleanRight = Number.isFinite(right[i]) ? right[i] : 0;
      const outLeft = cleanLeft - this.input[0] + pole * this.output[0];
      const outRight = cleanRight - this.input[1] + pole * this.output[1];
      this.input[0] = cleanLeft;
      this.input[1] = cleanRight;
      this.output[0] = outLeft;
      this.output[1] = outRight;

      const peak = Math.max(Math.abs(outLeft), Math.abs(outRight));
      const wanted = this.slide(peak > ceiling ? ceiling / peak : 1);
      this.held = wanted < this.held ? wanted : this.held + (wanted - this.held) * this.release;
      this.sum += this.held - box[this.index];
      box[this.index] = this.held;
      const gain = this.sum / window;

      left[i] = delay[0][this.index] * gain;
      right[i] = delay[1][this.index] * gain;
      delay[0][this.index] = outLeft;
      delay[1][this.index] = outRight;
      this.index = this.index + 1 === window ? 0 : this.index + 1;
      this.time++;
    }
  }
}
