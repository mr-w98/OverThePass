import { Quaternion, Vector3 } from 'three';
import { clamp, hash2 } from '../../core/math';
import type { Course } from '../course';
import type { LiveStone, StonePath } from './types';

const GRAVITY = 9.81;
const HARD_FALL = 0.9;
const STRIDE = 0.9;
const UP = new Vector3(0, 1, 0);
const axis = new Vector3();
const spin = new Quaternion();
const from = new Vector3();

export class Stone implements LiveStone {
  readonly position = new Vector3();
  readonly velocity = new Vector3();
  readonly turn = new Quaternion();
  readonly radius: number;
  s: number;
  d: number;
  speed = 0;
  moving = false;
  shown = false;
  resting = false;
  hits = 0;
  force = 0;
  rateS = 0;
  rateD = 0;
  hop = 0;

  private lift = 0;
  private climb = 0;
  private rolled = 0;
  private stride = STRIDE;
  private readonly length: number;

  constructor(
    readonly path: StonePath,
    private readonly salt: number,
  ) {
    this.radius = path.radius;
    this.s = path.startS;
    this.d = path.startD;
    this.length = Math.hypot(path.restS - path.startS, path.restD - path.startD);
    this.turn.setFromAxisAngle(axis.set(hash2(salt, 1, 3) - 0.5, hash2(salt, 2, 3) - 0.5, hash2(salt, 3, 3) - 0.5).normalize(), hash2(salt, 4, 3) * 6);
  }

  perch(course: Course): void {
    course.toWorld(this.s, this.d, this.position);
    this.position.y += this.radius * 0.86;
    this.lift = this.position.y;
    this.shown = true;
  }

  settle(course: Course): void {
    const { path } = this;
    this.s = path.restS;
    this.d = path.restD;
    this.lift = 0;
    this.climb = 0;
    this.hop = 0;
    this.speed = 0;
    this.rateS = 0;
    this.rateD = 0;
    this.moving = false;
    this.shown = true;
    this.resting = true;
    this.velocity.set(0, 0, 0);
    course.toWorld(this.s, this.d, this.position);
    this.position.y += this.radius * 0.86;
  }

  step(course: Course, time: number, dt: number): boolean {
    const { path } = this;
    const since = time - path.delay;
    if (since < 0 || this.resting) return false;

    if (since >= path.total) {
      this.settle(course);

      return true;
    }

    const fresh = !this.shown;
    const { rolling, peak, edge, total } = path;
    const slowing = total - rolling;
    const late = since - rolling;
    const travelled = late < 0 ? (peak * since * since) / (2 * rolling) : edge + peak * late - (peak * late * late) / (2 * slowing);
    this.speed = late < 0 ? (peak * since) / rolling : peak * (1 - late / slowing);

    const t = clamp(travelled / this.length, 0, 1);
    this.s = path.startS + (path.restS - path.startS) * t;
    this.d = path.startD + (path.restD - path.startD) * t;
    this.rateS = ((path.restS - path.startS) / this.length) * this.speed;
    this.rateD = ((path.restD - path.startD) / this.length) * this.speed;
    this.moving = true;
    this.shown = true;

    from.copy(this.position);
    course.toWorld(this.s, this.d, this.position);
    const ground = this.position.y + this.radius * 0.86;
    const landed = this.bounce(ground, dt, fresh);
    this.position.y = this.lift;
    this.hop = this.lift - ground;
    if (fresh) return landed;

    this.velocity.subVectors(this.position, from).divideScalar(dt);
    axis.crossVectors(UP, this.velocity);
    const pace = axis.length();

    if (pace > 1e-4) {
      spin.setFromAxisAngle(axis.divideScalar(pace), (pace * dt) / this.radius);
      this.turn.premultiply(spin);
    }

    return landed;
  }

  private bounce(ground: number, dt: number, fresh: boolean): boolean {
    if (fresh) {
      this.lift = ground;
      this.climb = 0;

      return false;
    }

    this.climb -= GRAVITY * dt;
    this.lift += this.climb * dt;
    if (this.lift > ground) return false;

    const fall = Math.max(0, -this.climb);
    this.lift = ground;
    this.climb = 0;
    this.rolled += this.speed * dt;
    if (fall < HARD_FALL && this.rolled < this.stride) return false;

    this.rolled = 0;
    this.hits++;
    this.stride = STRIDE * (0.6 + hash2(this.salt, this.hits, 7));
    this.force = fall + this.speed * 0.12;
    const kick = this.speed * (0.14 + 0.2 * hash2(this.salt, this.hits, 5)) * clamp(this.speed / 3, 0, 1);
    this.climb = Math.min(2.6, fall * 0.22 + kick);

    return true;
  }

  shift(dx: number, dy: number, dz: number): void {
    this.position.x += dx;
    this.position.y += dy;
    this.position.z += dz;
    this.lift += dy;
  }
}
