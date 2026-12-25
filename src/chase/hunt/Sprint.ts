import { type Random, damp } from '../../core/math';
import { RUSH } from './tuning';

export class Sprint {
  level = 0;
  on = false;
  power = 1;
  readyAt = 0;

  private until = 0;

  reset(): void {
    this.level = 0;
    this.on = false;
    this.readyAt = 0;
    this.until = 0;
  }

  start(time: number, power: number): void {
    this.on = true;
    this.power = power;
    this.until = time + RUSH.lasts;
  }

  stop(time: number, fate: Random): void {
    if (!this.on) return;

    this.on = false;
    this.readyAt = time + fate.range(...RUSH.rest);
  }

  step(time: number, fate: Random, dt: number): void {
    if (this.on && time > this.until) this.stop(time, fate);

    this.level = damp(this.level, this.on ? 1 : 0, this.on ? RUSH.rise : RUSH.fall, dt);
    if (!this.on && this.level < 0.004) this.level = 0;
  }
}
