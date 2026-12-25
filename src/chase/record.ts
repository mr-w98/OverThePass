import { ROAD } from '../road/course';
import { RideMode, type RideState } from '../core/types';

const BEST = 'mountain-pass-chase-best';
const LEAP = 1.5;
const SLACK = 0.02;
const VERGE = 9;

export const readChaseBest = (): number => {
  try {
    const value = Number(localStorage.getItem(BEST));

    return Number.isFinite(value) ? Math.max(0, value) : 0;
  } catch {
    return 0;
  }
};

export const saveChaseBest = (km: number): void => {
  try {
    localStorage.setItem(BEST, km.toFixed(3));
  } catch {
    return;
  }
};

export class Flight {
  private earned = 0;
  private peak = ROAD.start;
  private last = ROAD.start;
  private open = true;

  reset(s: number): void {
    this.earned = 0;
    this.peak = Math.max(ROAD.start, s);
    this.last = s;
    this.open = true;
  }

  close(): void {
    this.open = false;
  }

  relocate(s: number): void {
    this.last = s;
  }

  step(state: Readonly<RideState>, dt: number): void {
    const { s, d, mode, speed, offRoad } = state;
    const moved = s - this.last;
    this.last = s;
    if (!this.open || s <= this.peak) return;

    const ridden = mode === RideMode.Riding && moved > 0 && moved <= speed * dt * LEAP + SLACK;
    const beside = offRoad < 0.5 || Math.abs(d) < VERGE;
    if (ridden && beside) this.earned += s - this.peak;

    this.peak = s;
  }

  get km(): number {
    return this.earned / 1000;
  }
}
