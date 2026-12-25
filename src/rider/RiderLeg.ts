import { Quaternion, Vector3 } from 'three';
import { clamp, damp, smoothstep } from '../core/math';
import { makeFrame, signedAngle, solveJoint } from './riderIk';
import type { RiderSkeleton } from './RiderSkeleton';
import { type RigSource, suffix, toSide } from './riderRigData';

const REACH_LIMIT = 0.992;
const ROLL_LIMIT = 1.5;
const SIDE = new Vector3(1, 0, 0);

const turnA = new Quaternion();
const pointA = new Vector3();
const pointB = new Vector3();

export class RiderLeg {
  readonly bindHip: Vector3;
  readonly bindAnkle: Vector3;
  readonly bindPole: Vector3;
  readonly hip: Vector3;
  readonly knee: Vector3;
  readonly ankle: Vector3;

  private readonly slots: Record<string, number> = {};
  private readonly bindToe: Vector3;
  private readonly bindNormal: Vector3;
  private readonly thighAxis: Vector3;
  private readonly thighFrame: Quaternion;
  private readonly shinFrame: Quaternion;
  private readonly thighLength: number;
  private readonly shinLength: number;
  private readonly thighTurn = new Quaternion();
  private readonly shinTurn = new Quaternion();
  private readonly footTurn = new Quaternion();
  private readonly normal = new Vector3();
  private readonly natural = new Vector3();
  private roll = 0;
  private rolled = false;

  constructor(rig: RigSource, readonly sign: number, private readonly bones: RiderSkeleton) {
    const side = (values: readonly number[]): Vector3 => toSide(values, sign < 0);
    const end = suffix(sign);

    for (const name of ['groin', 'thigh', 'knee', 'shin', 'foot', 'toe']) {
      this.slots[name] = bones.slot(name + end);
    }

    this.bindHip = side(rig.right.hip);
    this.bindAnkle = side(rig.right.ankle);
    this.bindToe = side(rig.right.toe);
    this.hip = this.bindHip.clone();
    this.knee = side(rig.right.knee);
    this.ankle = this.bindAnkle.clone();

    const line = new Vector3().subVectors(this.bindAnkle, this.bindHip).normalize();
    const offset = new Vector3().subVectors(this.knee, this.bindHip);
    this.bindPole = offset.clone().addScaledVector(line, -offset.dot(line)).normalize();
    this.bindNormal = new Vector3().crossVectors(line, this.bindPole).normalize();
    this.thighLength = this.bindHip.distanceTo(this.knee);
    this.shinLength = this.knee.distanceTo(this.bindAnkle);
    this.thighAxis = offset.clone().normalize();
    this.thighFrame = makeFrame(offset, this.bindNormal, new Quaternion()).invert();
    this.shinFrame = makeFrame(new Vector3().subVectors(this.bindAnkle, this.knee), this.bindNormal, new Quaternion()).invert();
  }

  ride(hips: Quaternion, hip: Vector3, ankle: Vector3, foot: Quaternion, toe: number, pole: Vector3): void {
    this.hip.copy(hip);
    this.ankle.copy(ankle);
    pointA.subVectors(this.ankle, this.hip);
    const limit = (this.thighLength + this.shinLength) * REACH_LIMIT;
    if (pointA.length() > limit) this.ankle.copy(this.hip).addScaledVector(pointA.normalize(), limit);

    solveJoint(this.hip, this.ankle, pole, this.thighLength, this.shinLength, this.knee);
    this.normal.subVectors(this.ankle, this.hip).cross(pole);
    this.footTurn.copy(foot);
    this.place(hips, toe);
  }

  fall(hips: Quaternion, hip: Vector3, knee: Vector3, foot: Vector3, dt: number): void {
    const toKnee = pointA.subVectors(knee, hip).normalize();
    this.hip.copy(hip);
    this.knee.copy(hip).addScaledVector(toKnee, this.thighLength);
    const toFoot = pointB.subVectors(foot, this.knee).normalize();
    this.ankle.copy(this.knee).addScaledVector(toFoot, this.shinLength);

    this.normal.crossVectors(toFoot, toKnee);
    const bend = smoothstep(0.1, 0.34, this.normal.length());
    const natural = this.natural.copy(this.thighAxis).applyQuaternion(hips);
    turnA.setFromUnitVectors(natural, toKnee);
    const rest = this.natural.copy(this.bindNormal).applyQuaternion(hips).applyQuaternion(turnA);
    const target = bend > 0 ? clamp(signedAngle(rest, this.normal, toKnee), -ROLL_LIMIT, ROLL_LIMIT) * bend : 0;
    this.roll = this.rolled ? damp(this.roll, target, 14, dt) : target;
    this.rolled = true;
    this.normal.copy(rest).applyAxisAngle(toKnee, this.roll);

    this.solveTurns();
    this.footTurn.setFromAxisAngle(SIDE, -0.52).premultiply(this.shinTurn);
    this.place(hips, 0.1);
  }

  bend(hips: Quaternion, hip: Vector3, toKnee: Vector3, toFoot: Vector3, across: Vector3, flex: number, toe: number): void {
    this.hip.copy(hip);
    this.knee.copy(hip).addScaledVector(toKnee, this.thighLength);
    this.ankle.copy(this.knee).addScaledVector(toFoot, this.shinLength);
    this.normal.copy(across);
    this.solveTurns();
    this.footTurn.setFromAxisAngle(SIDE, flex).premultiply(this.shinTurn);
    this.place(hips, toe);
  }

  get spans(): readonly [thigh: number, shin: number] {
    return [this.thighLength, this.shinLength];
  }

  private solveTurns(): void {
    makeFrame(pointA.subVectors(this.knee, this.hip), this.normal, this.thighTurn).multiply(this.thighFrame);
    makeFrame(pointA.subVectors(this.ankle, this.knee), this.normal, this.shinTurn).multiply(this.shinFrame);
  }

  private place(hips: Quaternion, toe: number): void {
    const { bones, slots } = this;
    this.solveTurns();
    bones.place(slots.groin, turnA.copy(hips).slerp(this.thighTurn, 0.5), this.hip);
    bones.place(slots.thigh, this.thighTurn, this.hip);
    bones.place(slots.knee, turnA.copy(this.thighTurn).slerp(this.shinTurn, 0.5), this.knee);
    bones.place(slots.shin, this.shinTurn, this.knee);
    bones.place(slots.foot, this.footTurn, this.ankle);
    pointA.subVectors(this.bindToe, this.bindAnkle).applyQuaternion(this.footTurn).add(this.ankle);
    bones.place(slots.toe, turnA.setFromAxisAngle(SIDE, toe).premultiply(this.footTurn), pointA);
  }

  settle(): void {
    this.rolled = false;
    this.roll = 0;
  }
}
