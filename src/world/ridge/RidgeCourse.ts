import { Vector3 } from 'three';
import { wrapAngle } from '../../core/math';
import type { Obstacle, RideState, SurfaceSample } from '../../core/types';
import type { ObstacleField } from '../../physics/ObstacleField';
import { type Bay, type CourseFrame, type CoursePoint, createFrame } from '../../road/course';
import type { RidePose, RideRules, Route, SurfaceMap } from '../../road/route';
import { CENTER, START } from './ridgePlan';

const NOWHERE: Bay = { start: 1e9, end: 1e9 + 1, shelterStart: 1e9, shelterEnd: 1e9 + 1 };
const PROBE = 0.7;

export interface LandSource {
  height(east: number, north: number): number;
  sample(east: number, north: number, out: SurfaceSample): SurfaceSample;
}

export class RidgeCourse implements Route, SurfaceMap {
  readonly open = true;
  readonly origin = { x: 0, z: 0 };

  private field: LandSource | null = null;
  private readonly spot: CoursePoint = { s: 0, d: 0 };

  attach(field: LandSource): void {
    this.field = field;
  }

  shift(dx: number, _dy: number, dz: number): void {
    this.origin.x -= dx;
    this.origin.z -= dz;
  }

  recentre(): void {
    this.origin.x = 0;
    this.origin.z = 0;
  }

  frameAt(s: number, out: CourseFrame = createFrame()): CourseFrame {
    out.s = s;
    out.x = -this.origin.x;
    out.y = this.heightAt(0, s);
    out.z = CENTER - s - this.origin.z;
    out.yaw = 0;
    out.kappa = 0;
    out.grade = 0;
    out.bank = 0;

    return out;
  }

  heightAt(east: number, north: number): number {
    return this.field ? this.field.height(east, north) : 0;
  }

  project(x: number, z: number, _hint?: number, out: CoursePoint = { s: 0, d: 0 }): CoursePoint {
    out.s = CENTER - z - this.origin.z;
    out.d = -(x + this.origin.x);

    return out;
  }

  groundHeight(x: number, z: number): number {
    return this.heightAt(x + this.origin.x, CENTER - z - this.origin.z);
  }

  crossHeight(s: number, d: number): number {
    return this.heightAt(-d, s);
  }

  toWorld(s: number, d: number, out: Vector3 = new Vector3()): Vector3 {
    return out.set(-d - this.origin.x, this.heightAt(-d, s), CENTER - s - this.origin.z);
  }

  headingError(): number {
    return 0;
  }

  yawAhead(state: RideState): number {
    return state.yaw;
  }

  gradeAhead(state: RideState, reach: number): number {
    const sin = Math.sin(state.yaw);
    const cos = Math.cos(state.yaw);
    const at = (ahead: number): number => this.groundHeight(state.position.x - sin * ahead, state.position.z - cos * ahead);

    return (at(reach) - at(2)) / (reach - 2);
  }

  pavedLeft(): number {
    return Infinity;
  }

  pavedRight(): number {
    return Infinity;
  }

  offRoad(): number {
    return 1;
  }

  nearestBay(): Bay {
    return NOWHERE;
  }

  ensure(): void {
    return;
  }

  canopyAt(): number {
    return 0;
  }

  sideRise(): number {
    return 0;
  }

  sideSlope(): number {
    return 0;
  }

  sample(s: number, d: number, _film: number, out: SurfaceSample): SurfaceSample {
    return this.field ? this.field.sample(-d, s, out) : out;
  }

  waterAt(): number {
    return 0;
  }

  slopeAt(s: number, d: number): [ahead: number, aside: number] {
    const east = -d;

    return [(this.heightAt(east, s + PROBE) - this.heightAt(east, s - PROBE)) / (2 * PROBE), (this.heightAt(east - PROBE, s) - this.heightAt(east + PROBE, s)) / (2 * PROBE)];
  }

  locate(x: number, z: number): Readonly<CoursePoint> {
    return this.project(x, z, 0, this.spot);
  }
}

const CHECK_EVERY = 0.2;
const STEEP = 0.42;
const CLEAR_AHEAD = 7;
const CLEAR_SIDE = 0.75;
const ROOM = 2.2;
const SAFE_REACH = 40;

export class RidgeRules implements RideRules {
  readonly barriers: readonly Obstacle[] = [];

  private checked = -1;
  private open = false;

  constructor(private readonly course: RidgeCourse) {}

  start(): RidePose {
    return { s: START.north, d: -START.east, yaw: -START.bearing };
  }

  private clear(field: ObstacleField, { s, d, yaw }: RidePose): boolean {
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);

    for (let ahead = -1.4; ahead <= CLEAR_AHEAD; ahead += 1.4) {
      if (!field.isClear(s + cos * ahead, d + sin * ahead, 0, ahead > 2 ? CLEAR_SIDE : ROOM * 0.5)) return false;
    }

    return true;
  }

  private gentle({ s, d, yaw }: RidePose): boolean {
    const [ahead, aside] = this.course.slopeAt(s, d);
    if (Math.hypot(ahead, aside) > STEEP) return false;

    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    let before = this.course.crossHeight(s, d);

    for (let reach = 1.5; reach <= 9; reach += 1.5) {
      const height = this.course.crossHeight(s + cos * reach, d + sin * reach);
      if (Math.abs(height - before) > 1.5 * 0.55) return false;

      before = height;
    }

    return true;
  }

  steady(state: RideState, field: ObstacleField): boolean {
    if (state.front.load < 0.35 || state.rear.load < 0.35) return false;

    if (Math.abs(state.time - this.checked) < CHECK_EVERY) return this.open;

    const pose = { s: state.s, d: state.d, yaw: state.yaw };
    this.checked = state.time;
    this.open = this.level(pose) && this.clear(field, pose);

    return this.open;
  }

  private level({ s, d }: RidePose): boolean {
    const [ahead, aside] = this.course.slopeAt(s, d);

    return Math.hypot(ahead, aside) < STEEP;
  }

  resume(safe: Readonly<RidePose>, field: ObstacleField, { s, d, yaw }: RideState): RidePose {
    const near = Math.hypot(safe.s - s, safe.d - d) < SAFE_REACH;

    return this.settle(near ? { ...safe } : { s, d, yaw }, field);
  }

  remount(state: RideState, field: ObstacleField): RidePose {
    const { position } = state.crash.bike;
    const { s, d } = this.course.locate(position.x, position.z);

    return this.settle({ s, d, yaw: state.yaw }, field);
  }

  private settle(from: RidePose, field: ObstacleField): RidePose {
    let fallback: RidePose | null = null;

    for (let ring = 0; ring < 14; ring++) {
      const spots = ring === 0 ? 1 : 6 + ring * 2;

      for (let k = 0; k < spots; k++) {
        const turn = (k / spots) * Math.PI * 2 + ring * 0.7;
        const s = from.s + Math.cos(turn) * ring * 1.6;
        const d = from.d + Math.sin(turn) * ring * 1.6;

        for (const swing of [0, 0.35, -0.35, 0.8, -0.8, 1.4, -1.4, 2.2, -2.2, Math.PI]) {
          const pose = { s, d, yaw: wrapAngle(from.yaw + swing) };
          if (!this.clear(field, pose)) continue;
          if (this.gentle(pose)) return pose;

          fallback ??= pose;
        }
      }
    }

    return fallback ?? from;
  }
}
