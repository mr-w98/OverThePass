import { Vector3 } from 'three';
import { type Obstacle, ObstacleKind } from '../core/types';
import { createFrame } from '../road/course';
import type { Route } from '../road/route';
import { type ObstacleField, breakImpulse, kindOf, materialOf, obstacleHeight } from './ObstacleField';

export interface CrashObstacle {
  source: Obstacle;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  radius: number;
  top: number;
  height: number;
  friction: number;
  restitution: number;
  breaks: number;
  soft: boolean;
  ux: number;
  uz: number;
  halfLength: number;
  halfWidth: number;
  vx: number;
  vz: number;
}

export interface CrashTouch {
  depth: number;
  x: number;
  y: number;
  z: number;
}

const PIECE = 5;
const RIM = 0.25;

export class CrashObstacles {
  readonly list: CrashObstacle[] = [];
  private readonly found = new Set<Obstacle>();
  private readonly start = new Vector3();
  private readonly end = new Vector3();
  private readonly frame = createFrame();
  private readonly touch: CrashTouch = { depth: 0, x: 0, y: 0, z: 0 };
  private centerS = NaN;
  private centerD = 0;
  private version = -1;
  private moving = false;

  constructor(
    private readonly course: Route,
    private readonly field: ObstacleField,
    private readonly reach = 42,
    private readonly stride = 19,
  ) {}

  gather(s: number, d: number): void {
    this.centerS = s;
    this.centerD = d;
    this.version = this.field.version;
    this.list.length = 0;
    this.moving = false;

    for (const obstacle of this.field.collect(s, this.reach, this.found)) {
      const near = Math.min(obstacle.d, obstacle.endD ?? obstacle.d) - d;
      const far = d - Math.max(obstacle.d, obstacle.endD ?? obstacle.d);
      const size = obstacle.radius + (obstacle.box ? Math.hypot(obstacle.box.halfLength, obstacle.box.halfWidth) : 0);
      if (Math.max(near, far) > this.reach + size) continue;

      if (obstacle.motion) this.moving = true;

      if (obstacle.box) {
        this.addBox(obstacle);
      } else {
        this.addSpan(obstacle);
      }
    }
  }

  private addBox(obstacle: Obstacle): void {
    const { halfLength, halfWidth, turn } = obstacle.box!;
    const { friction, restitution } = materialOf(obstacle);
    const { yaw } = this.course.frameAt(obstacle.s);
    this.course.toWorld(obstacle.s, obstacle.d, this.start);
    const { x, y, z } = this.start;
    const height = obstacleHeight(obstacle);

    this.list.push({
      source: obstacle,
      ax: x,
      az: z,
      bx: x,
      bz: z,
      radius: obstacle.radius,
      top: y + height,
      height,
      friction,
      restitution,
      breaks: breakImpulse(obstacle),
      soft: kindOf(obstacle) === ObstacleKind.Soft,
      ux: -Math.sin(yaw) * Math.cos(turn) - Math.cos(yaw) * Math.sin(turn),
      uz: -Math.cos(yaw) * Math.cos(turn) + Math.sin(yaw) * Math.sin(turn),
      halfLength,
      halfWidth,
      vx: 0,
      vz: 0,
    });
  }

  private addSpan(obstacle: Obstacle): void {
    const spanS = (obstacle.endS ?? obstacle.s) - obstacle.s;
    const spanD = (obstacle.endD ?? obstacle.d) - obstacle.d;
    const pieces = Math.max(1, Math.ceil(Math.hypot(spanS, spanD) / PIECE));
    const { friction, restitution } = materialOf(obstacle);
    const height = obstacleHeight(obstacle);

    for (let i = 0; i < pieces; i++) {
      this.course.toWorld(obstacle.s + (spanS * i) / pieces, obstacle.d + (spanD * i) / pieces, this.start);
      this.course.toWorld(obstacle.s + (spanS * (i + 1)) / pieces, obstacle.d + (spanD * (i + 1)) / pieces, this.end);
      this.list.push({
        source: obstacle,
        ax: this.start.x,
        az: this.start.z,
        bx: this.end.x,
        bz: this.end.z,
        radius: obstacle.radius,
        top: Math.max(this.start.y, this.end.y) + height,
        height,
        friction,
        restitution,
        breaks: breakImpulse(obstacle),
        soft: kindOf(obstacle) === ObstacleKind.Soft,
        ux: 1,
        uz: 0,
        halfLength: 0,
        halfWidth: 0,
        vx: 0,
        vz: 0,
      });
    }
  }

  follow(s: number, d: number): void {
    if (this.version !== this.field.version || !(Math.abs(s - this.centerS) < this.stride) || Math.abs(d - this.centerD) > this.stride) this.gather(s, d);
    if (this.moving) this.carry();
  }

  private carry(): void {
    for (const item of this.list) {
      const { source } = item;
      if (!source.motion) continue;

      const { yaw, kappa } = this.course.frameAt(source.s, this.frame);
      const { x, y, z } = this.course.toWorld(source.s, source.d, this.start);
      const along = source.motion.s * (1 - source.d * kappa);
      item.ax = x;
      item.bx = x;
      item.az = z;
      item.bz = z;
      item.top = y + obstacleHeight(source);
      item.vx = -Math.sin(yaw) * along - Math.cos(yaw) * source.motion.d;
      item.vz = -Math.cos(yaw) * along + Math.sin(yaw) * source.motion.d;
    }
  }

  drop(obstacle: Obstacle): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      if (this.list[i].source === obstacle) this.list.splice(i, 1);
    }
  }

  shift(dx: number, dy: number, dz: number): void {
    for (const item of this.list) {
      item.ax += dx;
      item.bx += dx;
      item.az += dz;
      item.bz += dz;
      item.top += dy;
    }
  }

  far(item: CrashObstacle, x: number, z: number, reach: number): boolean {
    const limit = item.radius + reach + Math.hypot(item.halfLength, item.halfWidth);
    const nearX = Math.max(Math.min(item.ax, item.bx) - x, x - Math.max(item.ax, item.bx), 0);
    const nearZ = Math.max(Math.min(item.az, item.bz) - z, z - Math.max(item.az, item.bz), 0);

    return nearX > limit || nearZ > limit;
  }

  probe(item: CrashObstacle, x: number, y: number, z: number, reach: number, moveX = 0, moveZ = 0, climbs = true): CrashTouch | null {
    const above = y - reach - item.top;

    if (above > 0) return null;

    const touch = item.halfLength > 0 ? this.probeBox(item, x, z, reach, moveX, moveZ) : this.probeSpan(item, x, z, reach, moveX, moveZ);

    if (!touch) return null;

    if (climbs && -above < touch.depth && y > item.top - RIM) {
      touch.depth = -above;
      touch.x = 0;
      touch.y = 1;
      touch.z = 0;
    }

    return touch;
  }

  private probeSpan(item: CrashObstacle, x: number, z: number, reach: number, moveX: number, moveZ: number): CrashTouch | null {
    const spanX = item.bx - item.ax;
    const spanZ = item.bz - item.az;
    const span = spanX * spanX + spanZ * spanZ;
    const along = span > 1e-6 ? Math.min(1, Math.max(0, ((x - item.ax) * spanX + (z - item.az) * spanZ) / span)) : 0;
    const awayX = x - item.ax - spanX * along;
    const awayZ = z - item.az - spanZ * along;
    const limit = item.radius + reach;
    const squared = awayX * awayX + awayZ * awayZ;

    if (squared >= limit * limit) return null;

    const distance = Math.sqrt(squared);
    const { touch } = this;
    const oldX = awayX - moveX;
    const oldZ = awayZ - moveZ;
    const old = Math.hypot(oldX, oldZ);
    touch.y = 0;

    if (old > 1e-4 && (distance < 1e-4 || oldX * awayX + oldZ * awayZ < 0)) {
      touch.x = oldX / old;
      touch.z = oldZ / old;
      touch.depth = limit - (awayX * touch.x + awayZ * touch.z);

      return touch;
    }

    touch.x = distance > 1e-4 ? awayX / distance : 1;
    touch.z = distance > 1e-4 ? awayZ / distance : 0;
    touch.depth = limit - distance;

    return touch;
  }

  private probeBox(item: CrashObstacle, x: number, z: number, reach: number, moveX: number, moveZ: number): CrashTouch | null {
    const { ux, uz, halfLength, halfWidth } = item;
    const dx = x - item.ax;
    const dz = z - item.az;
    const along = dx * ux + dz * uz;
    const across = dz * ux - dx * uz;
    const limit = item.radius + reach;
    const outLong = Math.abs(along) - halfLength;
    const outWide = Math.abs(across) - halfWidth;

    if (outLong >= limit || outWide >= limit) return null;

    const { touch } = this;
    let nl = 0;
    let nw = 0;

    if (outLong > 0 || outWide > 0) {
      const gapLong = Math.max(0, outLong);
      const gapWide = Math.max(0, outWide);
      const distance = Math.hypot(gapLong, gapWide);

      if (distance >= limit) return null;

      nl = (gapLong / distance) * Math.sign(along);
      nw = (gapWide / distance) * Math.sign(across);
      touch.depth = limit - distance;
    } else {
      const oldLong = along - (moveX * ux + moveZ * uz);
      const oldWide = across - (moveZ * ux - moveX * uz);
      const cameLong = Math.abs(oldLong) > halfLength;
      const cameWide = Math.abs(oldWide) > halfWidth;
      const long = cameLong !== cameWide ? cameLong : outLong > outWide;

      if (long) {
        nl = Math.sign(cameLong ? oldLong : along) || 1;
        touch.depth = limit + halfLength - along * nl;
      } else {
        nw = Math.sign(cameWide ? oldWide : across) || 1;
        touch.depth = limit + halfWidth - across * nw;
      }
    }

    touch.x = nl * ux - nw * uz;
    touch.y = 0;
    touch.z = nl * uz + nw * ux;

    return touch;
  }
}
