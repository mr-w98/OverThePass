import { type Matrix4, Quaternion, Vector3 } from 'three';
import { damp, saturate, smoothstep } from '../../core/math';
import { Attack, type HuntState, Phase } from '../hunt/types';
import type { Arm, Surface } from './Arm';
import { Track } from './cycle';

const HALF_WIDE = 0.062;
const HALF_DEEP = 0.041;
const FLESH = 0.009;
const CLOSING = 24;
const YANK = 0.26;
const DRAWN = 0.55;
const THROWN = 0.9;
const WHIP = new Track([[0, 0], [0.3, -0.13], [0.52, -0.1], [0.78, 0.36], [1, 1]], 1, true);

const spot = new Vector3();
const along = new Vector3();
const inward = new Vector3();
const forearm = new Vector3();
const facing = new Quaternion();
const turned = new Quaternion();

export class PostGrip implements Surface {
  held = 0;
  swing = 0;
  readonly lag = new Vector3();
  readonly hand = new Vector3();
  readonly center = new Vector3();
  readonly turn = new Quaternion();

  private readonly drawn = new Vector3();
  private readonly slung = new Quaternion();
  private readonly upright = new Quaternion();
  private age = 0;
  private readonly back = new Quaternion();
  private readonly toRoot = new Quaternion();
  private id = -1;
  private wide = 1;
  private deep = 1;

  reset(): void {
    this.held = 0;
    this.id = -1;
  }

  follow(hunt: Readonly<HuntState>, toRoot: Matrix4, dt: number): void {
    const { missile } = hunt;
    this.lag.set(0, 0, 0);

    if (!missile.held) {
      this.held = 0;
      this.id = -1;

      return;
    }

    this.toRoot.setFromRotationMatrix(toRoot);

    if (this.held <= 0) {
      this.age = 0;
      this.upright.copy(this.toRoot);
    }

    this.age += dt;
    this.held = damp(this.held, 1, CLOSING, dt);
    this.turn.multiplyQuaternions(this.toRoot, missile.quaternion);
    this.hand.copy(hunt.hand).applyMatrix4(toRoot);
    const reach = missile.position.distanceTo(hunt.hand);

    if (hunt.phase === Phase.Striking && hunt.attack === Attack.Throw) {
      this.sling();
    } else {
      this.swing = 0;
      this.turn.slerp(this.upright, 1 - smoothstep(0, YANK, this.age));
      this.drawn.copy(this.hand);
      this.slung.copy(this.turn);
    }

    this.center.set(0, reach, 0).applyQuaternion(this.turn).add(this.hand);
    this.back.copy(this.turn).invert();
  }

  private sling(): void {
    const raised = saturate((DRAWN - this.hand.z) / THROWN);
    this.swing = 0.5 - Math.sin(Math.asin(1 - 2 * raised) / 3);
    const share = WHIP.sample(this.swing) / Math.max(raised, 0.02);
    this.hand.lerpVectors(this.drawn, this.hand, share);
    turned.copy(this.turn);
    this.turn.slerpQuaternions(this.slung, turned, saturate(share));
  }

  take(arm: Arm, id: number, palmWay: Vector3): void {
    if (this.held <= 0) return;

    if (this.id !== id) {
      this.id = id;
      forearm.subVectors(arm.palm, arm.upper.point);
      along.set(1, 0, 0).applyQuaternion(this.turn);
      inward.set(0, 0, 1).applyQuaternion(this.turn);
      this.wide = along.dot(forearm) >= 0 ? 1 : -1;
      this.deep = inward.dot(palmWay) >= 0 ? 1 : -1;
    }

    along.set(this.wide, 0, 0).applyQuaternion(this.turn);
    inward.set(0, 0, this.deep).applyQuaternion(this.turn);
    arm.orient(along, inward, facing);
    arm.facing.slerp(facing, this.held);
    arm.palm.addScaledVector(inward, -HALF_DEEP * this.held).addScaledVector(along, -HALF_WIDE * 0.35 * this.held);
  }

  place(world: Matrix4, position: Vector3, quaternion: Quaternion): void {
    position.copy(this.center).add(this.lag).applyMatrix4(world);
    quaternion.setFromRotationMatrix(world).multiply(this.turn);
  }

  gap(point: Vector3): number {
    spot.subVectors(point, this.center).sub(this.lag).applyQuaternion(this.back);
    const x = Math.abs(spot.x) - HALF_WIDE;
    const z = Math.abs(spot.z) - HALF_DEEP;

    return Math.hypot(Math.max(x, 0), Math.max(z, 0)) + Math.min(Math.max(x, z), 0) - FLESH;
  }
}
