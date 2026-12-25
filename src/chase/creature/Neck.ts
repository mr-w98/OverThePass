import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { clamp, damp, lerp, smoothstep } from '../../core/math';
import { solveJoint, twistAngle } from '../../rider/riderIk';
import { Ch, type Pose } from './pose';
import type { Joint, Skeleton } from './Skeleton';

const Z = new Vector3(0, 0, 1);
const UP = new Vector3(0, 1, 0);
const SKULL = 0.1;
const WRUNG = 1.35;
const TURN = Math.PI * 2;
const EASING = 18;
const FASTEST = 44;
const EASY = 0.93;
const SPREAD = 0.92;
const BACKWARD = -0.17;
const CLOSEST = 0.34;

const from = new Vector3();
const axis = new Vector3();
const to = new Vector3();
const middle = new Vector3();
const pole = new Vector3();
const basis = new Matrix4();
const turn = new Quaternion();
const nod = new Euler();
const spare = new Quaternion();
const basisTurn = new Quaternion();
const last = new Quaternion();

export class Neck {
  readonly head: Joint;
  readonly at = new Vector3();
  readonly facing = new Quaternion();
  readonly pin = new Vector3();
  pinned = 0;

  private side = 1;
  private eased = 0;
  private known = false;
  private readonly shown = new Quaternion();
  private readonly low: Joint;
  private readonly high: Joint;
  private readonly lower: number;
  private readonly upper: number;

  constructor(skeleton: Skeleton) {
    this.low = skeleton.joint('neck1');
    this.high = skeleton.joint('neck2');
    this.head = skeleton.joint('head');
    this.lower = this.high.span.length();
    this.upper = this.head.span.length();
  }

  reset(): void {
    this.known = false;
    this.eased = 0;
    this.side = 1;
  }

  private lead(chest: Joint): void {
    const { low, at, lower, upper } = this;
    const reach = (lower + upper) * EASY;
    from.subVectors(at, low.point);
    const aside = Math.hypot(from.x, from.y);
    const most = reach * SPREAD;
    if (aside > most) from.multiplyScalar(most / aside);

    from.z = -Math.sqrt(Math.max(reach * reach - from.x * from.x - from.y * from.y, 0));
    this.hold(chest);
  }

  private hold(chest: Joint): void {
    const { low, at } = this;
    const away = from.length();
    axis.copy(UP).applyQuaternion(chest.facing);
    const along = from.dot(axis) / Math.max(away, 1e-5);

    if (along < BACKWARD) {
      from.addScaledVector(axis, -along * away);
      const rest = Math.max(from.length(), 1e-5);
      from.multiplyScalar((away * Math.sqrt(1 - BACKWARD * BACKWARD)) / rest).addScaledVector(axis, away * BACKWARD);
    }

    at.copy(low.point).add(from);
  }

  private lean(tilt: number, dt: number): number {
    const { low, at, facing } = this;
    axis.subVectors(at, low.point).normalize().applyQuaternion(spare.copy(facing).invert());
    const best = Math.atan2(-axis.x, axis.y);
    const room = lerp(Math.PI, WRUNG, smoothstep(0.3, 0.7, Math.hypot(axis.x, axis.y)));
    let off = tilt - best;
    off -= TURN * Math.round(off / TURN);
    if (off * this.side < 0 && Math.abs(off) > Math.PI * 0.5) off += TURN * this.side;
    else this.side = Math.sign(off) || 1;

    this.eased = damp(this.eased, clamp(off, -room, room) - off, EASING, dt);

    return tilt + this.eased;
  }

  solve(chest: Joint, pose: Pose, gaze: Vector3, carried: Vector3, dt: number): void {
    const { low, high, head, lower, upper, at, facing } = this;
    low.turn.identity();
    low.solve();
    at.set(pose[Ch.HeadR] + carried.x, pose[Ch.HeadU] + carried.y, -pose[Ch.HeadF]);
    this.lead(chest);
    const bound = pose[Ch.HeadBound];
    if (bound > 0) at.lerp(from.subVectors(head.rest, chest.rest).multiplyScalar(0.94).applyQuaternion(chest.facing).add(chest.point), bound);

    const crane = pose[Ch.Crane];

    if (crane > 0) {
      from.subVectors(gaze, low.point).normalize().multiplyScalar(0.15).add(low.point);
      from.y += 0.17;
      at.lerp(from, crane);
    }

    if (this.pinned > 0) at.lerp(this.pin, this.pinned);

    from.subVectors(at, low.point);
    const away = from.length();
    const reach = (lower + upper) * 0.985;
    if (away > reach) at.copy(low.point).addScaledVector(from, reach / away);
    if (away < reach * CLOSEST) at.copy(low.point).addScaledVector(from, (reach * CLOSEST) / Math.max(away, 1e-4));

    at.y = Math.max(at.y, SKULL);

    to.subVectors(gaze, at).normalize();
    basis.lookAt(from.set(0, 0, 0), to, UP);
    facing.setFromRotationMatrix(basis);
    facing.multiply(turn.setFromEuler(nod.set(-pose[Ch.HeadNod], pose[Ch.HeadTurn], 0)));
    facing.multiply(turn.setFromAxisAngle(Z, this.lean(pose[Ch.HeadTilt], dt)));
    if (bound > 0) facing.slerp(turn.setFromAxisAngle(Z, pose[Ch.HeadTilt] * 0.6).premultiply(chest.facing), bound);

    if (this.known) facing.copy(last.copy(this.shown).rotateTowards(facing, FASTEST * dt));

    this.shown.copy(facing);
    this.known = true;

    pole.subVectors(at, low.point).applyQuaternion(spare.copy(chest.facing).invert());
    pole.set(0, -pole.z, pole.y + 0.02).applyQuaternion(chest.facing);
    solveJoint(low.point, at, pole, lower, upper, middle);

    from.copy(high.span).normalize().applyQuaternion(chest.facing);
    turn.setFromUnitVectors(from, to.subVectors(middle, low.point).normalize()).multiply(chest.facing);
    const lowFacing = low.facing.copy(turn);
    from.copy(head.span).normalize().applyQuaternion(lowFacing);
    turn.setFromUnitVectors(from, to.subVectors(at, middle).normalize()).multiply(lowFacing);
    const twist = twistAngle(spare.copy(turn).invert().multiply(facing), UP);
    from.copy(high.span).normalize();
    low.face(spare.copy(lowFacing).multiply(basisTurn.setFromAxisAngle(from, twist * 0.28)));
    high.solve();
    from.copy(head.span).normalize();
    high.face(turn.multiply(basisTurn.setFromAxisAngle(from, twist * 0.68)));
    head.solve();
    head.face(facing);
  }
}
