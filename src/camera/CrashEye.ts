import { Quaternion, Vector3 } from 'three';
import type { BikeHull } from '../bike/bikeHull';
import { clamp, saturate, smoothstep } from '../core/math';
import { type CrashState, RagdollJoint as J } from '../core/types';
import type { CrashObstacle, CrashObstacles } from '../physics/CrashObstacles';
import type { GroundPatch } from '../physics/GroundPatch';

export interface Wreck {
  readonly ground: GroundPatch;
  readonly obstacles: CrashObstacles;
}

interface Limb {
  a: J;
  b: J;
  radius: number;
}

interface Room {
  ground: number;
  solid: number;
  hull: number;
  body: number;
}

interface Glance {
  yaw: number;
  pitch: number;
  score: number;
}

const limb = (a: J, b: J, radius: number): Limb => ({ a, b, radius });

const BODY: readonly Limb[] = [
  limb(J.Neck, J.Chest, 0.085),
  limb(J.Chest, J.Pelvis, 0.17),
  limb(J.ShoulderLeft, J.ShoulderRight, 0.1),
  limb(J.ShoulderLeft, J.ElbowLeft, 0.075),
  limb(J.ShoulderRight, J.ElbowRight, 0.075),
  limb(J.ElbowLeft, J.HandLeft, 0.065),
  limb(J.ElbowRight, J.HandRight, 0.065),
  limb(J.HipLeft, J.HipRight, 0.14),
  limb(J.HipLeft, J.KneeLeft, 0.1),
  limb(J.HipRight, J.KneeRight, 0.1),
  limb(J.KneeLeft, J.FootLeft, 0.08),
  limb(J.KneeRight, J.FootRight, 0.08),
];

const ROOMY: Room = { ground: 0.2, solid: 0.27, hull: 0.26, body: 0.18 };
const LEASH = 0.62;
const NEARBY = 1.6;
const SHELLS = [0.14, 0.22, 0.31, 0.42, 0.55];
const SPOKES = 48;
const PROBE = 0.012;
const YAWS = 24;
const PITCHES = [-0.3, -0.06, 0.18];
const BATCH = 9;
const ACROSS = [-0.66, -0.22, 0.22, 0.66];
const UPWARD = [-0.4, -0.04, 0.32];
const DEPTHS = [0.16, 0.3, 0.5, 0.85, 1.6];
const WEIGHTS = [1, 1, 0.65, 0.32, 0.14];
const LOWEST = -0.2;
const HIGHEST = 0.5;
const BENDS = Array.from({ length: 21 }, (_, i) => (i - 9) * 0.1);
const THICKET = 0.3;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

const DIRECTIONS: readonly Vector3[] = Array.from({ length: SPOKES }, (_, i) => {
  const y = 1 - ((i + 0.5) * 2) / SPOKES;
  const flat = Math.sqrt(1 - y * y);

  return new Vector3(Math.cos(i * GOLDEN) * flat, y, Math.sin(i * GOLDEN) * flat);
});

export class CrashEye {
  readonly glance: Glance = { yaw: 0, pitch: 0, score: -Infinity };

  private readonly strict: Room = { ground: 0, solid: 0, hull: 0, body: 0 };
  private readonly near: CrashObstacle[] = [];
  private readonly thicket: CrashObstacle[] = [];
  private readonly offset = new Vector3();
  private readonly last = new Vector3();
  private readonly target = new Vector3();
  private readonly point = new Vector3();
  private readonly slope = new Vector3();
  private readonly step = new Vector3();
  private readonly best = new Vector3();
  private readonly ray = new Vector3();
  private readonly bikeAt = new Vector3();
  private readonly facing = new Vector3();
  private readonly trial: Glance = { yaw: 0, pitch: 0, score: -Infinity };
  private crash!: CrashState;
  private looked = 0;
  private inSight = 0;

  constructor(
    private readonly wreck: Wreck,
    private readonly hull: () => BikeHull,
  ) {}

  begin(offset: Vector3, position: Vector3): void {
    this.offset.copy(offset);
    this.last.copy(position);
    this.lookAgain();
    this.glance.score = -Infinity;
  }

  shift(dx: number, dz: number): void {
    this.last.x += dx;
    this.last.z += dz;
  }

  survey(crash: CrashState, corner: number): void {
    const { strict, wreck } = this;
    this.crash = crash;
    strict.ground = corner + 0.05;
    strict.solid = corner + 0.03;
    strict.hull = corner + 0.03;
    strict.body = corner;
    this.hull().refresh();
    this.near.length = 0;
    this.thicket.length = 0;

    for (const item of wreck.obstacles.list) {
      if (!wreck.obstacles.far(item, crash.head.position.x, crash.head.position.z, NEARBY)) (item.soft ? this.thicket : this.near).push(item);
    }
  }

  private solidDistance(item: CrashObstacle, point: Vector3): number {
    let flat: number;

    if (item.halfLength > 0) {
      const dx = point.x - item.ax;
      const dz = point.z - item.az;
      const along = Math.abs(dx * item.ux + dz * item.uz) - item.halfLength;
      const across = Math.abs(dz * item.ux - dx * item.uz) - item.halfWidth;
      flat = Math.hypot(Math.max(0, along), Math.max(0, across)) + Math.min(0, Math.max(along, across)) - item.radius;
    } else {
      const spanX = item.bx - item.ax;
      const spanZ = item.bz - item.az;
      const share = saturate(((point.x - item.ax) * spanX + (point.z - item.az) * spanZ) / Math.max(1e-6, spanX * spanX + spanZ * spanZ));
      flat = Math.hypot(point.x - item.ax - spanX * share, point.z - item.az - spanZ * share) - item.radius;
    }

    const above = point.y - item.top;
    if (above <= 0) return flat;

    return flat <= 0 ? above : Math.hypot(flat, above);
  }

  private groundDistance(point: Vector3): number {
    const hit = this.wreck.ground.sample(point.x, point.z);

    return (point.y - hit.height) * hit.y;
  }

  private bodyDistance(point: Vector3): number {
    const { joints } = this.crash;
    let nearest = Infinity;

    for (const { a, b, radius } of BODY) {
      const from = joints[a];
      const to = joints[b];
      const spanX = to.x - from.x;
      const spanY = to.y - from.y;
      const spanZ = to.z - from.z;
      const share = saturate(((point.x - from.x) * spanX + (point.y - from.y) * spanY + (point.z - from.z) * spanZ) / Math.max(1e-6, spanX * spanX + spanY * spanY + spanZ * spanZ));
      nearest = Math.min(nearest, Math.hypot(point.x - from.x - spanX * share, point.y - from.y - spanY * share, point.z - from.z - spanZ * share) - radius);
    }

    return nearest;
  }

  private barrier(point: Vector3, room: Room): number {
    let gap = this.groundDistance(point) - room.ground;

    for (const item of this.near) {
      gap = Math.min(gap, this.solidDistance(item, point) - room.solid);
    }

    return gap;
  }

  private gap(point: Vector3, room: Room): number {
    const gap = Math.min(this.barrier(point, room), this.bodyDistance(point) - room.body);

    return Math.min(gap, this.hull().distance(point, gap + room.hull + 0.5) - room.hull);
  }

  private uphill(point: Vector3, room: Room): Vector3 {
    const { slope } = this;
    const { x, y, z } = point;
    const at = (dx: number, dy: number, dz: number): number => this.gap(point.set(x + dx, y + dy, z + dz), room);
    slope.set(at(PROBE, 0, 0) - at(-PROBE, 0, 0), at(0, PROBE, 0) - at(0, -PROBE, 0), at(0, 0, PROBE) - at(0, 0, -PROBE));
    point.set(x, y, z);

    return slope.lengthSq() > 1e-10 ? slope.normalize() : slope.set(0, 1, 0);
  }

  private escape(point: Vector3, room: Room): number {
    let gap = this.gap(point, room);

    for (let i = 0; i < 12 && gap < 0; i++) {
      point.addScaledVector(this.uphill(point, room), Math.min(0.07, 0.004 - gap));
      gap = this.gap(point, room);
    }

    return gap;
  }

  private passage(from: Vector3, to: Vector3): number {
    const { step } = this;
    const length = from.distanceTo(to);
    if (length < 1e-5) return 1;

    let gone = 0;

    for (let i = 0; i < 40 && gone < length; i++) {
      step.copy(from).lerp(to, gone / length);
      let room = this.groundDistance(step);

      for (const item of this.near) {
        room = Math.min(room, this.solidDistance(item, step));
      }

      if (room < 0.02) return gone / length;

      gone += Math.max(0.008, room - 0.015);
    }

    return 1;
  }

  private search(head: Vector3, natural: Vector3, out: Vector3): boolean {
    const { best, point } = this;
    let least = Infinity;

    for (const shell of SHELLS) {
      for (const direction of DIRECTIONS) {
        point.copy(head).addScaledVector(direction, shell);
        const strain = point.distanceTo(natural) + point.distanceTo(this.last) * 0.5;
        if (strain >= least || this.gap(point, this.strict) < 0) continue;

        const cost = strain + Math.max(0, -this.gap(point, ROOMY)) * 2.5;
        if (cost >= least || this.passage(head, point) < 1) continue;

        least = cost;
        best.copy(point);
      }
    }

    if (least < Infinity) out.copy(best);

    return least < Infinity;
  }

  place(natural: Vector3, dt: number, out: Vector3): Vector3 {
    const head = this.crash.head.position;
    const { target, strict, last } = this;
    target.copy(natural);

    if (this.gap(target, ROOMY) < 0) {
      this.escape(target, ROOMY);

      if (this.gap(target, strict) < 0 || target.distanceTo(head) > LEASH || this.passage(head, target) < 1) this.search(head, natural, target);
    }

    this.step.copy(target).sub(head);
    this.offset.lerp(this.step, 1 - Math.exp(-13 * dt));
    out.copy(head).add(this.offset);
    const open = this.passage(last, out);
    if (open < 1) out.lerpVectors(last, out, open);

    if (this.gap(out, strict) < 0 && this.escape(out, strict) < 0 && this.gap(target, strict) >= 0) out.copy(target);
    if (out.distanceTo(head) > LEASH * 1.5) out.copy(target);

    this.offset.copy(out).sub(head);
    last.copy(out);

    return out;
  }

  brace(turn: Quaternion): number {
    const { last, ray, slope } = this;
    const hit = this.wreck.ground.sample(last.x, last.z);
    const low = smoothstep(1.3, 0.55, (last.y - hit.height) * hit.y);
    if (low <= 0) return 0;

    slope.set(hit.x, hit.y, hit.z);
    const ahead = ray.set(0, 0, -1).applyQuaternion(turn).dot(slope);
    const above = ray.set(0, 1, 0).applyQuaternion(turn).dot(slope);
    let least = Infinity;
    let best = 0;

    for (const bend of BENDS) {
      const rise = Math.asin(clamp(ahead * Math.cos(bend) + above * Math.sin(bend), -1, 1));
      const strain = Math.max(0, LOWEST - rise, rise - HIGHEST) + Math.abs(bend) * 0.22;
      if (strain >= least) continue;

      least = strain;
      best = bend;
    }

    return best * low;
  }

  lookAgain(): void {
    this.looked = 0;
    this.trial.score = -Infinity;
  }

  consider(eye: Vector3, facing: Quaternion, patience: number): boolean {
    const { crash, trial, glance } = this;
    this.bikeAt.set(0, 0.55, 0).applyQuaternion(crash.bike.quaternion).add(crash.bike.position);
    this.facing.set(0, 0, -1).applyQuaternion(facing);
    const total = YAWS * PITCHES.length;
    if (this.looked === 0) this.inSight = this.sees(eye, this.bikeAt) ? 1 : 0.15;

    for (let i = 0; i < BATCH && this.looked < total; i++, this.looked++) {
      const yaw = (Math.floor(this.looked / PITCHES.length) / YAWS) * Math.PI * 2;
      const pitch = PITCHES[this.looked % PITCHES.length];
      const score = this.judge(eye, yaw, pitch);

      if (score > trial.score) Object.assign(trial, { yaw, pitch, score });
    }

    if (this.looked < total) return false;

    const kept = glance.score > -Infinity ? this.judge(eye, glance.yaw, glance.pitch) : -Infinity;
    if (trial.score > kept + patience) Object.assign(glance, trial);

    return true;
  }

  private judge(eye: Vector3, yaw: number, pitch: number): number {
    let hidden = 0;

    for (const up of UPWARD) {
      for (const aside of ACROSS) {
        hidden += this.covered(eye, yaw + aside, pitch + up);
      }
    }

    hidden /= ACROSS.length * UPWARD.length;
    const { ray, point } = this;
    ray.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    const away = point.copy(this.bikeAt).sub(eye).length();
    const toward = point.divideScalar(Math.max(away, 1e-3)).dot(ray);
    const interest = smoothstep(0.55, 0.96, toward) * smoothstep(0.5, 1.6, away) * smoothstep(26, 9, away) * this.inSight;
    const twist = Math.acos(clamp(this.facing.dot(ray), -1, 1)) / Math.PI;

    return interest - hidden * 1.9 - twist * 0.4;
  }

  private covered(eye: Vector3, yaw: number, pitch: number): number {
    const { point, ray } = this;
    const flat = Math.cos(pitch);
    ray.set(-Math.sin(yaw) * flat, Math.sin(pitch), -Math.cos(yaw) * flat);

    for (let k = 0; k < DEPTHS.length; k++) {
      point.copy(eye).addScaledVector(ray, DEPTHS[k]);
      const grain = 0.02 + DEPTHS[k] * 0.05;

      if (this.bodyDistance(point) < grain || this.hull().distance(point, 0.6) < grain) return WEIGHTS[k];
      if (this.near.some((item) => this.solidDistance(item, point) < grain)) return WEIGHTS[k];
      if (this.groundDistance(point) < 0) return WEIGHTS[k] * 0.45;
    }

    return this.thicket.some((item) => this.solidDistance(item, point) < 0) ? THICKET : 0;
  }

  private sees(eye: Vector3, spot: Vector3): boolean {
    const { point } = this;
    const { list } = this.wreck.obstacles;
    const away = eye.distanceTo(spot);

    for (let gone = 0.2; gone < away - 0.7; gone += 0.22) {
      point.copy(eye).lerp(spot, gone / away);
      if (this.bodyDistance(point) < 0.02 || this.groundDistance(point) < 0) return false;
      if (list.some((item) => !item.soft && this.solidDistance(item, point) < 0.02)) return false;
    }

    return true;
  }
}
