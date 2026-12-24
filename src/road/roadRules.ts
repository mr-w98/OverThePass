import { type Obstacle, ObstacleKind, type RideState } from '../core/types';
import type { ObstacleField } from '../physics/ObstacleField';
import { type Course, type CoursePoint, ROAD } from './course';
import type { RidePose, RideRules } from './route';

const START_BARRIER: Obstacle = { s: 2.5, d: -9, endS: 2.5, endD: 9, radius: 0.4, kind: ObstacleKind.Rail, id: -1 };
const LANE = -ROAD.laneWidth / 2;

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
    return state.offRoad === 0 && Math.abs(state.d) < 3 && Math.abs(state.headingError) < 0.3;
  }

  resume(safe: Readonly<RidePose>): RidePose {
    let { s } = safe;
    const nearest = Math.max(ROAD.start, s - 260);

    while (s > nearest && this.bends(s)) {
      s -= 8;
    }

    return this.pose(Math.max(ROAD.start, s));
  }

  private bends(s: number): boolean {
    for (let ahead = -8; ahead <= 34; ahead += 7) {
      if (Math.abs(this.course.frameAt(s + ahead).kappa) > 1 / 300) return true;
    }

    return false;
  }

  remount(state: RideState, field: ObstacleField): RidePose {
    const { position } = state.crash.bike;
    this.course.project(position.x, position.z, state.s, this.spot);
    const lane = this.spot.d > 0 ? -LANE : LANE;

    return this.pose(this.clearSpot(field, Math.max(8, this.spot.s), lane), lane);
  }

  private clearSpot(field: ObstacleField, s: number, d: number): number {
    for (let back = 0; back <= 36; back += 2) {
      const candidate = Math.max(8, s - back);
      if (field.isClear(candidate, d, 6, 0.6)) return candidate;
    }

    return s;
  }
}
