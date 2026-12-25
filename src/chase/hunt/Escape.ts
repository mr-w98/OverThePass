import { clamp, lerp, saturate, smoothstep } from '../../core/math';
import type { RideState } from '../../core/types';
import type { RoadWatch } from '../../road/events/types';
import { type CourseFrame, createFrame } from '../../road/course';
import type { Route } from '../../road/route';
import { LANE } from './tuning';

export interface Ways {
  left: number;
  right: number;
  gas: number;
}

const ASIDE = 0.85;
const EDGE = 0.3;
const STRIDE = 5;
const LEAST_SPEED = 5;
const HEAVY = 5.6;
const DRY = 0.74;
const LAUNCH_SPEED = 9;
const COAST = 0.3;
const HOMING = 0.55;
const ASTRIDE = 0.3;
const HARDEST = 1.45;

export const swerveTime = (speed: number, inside: number, distance: number): number => {
  const swift = smoothstep(22, 34, speed);
  const load = Math.max(0, inside);
  const strained = load * (0.03 + 0.012 * load) + swift * load * 0.13;
  const eased = saturate(-inside / 5) * 0.08 * (1 - swift);

  return 0.52 + 0.47 * Math.sqrt(distance) + 0.13 * swift + strained - eased;
};

export class Escape {
  readonly ways: Ways = { left: Infinity, right: Infinity, gas: Infinity };

  private readonly facing: Ways = { left: Infinity, right: Infinity, gas: Infinity };
  private readonly frame: CourseFrame = createFrame();

  constructor(
    private readonly route: Route,
    private readonly watch: RoadWatch,
  ) {}

  roomAt(s: number, d: number, side: number): number {
    return this.watch.room(s, d, side);
  }

  survey(state: Readonly<RideState>, offset: number, window: number, drift = 0): Ways {
    const { ways } = this;
    ways.left = this.aside(state, 1, offset, window, drift);
    ways.right = this.aside(state, -1, offset, window, -drift);
    ways.gas = state.speed < LAUNCH_SPEED ? lerp(0.98, 1.4, saturate(state.speed / LAUNCH_SPEED)) + 0.2 * state.damage.engine : Infinity;

    return ways;
  }

  from(side: number): Ways {
    const { ways, facing } = this;
    facing.left = side > 0 ? Infinity : ways.left;
    facing.right = side > 0 ? ways.right : Infinity;
    facing.gas = ways.gas;

    return facing;
  }

  readable(ahead: number, side: number): number {
    if (Math.abs(ahead) > ASTRIDE) return Math.sign(ahead);

    const { left, right } = this.ways;
    const away = side > 0 ? right : left;
    const toward = side > 0 ? left : right;

    return away > HARDEST && toward < away ? -side : side;
  }

  private aside(state: Readonly<RideState>, side: number, offset: number, window: number, outward: number): number {
    const { speed, damage } = state;
    if (speed < LEAST_SPEED) return Infinity;

    const { d } = state;
    const homing = clamp((this.route.laneAt?.(state.s, d) ?? LANE) - d, -HOMING, HOMING) * 0.7;
    const further = Math.max(0, -homing * side);
    const distance = Math.max(0.15, ASIDE + offset * side - clamp(outward, -2, 1) * COAST + further);
    const reach = speed * (window + 0.7);
    let inside = -Infinity;

    for (let ahead = speed * 0.3; ahead <= reach; ahead += STRIDE) {
      const s = state.s + ahead;
      if (this.watch.room(s, d, side) < distance + EDGE) return Infinity;

      const load = (this.route.bendAt?.(state.s, d, s) ?? this.route.frameAt(s, this.frame).kappa) * speed * speed * side;
      if (ahead < speed * window) inside = Math.max(inside, load);
    }

    if (inside > HEAVY) return Infinity;

    const grip = Math.min(state.front.surface.grip, state.rear.surface.grip);
    const loose = clamp((DRY - grip) / 0.2, 0, 1.4) * 0.1;
    const bent = 1.6 * Math.max(0, damage.barBend * -side);

    return swerveTime(speed, inside, distance) + loose + bent + state.wobble * 0.1;
  }
}
