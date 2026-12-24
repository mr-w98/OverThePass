import type { Vector3 } from 'three';
import type { Handling } from '../core/settings';
import { RagdollJoint, RideMode, type ControlInput, type Obstacle, type RideState, type Shiftable, type WeatherState } from '../core/types';
import type { RidePose, RideRules, Route, SurfaceMap } from '../road/route';
import { BikeSim } from './BikeSim';
import type { CrashSim } from './CrashSim';
import type { ObstacleKey } from './ObstacleField';
import { blendRideState, copyRideState, createRideState, shiftRideState } from './rideState';

const FIXED_STEP = 1 / 240;
const LONGEST_FRAME = 0.1;

export enum RecoveryReason {
  None = 'none',
  Lost = 'lost',
}

export interface Recovery {
  requested: boolean;
  reason: RecoveryReason;
}

export type BreakListener = (id: number, velocity: Vector3) => void;

export class RideLoop implements Shiftable {
  readonly state: RideState = createRideState();
  readonly recovery: Recovery = { requested: false, reason: RecoveryReason.None };
  onBreak: BreakListener = () => {
    return;
  };

  private readonly sim: BikeSim;
  private readonly previous: RideState = createRideState();
  private readonly safe: RidePose;
  private readonly candidate: RidePose;
  private accumulator = 0;
  private steady = 0;

  constructor(
    course: Route,
    surface: SurfaceMap,
    private rules: RideRules,
  ) {
    this.sim = new BikeSim(course, surface);
    this.sim.rehearse();
    this.sim.obstacles.add('barrier', rules.barriers);
    this.sim.onBreak = (obstacle, velocity) => {
      this.onBreak(obstacle.id ?? -1, velocity);
    };
    this.safe = { ...rules.start() };
    this.candidate = { ...this.safe };
    this.start();
  }

  get wreck(): Pick<CrashSim, 'ground' | 'obstacles'> {
    return this.sim.crash;
  }

  enter(rules: RideRules): void {
    this.rules = rules;
    this.sim.obstacles.clear();
    this.sim.obstacles.add('barrier', rules.barriers);
  }

  setHandling(handling: Handling): void {
    this.sim.handling = handling;
  }

  addObstacles(key: ObstacleKey, list: readonly Obstacle[]): void {
    this.sim.obstacles.add(key, list);
  }

  removeObstacles(key: ObstacleKey): void {
    this.sim.obstacles.remove(key);
  }

  start(): void {
    this.sim.state.time = 0;
    this.sim.state.distance = 0;
    this.sim.obstacles.mend();
    this.sim.repair();
    Object.assign(this.safe, this.rules.start());
    this.place(this.safe);
  }

  recover(): void {
    this.place(this.rules.resume(this.safe, this.sim.obstacles, this.sim.state));
  }

  remount(): void {
    const { state } = this.sim;

    if (state.mode === RideMode.Riding) return;

    this.place(this.rules.remount(state, this.sim.obstacles));
    this.sim.startEngine();
    copyRideState(this.sim.state, this.previous);
    copyRideState(this.sim.state, this.state);
  }

  repair(): void {
    this.sim.repair();
  }

  shift(dx: number, dy: number, dz: number): void {
    this.sim.shift(dx, dy, dz);
    shiftRideState(this.sim.state, dx, dy, dz);
    shiftRideState(this.previous, dx, dy, dz);
    shiftRideState(this.state, dx, dy, dz);
  }

  advance(frameDt: number, input: ControlInput, weather: WeatherState): RideState {
    this.accumulator += Math.min(Math.max(0, frameDt), LONGEST_FRAME);

    while (this.accumulator >= FIXED_STEP) {
      copyRideState(this.sim.state, this.previous);
      this.sim.step(FIXED_STEP, input, weather);
      this.accumulator -= FIXED_STEP;
      this.track();
    }

    blendRideState(this.previous, this.sim.state, this.accumulator / FIXED_STEP, this.state);

    return this.state;
  }

  private place(pose: RidePose): void {
    this.sim.reset(pose);
    this.recovery.requested = false;
    this.recovery.reason = RecoveryReason.None;
    this.accumulator = 0;
    this.steady = 0;
    Object.assign(this.candidate, pose);
    copyRideState(this.sim.state, this.previous);
    copyRideState(this.sim.state, this.state);
  }

  private remember({ s, d, yaw }: Readonly<RideState>): void {
    this.candidate.s = s;
    this.candidate.d = d;
    this.candidate.yaw = yaw;
  }

  private isLost(): boolean {
    const { state } = this.sim;
    const { position, crash, mode } = state;
    const sum = position.x + position.y + position.z + state.speed + state.lean + state.yaw + state.slide;
    if (!Number.isFinite(sum)) return true;
    if (mode === RideMode.Riding) return false;

    const pelvis = crash.joints[RagdollJoint.Pelvis];

    return !Number.isFinite(pelvis.x + pelvis.y + pelvis.z + crash.bike.quaternion.w);
  }

  private track(): void {
    const { state } = this.sim;

    if (!this.recovery.requested && this.isLost()) {
      this.recovery.requested = true;
      this.recovery.reason = RecoveryReason.Lost;
    }

    const stable =
      !this.recovery.requested &&
      state.mode === RideMode.Riding &&
      Math.abs(state.lean) < 0.3 &&
      state.wobble < 0.2 &&
      state.gripUse < 0.95 &&
      this.rules.steady(state, this.sim.obstacles);

    if (!stable) {
      this.steady = 0;
      this.remember(state);

      return;
    }

    this.steady += FIXED_STEP;

    if (this.steady > 1) {
      Object.assign(this.safe, this.candidate);
      this.remember(state);
      this.steady = 0;
    }
  }
}
