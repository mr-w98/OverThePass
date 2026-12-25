import { Vector3 } from 'three';
import { clamp, damp, lerp } from '../../core/math';
import { type CourseFrame, createFrame } from '../../road/course';
import type { Route } from '../../road/route';
import type { HuntState } from './types';
import { LANE, RUN } from './tuning';

const GRAVITY = 9.81;
const SIGHTS = [0, 4, 9, 15, 23, 33, 45] as const;
const SPRING = 2.3;
const FASTEST = 60;

export class Body {
  s = 0;
  d = 0;
  speed = 0;
  drift = 0;
  way = 1;
  bend = 0;
  limit = 40;
  base: number = LANE;

  private offset = 0;
  private sideways = 0;
  private roll = 0;
  private rollRate = 0;
  private shove = 0;
  private aside = 0;
  private readonly frame: CourseFrame = createFrame();
  private readonly spot = new Vector3();

  constructor(
    private readonly route: Route,
    private readonly followed: (s: number, otherwise: number) => number,
  ) {}

  place(s: number, d: number, speed: number): void {
    this.s = s;
    this.base = this.baseAt(s);
    this.d = d;
    this.offset = d - this.base;
    this.speed = speed;
    this.drift = 0;
    this.sideways = 0;
    this.roll = 0;
    this.rollRate = 0;
    this.shove = 0;
    this.scout();
  }

  baseAt(s: number): number {
    const wake = this.followed(s, this.d);
    const lane = this.route.laneAt?.(s, wake) ?? LANE;
    const stray = wake - lane;

    return lane + Math.sign(stray) * Math.max(0, Math.abs(stray) - RUN.astray);
  }

  scout(): void {
    let limit = RUN.halt * 4;

    for (const ahead of SIGHTS) {
      const kappa = Math.abs(this.bendAt(this.s + this.way * (ahead + this.speed * 0.12)));
      const corner = RUN.corner / Math.max(kappa, 1e-4);
      limit = Math.min(limit, Math.sqrt(corner + 2 * RUN.brake * ahead));
    }

    this.limit = limit;
    this.bend = this.bendAt(this.s + this.way * (4 + this.speed * 0.55));
  }

  bendAt(at: number): number {
    return this.route.bendAt?.(this.s, this.d, at) ?? this.route.frameAt(at, this.frame).kappa;
  }

  drive(wanted: number, dt: number, urgency = 1): void {
    const push = lerp(RUN.push, RUN.tired, clamp((this.speed - 8) / 20, 0, 1)) * urgency;
    this.speed = Math.max(0, this.speed + clamp((wanted - this.speed) * 5, -RUN.halt, push) * dt);
  }

  steer(line: number, dt: number, haste = 1): void {
    const w = SPRING * haste;
    const pull = clamp(w * w * (line - this.d) - 1.8 * w * this.drift, -RUN.swerve * haste, RUN.swerve * haste);
    this.drift = clamp(this.drift + pull * dt, -RUN.drift * haste, RUN.drift * haste);
    this.sideways = pull;
  }

  yield(aside: number, dt: number): void {
    this.drift = damp(this.drift, aside, 9, dt);
  }

  shunt(d: number): void {
    this.offset += d - this.d;
    this.d = d;
  }

  carry(s: number, d: number, speed: number): void {
    this.s = s;
    this.base = this.baseAt(s);
    this.d = d;
    this.offset = d - this.base;
    this.speed = Math.min(speed, FASTEST);
    this.drift = 0;
    this.sideways = 0;
  }

  tilt(lean: number, dt: number): void {
    this.roll = damp(this.roll, lean, 13, dt);
    this.rollRate = 0;
  }

  coast(grip: number, dt: number): void {
    this.drift = damp(this.drift, 0, grip, dt);
    this.sideways = 0;
  }

  lurch(aside: number): void {
    this.drift += aside;
    this.shove += aside * 2.4;
  }

  move(mine: HuntState, dt: number): void {
    const kappa = this.bendAt(this.s);
    this.s += (this.way * this.speed * Math.cos(this.aside) * dt) / clamp(1 - this.d * kappa, 0.4, 2.2);
    this.base = this.baseAt(this.s);
    this.offset += this.drift * dt;
    this.d = this.base + this.offset;

    const load = kappa * this.speed * this.speed + this.sideways * 0.6;
    const goal = clamp(Math.atan(load / GRAVITY), -0.72, 0.72) * this.way + this.shove * 0.16;
    this.shove = damp(this.shove, 0, 3.4, dt);
    this.rollRate += (58 * (goal - this.roll) - 8.4 * this.rollRate) * dt;
    this.roll += this.rollRate * dt;
    this.sideways = damp(this.sideways, 0, 12, dt);
    this.publish(mine, dt);
  }

  publish(mine: HuntState, dt: number): void {
    const { route, frame, spot, way } = this;
    route.toWorld(this.s, this.d, spot);
    if (dt > 0) mine.velocity.subVectors(spot, mine.position).divideScalar(dt).clampLength(0, FASTEST);
    mine.position.copy(spot);
    route.frameAt(this.s, frame);
    this.aside = -route.headingError(frame.yaw, this.s, this.d) || 0;

    mine.yaw = frame.yaw + this.aside + (way > 0 ? 0 : Math.PI) + Math.atan2(this.drift * way, Math.max(this.speed, 2.5));
    mine.pitch = Math.atan(frame.grade) * way;
    mine.lean = this.roll;
    mine.s = this.s;
    mine.d = this.d;
    mine.speed = this.speed;
  }
}
