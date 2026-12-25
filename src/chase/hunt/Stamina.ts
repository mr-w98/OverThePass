import { damp, lerp, smoothstep } from '../../core/math';
import { PACE } from './tuning';

export class Stamina {
  pace = PACE.start;
  age = 0;
  steady = 0;
  tide = 0;

  reset(): void {
    this.pace = PACE.start;
    this.age = 0;
    this.steady = 0;
    this.tide = 0;
  }

  get ceiling(): number {
    return Math.min(PACE.peak + PACE.frenzy * this.tide, PACE.frenzy * this.tide + PACE.floor + this.age * PACE.growth + Math.max(0, this.steady - PACE.patience) * PACE.fury);
  }

  get seasoned(): number {
    return smoothstep(20, PACE.seasoned, this.age);
  }

  step(dt: number, sound: boolean): void {
    this.age += dt;
    if (!sound) return;

    this.steady += dt;
    this.pace = damp(this.pace, this.ceiling, 1 / lerp(PACE.rise, PACE.risen, this.seasoned), dt);
  }

  spend(share: number): void {
    this.pace = Math.max(PACE.fresh, this.pace * (1 - share));
  }

  collapse(hard: number): void {
    this.pace = Math.min(this.pace, lerp(PACE.fresh + 5, PACE.fresh + 3 * this.seasoned, hard));
    this.steady = 0;
  }
}
