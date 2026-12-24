import { Matrix4, Quaternion, Vector3 } from 'three';
import { RIDER } from '../bike/dimensions';
import { clamp, saturate } from '../core/math';
import { RAGDOLL_JOINTS, RagdollJoint as J, type Obstacle } from '../core/types';
import type { CrashObstacle, CrashObstacles } from './CrashObstacles';
import type { GroundPatch } from './GroundPatch';

interface Link {
  a: number;
  b: number;
  length: number;
  stiffness: number;
}

interface Limit {
  a: number;
  b: number;
  min: number;
  max: number;
}

const GRAVITY = 9.81;
const ITERATIONS = 10;
const BODY_FRICTION = 0.52;
const BRUSH = 5;
const VAULT = 0.35;
const VAULT_HEIGHT = 0.4;

const THIGH = 0.43;
const SHIN = 0.42;

const SHAPE: Record<J, { mass: number; radius: number; x: number; y: number; z: number }> = {
  [J.Head]: { mass: 6.5, radius: 0.145, x: 0, y: 1.475, z: 0.245 },
  [J.Neck]: { mass: 3, radius: 0.08, x: 0, y: 1.31, z: 0.275 },
  [J.Chest]: { mass: 19, radius: 0.155, x: 0, y: 1.12, z: 0.295 },
  [J.Pelvis]: { mass: 17, radius: 0.145, x: 0, y: 0.92, z: 0.36 },
  [J.ShoulderLeft]: { mass: 4, radius: 0.09, x: -RIDER.shoulder.x, y: RIDER.shoulder.y, z: RIDER.shoulder.z },
  [J.ShoulderRight]: { mass: 4, radius: 0.09, x: RIDER.shoulder.x, y: RIDER.shoulder.y, z: RIDER.shoulder.z },
  [J.ElbowLeft]: { mass: 2.2, radius: 0.06, x: -0.4, y: 1.04, z: 0.03 },
  [J.ElbowRight]: { mass: 2.2, radius: 0.06, x: 0.4, y: 1.04, z: 0.03 },
  [J.HandLeft]: { mass: 1.5, radius: 0.055, x: -0.365, y: 1.11, z: -0.22 },
  [J.HandRight]: { mass: 1.5, radius: 0.055, x: 0.365, y: 1.11, z: -0.22 },
  [J.HipLeft]: { mass: 6, radius: 0.1, x: -0.11, y: 0.9, z: 0.34 },
  [J.HipRight]: { mass: 6, radius: 0.1, x: 0.11, y: 0.9, z: 0.34 },
  [J.KneeLeft]: { mass: 4.5, radius: 0.07, x: -0.22, y: 0.76, z: -0.05 },
  [J.KneeRight]: { mass: 4.5, radius: 0.07, x: 0.22, y: 0.76, z: -0.05 },
  [J.FootLeft]: { mass: 2.8, radius: 0.065, x: -0.27, y: 0.41, z: 0.17 },
  [J.FootRight]: { mass: 2.8, radius: 0.065, x: 0.27, y: 0.41, z: 0.17 },
};

const between = (a: J, b: J, stiffness = 1): Link => {
  const from = SHAPE[a];
  const to = SHAPE[b];

  return { a, b, stiffness, length: Math.hypot(from.x - to.x, from.y - to.y, from.z - to.z) };
};

const LINKS: Link[] = [
  between(J.Head, J.Neck),
  between(J.Neck, J.Chest),
  between(J.Chest, J.Pelvis),
  between(J.ShoulderLeft, J.ShoulderRight),
  between(J.Neck, J.ShoulderLeft),
  between(J.Neck, J.ShoulderRight),
  between(J.Chest, J.ShoulderLeft),
  between(J.Chest, J.ShoulderRight),
  between(J.HipLeft, J.HipRight),
  between(J.Pelvis, J.HipLeft),
  between(J.Pelvis, J.HipRight),
  between(J.Chest, J.HipLeft, 0.7),
  between(J.Chest, J.HipRight, 0.7),
  between(J.ShoulderLeft, J.Pelvis, 0.35),
  between(J.ShoulderRight, J.Pelvis, 0.35),
  { a: J.ShoulderLeft, b: J.ElbowLeft, length: RIDER.upperArm, stiffness: 1 },
  { a: J.ShoulderRight, b: J.ElbowRight, length: RIDER.upperArm, stiffness: 1 },
  { a: J.ElbowLeft, b: J.HandLeft, length: RIDER.foreArm, stiffness: 1 },
  { a: J.ElbowRight, b: J.HandRight, length: RIDER.foreArm, stiffness: 1 },
  { a: J.HipLeft, b: J.KneeLeft, length: THIGH, stiffness: 1 },
  { a: J.HipRight, b: J.KneeRight, length: THIGH, stiffness: 1 },
  { a: J.KneeLeft, b: J.FootLeft, length: SHIN, stiffness: 1 },
  { a: J.KneeRight, b: J.FootRight, length: SHIN, stiffness: 1 },
];

const LIMITS: Limit[] = [
  { a: J.Head, b: J.Chest, min: 0.31, max: 0.39 },
  { a: J.Head, b: J.ShoulderLeft, min: 0.24, max: 0.4 },
  { a: J.Head, b: J.ShoulderRight, min: 0.24, max: 0.4 },
  { a: J.Neck, b: J.Pelvis, min: 0.32, max: 0.44 },
  { a: J.ShoulderLeft, b: J.HandLeft, min: 0.2, max: 0.555 },
  { a: J.ShoulderRight, b: J.HandRight, min: 0.2, max: 0.555 },
  { a: J.HipLeft, b: J.FootLeft, min: 0.36, max: 0.835 },
  { a: J.HipRight, b: J.FootRight, min: 0.36, max: 0.835 },
  { a: J.KneeLeft, b: J.Chest, min: 0.34, max: 0.74 },
  { a: J.KneeRight, b: J.Chest, min: 0.34, max: 0.74 },
  { a: J.KneeLeft, b: J.KneeRight, min: 0.15, max: 0.72 },
  { a: J.FootLeft, b: J.FootRight, min: 0.14, max: 1.2 },
  { a: J.KneeLeft, b: J.HipRight, min: 0.3, max: 0.58 },
  { a: J.KneeRight, b: J.HipLeft, min: 0.3, max: 0.58 },
  { a: J.HandLeft, b: J.HandRight, min: 0.12, max: 9 },
  { a: J.HandLeft, b: J.Pelvis, min: 0.2, max: 9 },
  { a: J.HandRight, b: J.Pelvis, min: 0.2, max: 9 },
  { a: J.HandLeft, b: J.Head, min: 0.2, max: 9 },
  { a: J.HandRight, b: J.Head, min: 0.2, max: 9 },
  { a: J.ElbowLeft, b: J.Chest, min: 0.2, max: 9 },
  { a: J.ElbowRight, b: J.Chest, min: 0.2, max: 9 },
  { a: J.ElbowLeft, b: J.Pelvis, min: 0.21, max: 9 },
  { a: J.ElbowRight, b: J.Pelvis, min: 0.21, max: 9 },
  { a: J.HandLeft, b: J.Chest, min: 0.2, max: 9 },
  { a: J.HandRight, b: J.Chest, min: 0.2, max: 9 },
];

const TONE: Link[] = [
  between(J.ShoulderLeft, J.HandLeft),
  between(J.ShoulderRight, J.HandRight),
  between(J.HipLeft, J.FootLeft),
  between(J.HipRight, J.FootRight),
  between(J.Chest, J.KneeLeft),
  between(J.Chest, J.KneeRight),
];

const RADII = Float64Array.from({ length: RAGDOLL_JOINTS }, (_, i) => SHAPE[i as J].radius);
const WEIGHTS = Float64Array.from({ length: RAGDOLL_JOINTS }, (_, i) => 1 / SHAPE[i as J].mass);

export const RIDER_MASS = Object.values(SHAPE).reduce((sum, joint) => sum + joint.mass, 0);

export interface SeatMotion {
  origin: Vector3;
  quaternion: Quaternion;
  velocity: Vector3;
  spin: Vector3;
  lift: number;
  pitch: number;
  aside: Vector3;
}

export class Ragdoll {
  readonly position = new Float64Array(RAGDOLL_JOINTS * 3);
  readonly velocity = new Float64Array(RAGDOLL_JOINTS * 3);
  readonly headTurn = new Quaternion();
  scrape = 0;
  impact = 0;
  asleep = false;
  surfaceFriction = 1;
  onBreak: (obstacle: Obstacle, velocity: Vector3) => void = () => {
    return;
  };

  private readonly before = new Float64Array(RAGDOLL_JOINTS * 3);
  private readonly press = new Float64Array(RAGDOLL_JOINTS);
  private readonly pressNormal = new Float64Array(RAGDOLL_JOINTS * 3);
  private readonly rubbing = new Float64Array(RAGDOLL_JOINTS);
  private readonly up = new Vector3();
  private readonly ahead = new Vector3();
  private readonly side = new Vector3();
  private readonly speed = new Vector3();
  private readonly basis = new Matrix4();
  private readonly aim = new Quaternion();
  private age = 0;
  private calm = 0;
  private energyBefore = 0;

  begin(seat: SeatMotion, look: Quaternion): void {
    const { up, ahead } = this;
    const pivot = up.set(0, 0.95, 0.33).applyQuaternion(seat.quaternion).add(seat.origin).clone();

    for (let i = 0; i < RAGDOLL_JOINTS; i++) {
      const joint = SHAPE[i as J];
      const at = i * 3;
      ahead.set(joint.x, joint.y, joint.z).applyQuaternion(seat.quaternion).add(seat.origin);
      this.position[at] = ahead.x;
      this.position[at + 1] = ahead.y;
      this.position[at + 2] = ahead.z;

      const height = joint.y - 0.95;
      const drive = 1 + clamp(height * seat.pitch, -0.22, 0.12);
      ahead.sub(pivot);
      this.speed.crossVectors(seat.spin, ahead);
      this.velocity[at] = seat.velocity.x * drive + this.speed.x + seat.aside.x;
      this.velocity[at + 1] = seat.velocity.y + this.speed.y + seat.lift * (0.85 + 0.3 * saturate(1 - height)) + seat.aside.y;
      this.velocity[at + 2] = seat.velocity.z * drive + this.speed.z + seat.aside.z;
    }

    this.headTurn.copy(look);
    this.asleep = false;
    this.age = 0;
    this.calm = 0;
    this.scrape = 0;
    this.impact = 0;

    for (let i = 0; i < 12; i++) {
      this.relax(1);
    }
  }

  shift(dx: number, dy: number, dz: number): void {
    for (let i = 0; i < this.position.length; i += 3) {
      this.position[i] += dx;
      this.position[i + 1] += dy;
      this.position[i + 2] += dz;
    }
  }

  get energy(): number {
    let sum = 0;

    for (let i = 0; i < RAGDOLL_JOINTS; i++) {
      const at = i * 3;
      const mass = 1 / WEIGHTS[i];
      const v = this.velocity[at] ** 2 + this.velocity[at + 1] ** 2 + this.velocity[at + 2] ** 2;
      sum += mass * (0.5 * v + GRAVITY * this.position[at + 1]);
    }

    return sum;
  }

  get groundSpeed(): number {
    const at = J.Pelvis * 3;

    return Math.hypot(this.velocity[at], this.velocity[at + 2]);
  }

  step(dt: number, ground: GroundPatch, obstacles: CrashObstacles, bikeStart: Vector3, bikeEnd: Vector3): void {
    this.scrape *= Math.exp(-10 * dt);
    this.impact *= Math.exp(-8 * dt);
    this.age += dt;

    if (this.asleep) return;

    const { position, velocity, before } = this;
    this.energyBefore = this.energy;
    before.set(position);
    this.press.fill(0);
    this.rubbing.fill(0);
    const air = Math.exp(-0.12 * dt);

    for (let at = 0; at < position.length; at += 3) {
      velocity[at + 1] -= GRAVITY * dt;
      position[at] += velocity[at] * air * dt;
      position[at + 1] += velocity[at + 1] * air * dt;
      position[at + 2] += velocity[at + 2] * air * dt;
    }

    const tone = this.age < 0.7 ? 0.1 * (1 - this.age / 0.7) + 0.006 : 0.006;

    for (const link of TONE) {
      this.pull(link.a, link.b, link.length, tone);
    }

    this.strike(obstacles, dt);

    for (let i = 0; i < ITERATIONS; i++) {
      if (i === ITERATIONS - 3) this.strike(obstacles, 0);
      this.collide(ground, i > ITERATIONS - 3);
      if (this.age > 0.3 && i === 0) this.avoidBike(bikeStart, bikeEnd);
      this.relax(1);
      this.hinge();
    }

    this.rub();
    const budget = this.energyBefore;
    let fastest = 0;

    for (let at = 0; at < position.length; at += 3) {
      const vx = (position[at] - before[at]) / dt;
      const vy = (position[at + 1] - before[at + 1]) / dt;
      const vz = (position[at + 2] - before[at + 2]) / dt;
      velocity[at] = vx;
      velocity[at + 1] = vy;
      velocity[at + 2] = vz;
      fastest = Math.max(fastest, vx * vx + vy * vy + vz * vz);
    }

    this.damp(dt);
    this.conserve(budget);
    this.lookAlong(dt);
    this.calm = fastest < 0.05 ? this.calm + dt : 0;

    if (this.calm > 0.4) {
      this.asleep = true;
      velocity.fill(0);
    }
  }

  private pull(a: number, b: number, length: number, stiffness: number): void {
    const { position } = this;
    const ia = a * 3;
    const ib = b * 3;
    const dx = position[ib] - position[ia];
    const dy = position[ib + 1] - position[ia + 1];
    const dz = position[ib + 2] - position[ia + 2];
    const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (distance < 1e-6) return;

    const wa = WEIGHTS[a];
    const wb = WEIGHTS[b];
    const scale = (stiffness * (distance - length)) / (distance * (wa + wb));
    position[ia] += dx * scale * wa;
    position[ia + 1] += dy * scale * wa;
    position[ia + 2] += dz * scale * wa;
    position[ib] -= dx * scale * wb;
    position[ib + 1] -= dy * scale * wb;
    position[ib + 2] -= dz * scale * wb;
  }

  private distance(a: number, b: number): number {
    const { position } = this;
    const ia = a * 3;
    const ib = b * 3;

    return Math.hypot(position[ib] - position[ia], position[ib + 1] - position[ia + 1], position[ib + 2] - position[ia + 2]);
  }

  private relax(scale: number): void {
    for (const link of LINKS) {
      this.pull(link.a, link.b, link.length, link.stiffness * scale);
    }

    for (const limit of LIMITS) {
      const distance = this.distance(limit.a, limit.b);
      if (distance < limit.min) this.pull(limit.a, limit.b, limit.min, 0.6);
      if (distance > limit.max) this.pull(limit.a, limit.b, limit.max, 0.6);
    }
  }

  private read(joint: number, out: Vector3): Vector3 {
    const at = joint * 3;

    return out.set(this.position[at], this.position[at + 1], this.position[at + 2]);
  }

  private bodyFrame(): void {
    const { up, ahead, side, position } = this;
    const chest = J.Chest * 3;
    const pelvis = J.Pelvis * 3;
    const left = J.ShoulderLeft * 3;
    const right = J.ShoulderRight * 3;
    const hipLeft = J.HipLeft * 3;
    const hipRight = J.HipRight * 3;
    up.set(position[chest] - position[pelvis], position[chest + 1] - position[pelvis + 1], position[chest + 2] - position[pelvis + 2]).normalize();
    side.set(
      position[right] - position[left] + position[hipRight] - position[hipLeft],
      position[right + 1] - position[left + 1] + position[hipRight + 1] - position[hipLeft + 1],
      position[right + 2] - position[left + 2] + position[hipRight + 2] - position[hipLeft + 2],
    );
    ahead.crossVectors(up, side).normalize();
  }

  private bend(root: number, middle: number, tip: number, direction: number): void {
    const { position, ahead } = this;
    const a = root * 3;
    const m = middle * 3;
    const b = tip * 3;
    const offX = position[m] - (position[a] + position[b]) / 2;
    const offY = position[m + 1] - (position[a + 1] + position[b + 1]) / 2;
    const offZ = position[m + 2] - (position[a + 2] + position[b + 2]) / 2;
    const facing = (offX * ahead.x + offY * ahead.y + offZ * ahead.z) * direction;
    if (facing > 0.012) return;

    const fix = Math.min(0.012, (0.012 - facing) * 0.3) * direction;
    position[m] += ahead.x * fix;
    position[m + 1] += ahead.y * fix;
    position[m + 2] += ahead.z * fix;
    const share = fix * 0.5;
    position[a] -= ahead.x * share;
    position[a + 1] -= ahead.y * share;
    position[a + 2] -= ahead.z * share;
    position[b] -= ahead.x * share;
    position[b + 1] -= ahead.y * share;
    position[b + 2] -= ahead.z * share;
  }

  private hinge(): void {
    this.bodyFrame();
    this.bend(J.HipLeft, J.KneeLeft, J.FootLeft, 1);
    this.bend(J.HipRight, J.KneeRight, J.FootRight, 1);
    this.bend(J.ShoulderLeft, J.ElbowLeft, J.HandLeft, -1);
    this.bend(J.ShoulderRight, J.ElbowRight, J.HandRight, -1);
  }

  private lift(joint: number, nx: number, ny: number, nz: number, depth: number, friction: number): void {
    const at = joint * 3;
    this.position[at] += nx * depth;
    this.position[at + 1] += ny * depth;
    this.position[at + 2] += nz * depth;
    this.press[joint] += depth;
    this.rubbing[joint] = friction;
    this.pressNormal[at] = nx;
    this.pressNormal[at + 1] = ny;
    this.pressNormal[at + 2] = nz;
  }

  private strike(obstacles: CrashObstacles, dt: number): void {
    const { position, velocity, before } = this;

    for (let k = obstacles.list.length - 1; k >= 0; k--) {
      const item = obstacles.list[k];
      if (obstacles.far(item, position[J.Pelvis * 3], position[J.Pelvis * 3 + 2], 1.3)) continue;

      if (item.soft) {
        if (dt > 0) this.brush(obstacles, item, dt);
        continue;
      }

      const vaulting = this.age < VAULT;

      for (let i = 0; i < RAGDOLL_JOINTS; i++) {
        const at = i * 3;
        if (vaulting && position[at + 1] > item.top - VAULT_HEIGHT) {
          if (obstacles.probe(item, position[at], position[at + 1], position[at + 2], RADII[i], 0, 0, false)) this.lift(i, 0, 1, 0, Math.min(0.02, item.top + RADII[i] - position[at + 1]), 0.12);
          continue;
        }

        const touch = obstacles.probe(item, position[at], position[at + 1], position[at + 2], RADII[i], position[at] - before[at], position[at + 2] - before[at + 2]);
        if (!touch) continue;

        const speed = Math.hypot(velocity[at], velocity[at + 1], velocity[at + 2]);

        if (Number.isFinite(item.breaks) && speed * RIDER_MASS * 0.4 > item.breaks) {
          obstacles.drop(item.source);
          this.onBreak(item.source, this.speed.set(velocity[at], velocity[at + 1], velocity[at + 2]));
          break;
        }

        const inward = -((position[at] - before[at]) * touch.x + (position[at + 1] - before[at + 1]) * touch.y + (position[at + 2] - before[at + 2]) * touch.z);
        this.lift(i, touch.x, touch.y, touch.z, Math.min(touch.depth, Math.max(0, inward) + 0.012), item.friction + 0.1);
      }
    }
  }

  private brush(obstacles: CrashObstacles, item: CrashObstacle, dt: number): void {
    const { position, before } = this;
    const hold = 1 - Math.exp(-BRUSH * dt);

    for (let i = 0; i < RAGDOLL_JOINTS; i++) {
      const at = i * 3;
      if (!obstacles.probe(item, position[at], position[at + 1], position[at + 2], RADII[i])) continue;

      position[at] -= (position[at] - before[at]) * hold;
      position[at + 1] -= (position[at + 1] - before[at + 1]) * hold;
      position[at + 2] -= (position[at + 2] - before[at + 2]) * hold;
    }
  }

  private collide(ground: GroundPatch, full: boolean): void {
    const { position } = this;

    for (let i = 0; i < RAGDOLL_JOINTS; i++) {
      const at = i * 3;
      const hit = ground.sample(position[at], position[at + 2]);
      const depth = (hit.height - position[at + 1]) * hit.y + RADII[i];
      if (depth <= 0) continue;

      this.lift(i, hit.x, hit.y, hit.z, full ? depth : depth * 0.8, BODY_FRICTION * this.surfaceFriction);
    }
  }

  private conserve(budget: number): void {
    const now = this.energy;
    if (now <= budget) return;

    let height = 0;
    let moving = 0;

    for (let i = 0; i < RAGDOLL_JOINTS; i++) {
      const at = i * 3;
      const mass = 1 / WEIGHTS[i];
      height += mass * GRAVITY * this.position[at + 1];
      moving += 0.5 * mass * (this.velocity[at] ** 2 + this.velocity[at + 1] ** 2 + this.velocity[at + 2] ** 2);
    }

    const scale = Math.sqrt(saturate((budget - height) / Math.max(moving, 1e-6)));

    for (let i = 0; i < this.velocity.length; i++) {
      this.velocity[i] *= scale;
    }
  }

  private avoidBike(start: Vector3, end: Vector3): void {
    const { position } = this;
    const sx = end.x - start.x;
    const sy = end.y - start.y;
    const sz = end.z - start.z;
    const span = Math.max(1e-6, sx * sx + sy * sy + sz * sz);

    for (let i = 0; i < RAGDOLL_JOINTS; i++) {
      const at = i * 3;
      const px = position[at] - start.x;
      const py = position[at + 1] - start.y;
      const pz = position[at + 2] - start.z;
      const along = saturate((px * sx + py * sy + pz * sz) / span);
      const ax = px - sx * along;
      const ay = py - sy * along;
      const az = pz - sz * along;
      const distance = Math.hypot(ax, ay, az);
      const depth = 0.2 + RADII[i] - distance;
      if (depth <= 0 || distance < 1e-4) continue;

      const move = Math.min(0.012, depth * 0.25) / distance;
      position[at] += ax * move;
      position[at + 1] += ay * move;
      position[at + 2] += az * move;
    }
  }

  private rub(): void {
    const { position, before, press, pressNormal } = this;

    for (let i = 0; i < RAGDOLL_JOINTS; i++) {
      if (press[i] <= 0) continue;

      const at = i * 3;
      const nx = pressNormal[at];
      const ny = pressNormal[at + 1];
      const nz = pressNormal[at + 2];
      let dx = position[at] - before[at];
      let dy = position[at + 1] - before[at + 1];
      let dz = position[at + 2] - before[at + 2];
      const out = dx * nx + dy * ny + dz * nz;
      dx -= nx * out;
      dy -= ny * out;
      dz -= nz * out;
      const slide = Math.hypot(dx, dy, dz);
      if (slide < 1e-9) continue;

      const hold = Math.min(1, (this.rubbing[i] * press[i]) / slide);
      position[at] -= dx * hold;
      position[at + 1] -= dy * hold;
      position[at + 2] -= dz * hold;

      this.impact = Math.max(this.impact, saturate((press[i] - 0.006) / 0.05));
      this.scrape = Math.max(this.scrape, saturate((slide * 240 - 0.6) / 9) * 0.9);
    }
  }

  private damp(dt: number): void {
    const { velocity } = this;
    let vx = 0;
    let vy = 0;
    let vz = 0;
    let mass = 0;
    let touching = 0;

    for (let i = 0; i < RAGDOLL_JOINTS; i++) {
      const m = 1 / WEIGHTS[i];
      const at = i * 3;
      vx += velocity[at] * m;
      vy += velocity[at + 1] * m;
      vz += velocity[at + 2] * m;
      mass += m;
      if (this.press[i] > 0) touching++;
    }

    vx /= mass;
    vy /= mass;
    vz /= mass;
    const keep = Math.exp(-(touching > 0 ? 4.2 : 0.9) * dt);
    const slow = touching > 3 && vx * vx + vy * vy + vz * vz < 0.3 ? Math.exp(-5 * dt) : 1;

    for (let at = 0; at < velocity.length; at += 3) {
      velocity[at] = (vx + (velocity[at] - vx) * keep) * slow;
      velocity[at + 1] = (vy + (velocity[at + 1] - vy) * keep) * slow;
      velocity[at + 2] = (vz + (velocity[at + 2] - vz) * keep) * slow;
    }
  }

  private lookAlong(dt: number): void {
    this.bodyFrame();
    const { up, ahead, side } = this;
    this.read(J.Head, side);
    this.read(J.Neck, up);
    side.sub(up).normalize();
    up.copy(side);
    ahead.addScaledVector(up, -ahead.dot(up));

    if (ahead.lengthSq() < 0.02) return;

    ahead.normalize();
    side.crossVectors(ahead, up);
    this.basis.makeBasis(side, up, ahead.negate());
    this.aim.setFromRotationMatrix(this.basis);
    const rate = this.age < 0.25 ? 3 + this.age * 30 : 10.5;
    this.headTurn.slerp(this.aim, 1 - Math.exp(-rate * dt));
  }

  write(joints: Vector3[]): void {
    for (let i = 0; i < RAGDOLL_JOINTS; i++) {
      this.read(i, joints[i]);
    }
  }
}
