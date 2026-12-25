import { clamp, damp } from '../../core/math';
import { RagdollJoint, RideMode, type RideState } from '../../core/types';
import type { Vector3 } from 'three';
import { BIKE_TAIL } from './tuning';
import { Weave } from './Weave';

const SPAN = 2048;
const MASK = SPAN - 1;
const LEAD = 0.34;
const STEERING = 0.3;

export class Prey {
  s = 0;
  d = 0;
  speed = 0;
  drift = 0;
  sway = 0;
  accel = 0;
  way = 1;
  riding = true;
  downFor = 0;
  tail = BIKE_TAIL;
  readonly weave = new Weave();

  private readonly line = new Float32Array(SPAN);
  private readonly place = new Int32Array(SPAN).fill(-1);
  private lastD = 0;
  private lastS = 0;

  reset(state: Readonly<RideState>): void {
    this.place.fill(-1);
    this.settle(state);
  }

  settle(state: Readonly<RideState>): void {
    this.s = state.s;
    this.d = state.d;
    this.lastS = state.s;
    this.lastD = state.d;
    this.speed = state.speed;
    this.drift = 0;
    this.sway = 0;
    this.accel = 0;
    this.downFor = 0;
    this.riding = state.mode === RideMode.Riding;
    this.weave.reset();
  }

  observe(state: Readonly<RideState>, dt: number): void {
    const leapt = Math.abs(state.s - this.lastS) > 3;
    this.riding = state.mode === RideMode.Riding;
    this.s = state.s;
    this.d = state.d;
    this.speed = leapt ? state.speed : damp(this.speed, (state.s - this.lastS) / dt, 30, dt);
    const before = this.drift;
    this.drift = leapt ? 0 : damp(this.drift, clamp((state.d - this.lastD) / dt, -7, 7), 14, dt);
    this.sway = damp(this.sway, clamp((this.drift - before) / dt, -6, 6), 12, dt);
    this.accel = damp(this.accel, this.riding ? state.accel : 0, 6, dt);
    this.tail = this.riding ? BIKE_TAIL * Math.cos(state.headingError) : 0.25;
    this.downFor = state.mode === RideMode.Down ? this.downFor + dt : 0;
    this.lastS = state.s;
    this.lastD = state.d;
    this.weave.note(state.d, dt);

    const at = Math.floor(state.s);
    this.line[at & MASK] = state.d;
    this.place[at & MASK] = at;
  }

  lineAt(s: number, otherwise: number): number {
    const at = Math.floor(s);

    return this.place[at & MASK] === at ? this.line[at & MASK] : otherwise;
  }

  get heading(): number {
    return this.drift + this.sway * STEERING;
  }

  foresee(seconds: number): number {
    if (this.weave.steady) return this.weave.ahead(seconds);

    return this.d + this.drift * Math.min(LEAD, seconds);
  }

  body(state: Readonly<RideState>): Readonly<Vector3> {
    return this.riding ? state.position : state.crash.joints[RagdollJoint.Pelvis];
  }
}
