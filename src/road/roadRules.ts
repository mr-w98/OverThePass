import { type Obstacle, ObstacleKind, type RideState } from '../core/types';
import type { ObstacleField } from '../physics/ObstacleField';
import type { DetourPath } from './events/DetourPath';
import { type Course, type CoursePoint, ROAD } from './course';
import type { RidePose, RideRules } from './route';

const START_BARRIER: Obstacle = { s: 2.5, d: -9, endS: 2.5, endD: 9, radius: 0.4, kind: ObstacleKind.Rail, id: -1 };
const LANE = -ROAD.laneWidth / 2;
const BEFORE_HAZARD = 16;
const BEYOND_HAZARD = 9;
const CALM_BEND = 1 / 48;

export class RoadRules implements RideRules {
  readonly barriers: readonly Obstacle[] = [START_BARRIER];

  private readonly spot: CoursePoint = { s: 0, d: 0 };

  constructor(private readonly course: Course) {}

  private pose(s: number, d = LANE): RidePose {
    this.course.ensure(Math.max(0, s - 80), s + 500);

    return { s, d, yaw: this.course.frameAt(s).yaw };
  }

  start(): RidePose {
    return this.pose(ROAD.start);
  }

  steady(state: RideState): boolean {
    if (state.offRoad !== 0 || !(Math.abs(state.headingError) < 0.3)) return false;
    if (this.besideHazard(state.s)) return false;

    const detour = this.followed(state.s, state.d);
    if (detour) return Math.abs(state.d - detour.centerAt(state.s)) < detour.halfAt(state.s) - 0.5;

    return Math.abs(state.d) < 3;
  }

  resume(safe: Readonly<RidePose>, field: ObstacleField): RidePose {
    let { s } = safe;
    const nearest = Math.max(ROAD.start, s - 260);

    if (this.course.trial !== 0) {
      const pose = this.along(safe.s, safe.d, field);
      if (pose) return pose;
    }

    while (s > nearest && (this.bends(s) || this.besideHazard(s))) {
      s -= 8;
    }

    return this.pose(Math.max(ROAD.start, s));
  }

  private followed(s: number, d: number): DetourPath | null {
    const detour = this.course.detourAt(s);

    return detour && detour.share(s, d) > 0.5 ? detour : null;
  }

  private besideHazard(s: number): boolean {
    const event = this.course.eventAt(s);

    return event !== null && !event.detour && s > event.from - BEFORE_HAZARD && s < event.to + BEYOND_HAZARD;
  }

  private along(from: number, d: number, field: ObstacleField): RidePose | null {
    const detour = this.followed(from, d);
    if (!detour) return null;

    for (let s = from; s > detour.from + 2; s -= 2) {
      const center = detour.centerAt(s);
      if (!this.followed(s, center)) break;
      if (Math.abs(detour.bendAt(s)) > CALM_BEND || !field.isClear(s, center, 5, 0.6)) continue;

      return { ...this.pose(s, center), yaw: this.course.frameAt(s).yaw + detour.aimAt(s) };
    }

    return this.pose(Math.max(ROAD.start, Math.min(from, detour.from)));
  }

  private bends(s: number): boolean {
    for (let ahead = -8; ahead <= 34; ahead += 7) {
      if (Math.abs(this.course.frameAt(s + ahead).kappa) > 1 / 300) return true;
    }

    return false;
  }

  remount(state: RideState, field: ObstacleField, fell: Readonly<RidePose>): RidePose {
    const { position } = state.crash.bike;
    this.course.project(position.x, position.z, state.s, this.spot);
    if (this.course.trial !== 0) return this.stand(Math.max(8, Math.min(this.spot.s, fell.s)), fell, field);

    const lane = this.spot.d > 0 ? -LANE : LANE;

    return this.pose(this.clearSpot(field, Math.max(8, this.spot.s), lane), lane);
  }

  private stand(from: number, fell: Readonly<RidePose>, field: ObstacleField): RidePose {
    const pose = this.along(from, this.pathNear(from, fell), field);
    if (pose) return pose;

    const event = this.course.eventAt(from);
    const blocked = event !== null && !event.detour && from > event.from - BEFORE_HAZARD && fell.s < event.to + 1;
    const s = blocked ? event.from - BEFORE_HAZARD : from;

    return this.pose(this.clearSpot(field, Math.max(8, s), LANE));
  }

  private pathNear(s: number, fell: Readonly<RidePose>): number {
    const detour = this.followed(fell.s, fell.d);

    return detour && detour.holds(s) ? detour.centerAt(s) : fell.d;
  }

  private clearSpot(field: ObstacleField, s: number, d: number): number {
    for (let back = 0; back <= 36; back += 2) {
      const candidate = Math.max(8, s - back);
      if (field.isClear(candidate, d, 6, 0.6)) return candidate;
    }

    return s;
  }
}
