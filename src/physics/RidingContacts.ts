import { Vector3 } from 'three';
import { BIKE } from '../bike/dimensions';
import { saturate, smoothstep } from '../core/math';
import { ObstacleKind, type Obstacle, type RideState } from '../core/types';
import type { Route } from '../road/route';
import { CrashObstacles } from './CrashObstacles';
import { type ObstacleField, breakImpulse, kindOf, materialOf, softDrag } from './ObstacleField';
import { hurtFront, hurtSide, wearSide } from './damage';

interface Probe {
  ahead: number;
  left: number;
  height: number;
  radius: number;
  wheel: boolean;
}

export interface ContactOutcome {
  energy: number;
  approach: number;
  jolt: number;
  bump: number;
  normal: Vector3;
  touching: boolean;
}

const YAW_INERTIA = 62;
const ROLL_INERTIA = 74;
const STEER_AWAY = 0.34;
const REACH = 9;
const STRIDE = 2.5;
const STEP_HEIGHT = 0.24;
const BANK_STEEP = 1.05;
const BANK_WALL = 1.55;
const NOSE = 0.98;
const THICKET_DRAG = 4.4;
const BLOW_GAP = 0.7;

const probe = (ahead: number, left: number, height: number, radius: number, wheel = false): Probe => ({ ahead, left, height, radius, wheel });

const PROBES: Probe[] = [
  probe(1.0, 0, 0.29, 0.1, true),
  probe(0.72, 0, 0.29, 0.12, true),
  probe(0.66, 0, 0.72, 0.13),
  probe(0.5, 0, 1.02, 0.1),
  probe(0.28, 0.42, 1.08, 0.05),
  probe(0.28, -0.42, 1.08, 0.05),
  probe(0.02, 0.2, 0.72, 0.13),
  probe(0.02, -0.2, 0.72, 0.13),
  probe(-0.3, 0.2, 1.15, 0.16),
  probe(-0.3, -0.2, 1.15, 0.16),
  probe(-0.16, 0.3, 0.34, 0.06),
  probe(-0.16, -0.3, 0.34, 0.06),
  probe(-0.62, 0, 0.42, 0.18, true),
  probe(-0.98, 0, 0.62, 0.1),
];

export class RidingContacts {
  yawKick = 0;
  onBreak: (obstacle: Obstacle, velocity: Vector3) => void = () => {
    return;
  };

  readonly outcome: ContactOutcome = { energy: 0, approach: 0, jolt: 0, bump: 0, normal: new Vector3(), touching: false };
  private readonly shapes: CrashObstacles;
  private readonly velocity = new Vector3();
  private readonly shove = new Vector3();
  private sin = 0;
  private cos = 1;
  private thicket = 0;
  private blowTime = -1;

  constructor(
    private readonly course: Route,
    private readonly field: ObstacleField,
  ) {
    this.shapes = new CrashObstacles(course, field, REACH, STRIDE);
  }

  reset(): void {
    this.yawKick = 0;
  }

  shift(dx: number, dy: number, dz: number): void {
    this.shapes.shift(dx, dy, dz);
  }

  resolve(state: RideState, dt: number): ContactOutcome {
    const { outcome, shapes, shove } = this;
    outcome.energy = 0;
    outcome.approach = 0;
    outcome.jolt = 0;
    outcome.bump = 0;
    outcome.touching = false;
    this.sin = Math.sin(state.yaw);
    this.cos = Math.cos(state.yaw);
    this.thicket = this.course.open ? THICKET_DRAG * saturate(Math.abs(state.speed) / 3.2) * dt : Infinity;
    shove.set(0, 0, 0);
    shapes.follow(state.s, state.d);

    const { position } = state;
    const leanSin = Math.sin(state.lean);
    const leanCos = Math.cos(state.lean);
    const pitchSin = Math.sin(state.pitch);

    for (let i = shapes.list.length - 1; i >= 0; i--) {
      const item = shapes.list[i];
      if (shapes.far(item, position.x, position.z, 1.6)) continue;

      const kind = kindOf(item.source);

      for (const point of PROBES) {
        const height = point.height * leanCos + point.ahead * pitchSin;
        const aside = point.left * leanCos + point.height * leanSin;
        const armX = -this.sin * point.ahead - this.cos * aside;
        const armZ = -this.cos * point.ahead + this.sin * aside;
        const turning = state.yawRate + this.yawKick;
        const forward = state.speed - turning * aside;
        const sideways = state.slide + turning * point.ahead;
        const vx = -this.sin * forward - this.cos * sideways - item.vx;
        const vz = -this.cos * forward + this.sin * sideways - item.vz;
        const x = position.x + armX + shove.x;
        const y = position.y + height;
        const z = position.z + armZ + shove.z;

        const rise = item.top - position.y - point.ahead * pitchSin;

        if (rise < STEP_HEIGHT && kind !== ObstacleKind.Soft) {
          if (point.wheel && rise > 0.03 && shapes.probe(item, x, item.top - 0.02, z, point.radius, 0, 0, false)) outcome.bump = Math.max(outcome.bump, rise / STEP_HEIGHT);
          continue;
        }

        const level = point.wheel ? Math.min(y, item.top - 0.02) : y;
        const touch = shapes.probe(item, x, level, z, point.radius, vx * dt, vz * dt, false);
        if (!touch) continue;

        if (kind === ObstacleKind.Soft) {
          this.brush(state, item.source, touch.depth, dt, aside, armX, armZ);
          continue;
        }

        const push = Math.min(0.12, touch.depth * 0.8);
        shove.x += touch.x * push;
        shove.z += touch.z * push;
        outcome.touching = true;

        const snapped = this.strike(state, item.source, point.ahead, aside, point.height, height, touch.x, touch.z, vx, vz, dt);

        if (snapped) {
          shapes.drop(item.source);
          break;
        }
      }
    }

    if (state.offRoad > 0.5 && state.speed > 1) this.meetBank(state, dt);

    position.x += shove.x;
    position.z += shove.z;

    return outcome;
  }

  private meetBank(state: RideState, dt: number): void {
    const x = state.position.x - this.sin * NOSE;
    const z = state.position.z - this.cos * NOSE;
    const slopeX = (this.course.groundHeight(x + 0.3, z, state.s) - this.course.groundHeight(x - 0.3, z, state.s)) / 0.6;
    const slopeZ = (this.course.groundHeight(x, z + 0.3, state.s) - this.course.groundHeight(x, z - 0.3, state.s)) / 0.6;
    const steep = Math.hypot(slopeX, slopeZ);
    const wall = smoothstep(BANK_STEEP, BANK_WALL, steep);
    if (wall <= 0) return;

    const vx = -this.sin * state.speed - this.cos * state.slide;
    const vz = -this.cos * state.speed + this.sin * state.slide;
    const nx = -slopeX / steep;
    const nz = -slopeZ / steep;
    if (vx * nx + vz * nz >= 0) return;

    this.outcome.touching = true;
    this.strike(state, null, NOSE, 0, 0.33, 0.33, nx, nz, vx, vz, dt, wall);
  }

  private strike(state: RideState, obstacle: Obstacle | null, ahead: number, aside: number, tall: number, height: number, nx: number, nz: number, vx: number, vz: number, dt: number, share = 1): boolean {
    const { outcome, sin, cos } = this;
    const approach = -(vx * nx + vz * nz) * share;
    if (approach <= 0) return false;

    const friction = obstacle ? materialOf(obstacle).friction : 0.35;
    const restitution = obstacle ? materialOf(obstacle).restitution : 0;
    const hardness = obstacle ? materialOf(obstacle).hardness : 0.2;
    const normalF = -sin * nx - cos * nz;
    const normalL = -cos * nx + sin * nz;
    const reach = state.speed > 2 && Math.abs(normalL) > 0.6 ? Math.max(ahead, STEER_AWAY) : ahead;
    const leverage = reach * normalL - aside * normalF;
    const compliance = 1 / BIKE.mass + (leverage * leverage) / YAW_INERTIA;
    const energy = (0.5 * approach * approach) / compliance;
    let impulse = ((1 + restitution) * approach) / compliance;
    const limit = obstacle ? breakImpulse(obstacle) : Infinity;
    const snapped = impulse > limit;
    if (snapped) impulse = limit;

    const slideX = vx + nx * approach;
    const slideZ = vz + nz * approach;
    const slide = Math.hypot(slideX, slideZ);
    const rub = slide > 1e-4 ? Math.min(friction * impulse, (slide * BIKE.mass) / 3) : 0;
    const forceX = nx * impulse - (slide > 1e-4 ? (slideX / slide) * rub : 0);
    const forceZ = nz * impulse - (slide > 1e-4 ? (slideZ / slide) * rub : 0);
    const forceF = -sin * forceX - cos * forceZ;
    const forceL = -cos * forceX + sin * forceZ;

    const turning = state.yawRate + this.yawKick;
    const swung = ahead < -0.3 && turning * normalL > 0 ? 0.25 : 1;
    state.speed = Math.max(state.speed > 0 ? 0 : state.speed, state.speed + forceF / BIKE.mass);
    state.slide += (forceL / BIKE.mass) * swung;
    const drag = ahead * (forceL - normalL * impulse) - aside * (forceF - normalF * impulse);
    this.yawKick = Math.max(-3.2, Math.min(3.2, this.yawKick + (leverage * impulse + drag * 0.25) / YAW_INERTIA));
    state.leanRate += (forceL * (tall - 0.5) * 0.42) / ROLL_INERTIA;

    const side = Math.sign(aside - normalL * 0.5) || 1;
    this.velocity.set(vx, 0, vz);

    if (snapped && obstacle) {
      this.field.break(obstacle);
      this.onBreak(obstacle, this.velocity);
    }

    const felt = snapped ? Math.min(energy, 500) : energy;
    outcome.jolt += impulse / BIKE.mass;

    if (felt > outcome.energy) {
      outcome.energy = felt;
      outcome.approach = approach;
      outcome.normal.set(nx, 0, nz);
    }

    this.mark(state, side, saturate(slide / 11) * saturate(0.22 + impulse / dt / 1500), saturate(energy / 2400), hardness);
    const { scrape, position } = state;
    scrape.point.set(position.x - sin * ahead - cos * aside, position.y + height, position.z - cos * ahead + sin * aside);
    scrape.normal.set(nx, 0, nz);
    scrape.velocity.copy(this.velocity);

    wearSide(state.damage, side, (rub * slide) / 52000);
    if (obstacle?.motion && !this.freshBlow(state.time)) return snapped;

    if (energy > 130) hurtSide(state.damage, side, felt * Math.min(1, Math.abs(aside) * 3 + 0.25));
    if (energy > 500 && ahead > 0.4) hurtFront(state.damage, felt);

    return snapped;
  }

  private freshBlow(time: number): boolean {
    const fresh = time > this.blowTime + BLOW_GAP || time < this.blowTime;
    if (fresh) this.blowTime = time;

    return fresh || time === this.blowTime;
  }

  private brush(state: RideState, obstacle: Obstacle, depth: number, dt: number, aside: number, armX: number, armZ: number): void {
    const share = saturate(depth / 0.45);
    const drag = softDrag(obstacle) * share * saturate(Math.abs(state.speed) / 2);
    const loss = Math.min(Math.abs(state.speed), (drag * dt) / 3, this.thicket);
    this.thicket -= loss;
    state.speed -= Math.sign(state.speed) * loss;
    state.wobble = Math.max(state.wobble, 0.12 * share * saturate(state.speed / 12));

    this.mark(state, Math.sign(aside) || 1, share * saturate(state.speed / 14) * 0.7, 0, materialOf(obstacle).hardness);
    state.scrape.point.set(state.position.x + armX, state.position.y + 0.6, state.position.z + armZ);
    state.scrape.normal.set(0, 1, 0);
    state.scrape.velocity.set(-this.sin * state.speed, 0, -this.cos * state.speed);
  }

  private mark(state: RideState, side: number, intensity: number, impulse: number, hardness: number): void {
    const { scrape } = state;
    scrape.intensity = Math.max(scrape.intensity, intensity);
    scrape.impulse = Math.max(scrape.impulse, impulse);
    scrape.side = side;
    scrape.hardness = hardness;
  }
}
