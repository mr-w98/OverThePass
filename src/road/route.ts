import type { Vector3 } from 'three';
import type { Obstacle, RideState, SurfaceSample } from '../core/types';
import type { ObstacleField } from '../physics/ObstacleField';
import type { Bay, CourseFrame, CoursePoint } from './course';

export interface Route {
  readonly open: boolean;
  readonly origin: { readonly x: number; readonly z: number };
  frameAt(s: number, out?: CourseFrame): CourseFrame;
  project(x: number, z: number, hint?: number, out?: CoursePoint): CoursePoint;
  groundHeight(x: number, z: number, hint?: number): number;
  crossHeight(s: number, d: number, frame?: CourseFrame): number;
  toWorld(s: number, d: number, out?: Vector3): Vector3;
  headingError(yaw: number, s: number, d?: number): number;
  yawAhead(state: RideState, reach: number): number;
  gradeAhead(state: RideState, reach: number): number;
  pavedLeft(): number;
  pavedRight(s: number): number;
  offRoad(s: number, d: number): number;
  nearestBay(s: number): Bay;
  ensure(from: number, to: number): void;
  canopyAt(s: number): number;
  sideRise(s: number, side: number): number;
  sideSlope(s: number, side: number): number;
  bendAt?(s: number, d: number, at: number): number;
  laneAt?(s: number, d: number): number;
}

export interface SurfaceMap {
  sample(s: number, d: number, film: number, out: SurfaceSample): SurfaceSample;
  waterAt(s: number, d: number, film: number): number;
}

export interface RidePose {
  s: number;
  d: number;
  yaw: number;
}

export interface RideRules {
  readonly barriers: readonly Obstacle[];
  start(): RidePose;
  steady(state: RideState, field: ObstacleField): boolean;
  resume(safe: Readonly<RidePose>, field: ObstacleField, state: RideState): RidePose;
  remount(state: RideState, field: ObstacleField, fell: Readonly<RidePose>): RidePose;
}

const LANE = -1.6;

export class Territory implements Route, SurfaceMap {
  constructor(
    private route: Route,
    private surface: SurfaceMap,
  ) {}

  enter(route: Route, surface: SurfaceMap): void {
    this.route = route;
    this.surface = surface;
  }

  get open(): boolean {
    return this.route.open;
  }

  get origin(): { readonly x: number; readonly z: number } {
    return this.route.origin;
  }

  frameAt(s: number, out?: CourseFrame): CourseFrame {
    return this.route.frameAt(s, out);
  }

  project(x: number, z: number, hint?: number, out?: CoursePoint): CoursePoint {
    return this.route.project(x, z, hint, out);
  }

  groundHeight(x: number, z: number, hint?: number): number {
    return this.route.groundHeight(x, z, hint);
  }

  crossHeight(s: number, d: number, frame?: CourseFrame): number {
    return this.route.crossHeight(s, d, frame);
  }

  toWorld(s: number, d: number, out?: Vector3): Vector3 {
    return this.route.toWorld(s, d, out);
  }

  headingError(yaw: number, s: number, d?: number): number {
    return this.route.headingError(yaw, s, d);
  }

  bendAt(s: number, d: number, at: number): number {
    return this.route.bendAt?.(s, d, at) ?? this.route.frameAt(at).kappa;
  }

  laneAt(s: number, d: number): number {
    return this.route.laneAt?.(s, d) ?? LANE;
  }

  yawAhead(state: RideState, reach: number): number {
    return this.route.yawAhead(state, reach);
  }

  gradeAhead(state: RideState, reach: number): number {
    return this.route.gradeAhead(state, reach);
  }

  pavedLeft(): number {
    return this.route.pavedLeft();
  }

  pavedRight(s: number): number {
    return this.route.pavedRight(s);
  }

  offRoad(s: number, d: number): number {
    return this.route.offRoad(s, d);
  }

  nearestBay(s: number): Bay {
    return this.route.nearestBay(s);
  }

  ensure(from: number, to: number): void {
    this.route.ensure(from, to);
  }

  canopyAt(s: number): number {
    return this.route.canopyAt(s);
  }

  sideRise(s: number, side: number): number {
    return this.route.sideRise(s, side);
  }

  sideSlope(s: number, side: number): number {
    return this.route.sideSlope(s, side);
  }

  sample(s: number, d: number, film: number, out: SurfaceSample): SurfaceSample {
    return this.surface.sample(s, d, film, out);
  }

  waterAt(s: number, d: number, film: number): number {
    return this.surface.waterAt(s, d, film);
  }
}
