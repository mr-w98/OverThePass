import { Quaternion, Vector3 } from 'three';
import { lerp } from '../../core/math';
import { makeFrame, solveJoint } from '../../rider/riderIk';
import type { Joint, Side, Skeleton } from './Skeleton';

const ACROSS = new Vector3(1, 0, 0);
const UP = new Vector3(0, 1, 0);
const ALONG = new Vector3(0, 0, 1);
const FORWARD = new Vector3(0, 0, -1);
const HANGING = makeFrame(new Vector3(0, -1, 0), FORWARD, new Quaternion()).invert();
const STRAIGHT = 0.992;
const STEEPEST = 1.5;
const HALVINGS = 7;
const CLEAR = 0.06;

const way = new Vector3();
const hinge = new Vector3();
const knee = new Vector3();
const line = new Vector3();
const aside = new Vector3();
const ankle = new Vector3();
const turn = new Quaternion();
const level = new Quaternion();

export class Leg {
  readonly thigh: Joint;
  readonly shin: Joint;
  readonly foot: Joint;
  readonly toes: Joint;
  readonly sign: number;
  readonly sole: number;
  readonly reach: number;

  readonly ball = new Vector3();
  readonly pole = new Vector3(0, 0, -1);
  out = 0.24;
  heel = 0;
  yaw = 0;
  roll = 0;
  bend = 0;
  loose = 0;
  planted = false;

  private readonly upper: number;
  private readonly lower: number;
  private readonly step = new Vector3();
  private readonly restThigh = new Quaternion();
  private readonly restShin = new Quaternion();
  private readonly footTurn = new Quaternion();

  constructor(skeleton: Skeleton, side: Side) {
    this.sign = side === 'L' ? -1 : 1;
    this.thigh = skeleton.joint(`thigh${side}`);
    this.shin = skeleton.joint(`shin${side}`);
    this.foot = skeleton.joint(`foot${side}`);
    this.toes = skeleton.joint(`toes${side}`);
    this.sole = this.toes.rest.y;
    this.upper = this.shin.span.length();
    this.lower = this.foot.span.length();
    this.step.subVectors(this.toes.rest, this.foot.rest);
    this.reach = this.upper + this.lower;

    way.subVectors(this.foot.rest, this.thigh.rest).normalize();
    hinge.crossVectors(FORWARD, way);
    makeFrame(this.shin.span, hinge, this.restThigh).invert();
    makeFrame(this.foot.span, hinge, this.restShin).invert();
  }

  private tilt(heel: number): Vector3 {
    this.footTurn.copy(level).multiply(turn.setFromAxisAngle(ACROSS, -heel));

    return ankle.copy(this.step).applyQuaternion(this.footTurn).negate().add(this.ball);
  }

  private face(): void {
    level.setFromAxisAngle(UP, this.yaw).multiply(turn.setFromAxisAngle(ALONG, this.roll));
    if (this.loose <= 0) return;

    way.subVectors(this.ball, this.thigh.point);
    line.copy(this.pole).addScaledVector(way, -this.pole.dot(way) / Math.max(way.lengthSq(), 1e-6));
    makeFrame(way, line, turn).multiply(HANGING);
    level.slerp(turn, this.loose);
  }

  short(out: Vector3): number {
    this.thigh.solve();
    this.face();
    const limit = this.reach * STRAIGHT;
    let heel = this.heel;
    let away = this.tilt(heel).distanceTo(this.thigh.point);

    if (away > limit && this.tilt(STEEPEST).distanceTo(this.thigh.point) < away) {
      let low = heel;
      let high = STEEPEST;

      for (let i = 0; i < HALVINGS; i++) {
        heel = (low + high) / 2;
        if (this.tilt(heel).distanceTo(this.thigh.point) > limit) low = heel;
        else high = heel;
      }

      heel = high;
      away = this.tilt(heel).distanceTo(this.thigh.point);
    }

    this.heel = heel;
    out.subVectors(this.tilt(heel), this.thigh.point);
    const spare = away - limit;
    if (spare <= 0) return 0;

    out.multiplyScalar(spare / away);

    return spare;
  }

  private clear(): void {
    if (knee.y >= CLEAR) return;

    aside.set(this.sign * 0.5, 1, -0.2);
    line.copy(this.pole).normalize();
    let low = 0;
    let high = 1;

    for (let i = 0; i < 5; i++) {
      const share = (low + high) / 2;
      this.pole.lerpVectors(line, aside, share);
      solveJoint(this.thigh.point, ankle, this.pole, this.upper, this.lower, knee);
      if (knee.y < CLEAR) low = share;
      else high = share;
    }

    this.pole.lerpVectors(line, aside, high);
    solveJoint(this.thigh.point, ankle, this.pole, this.upper, this.lower, knee);
  }

  solve(): void {
    const { thigh, shin, foot, toes, reach } = this;
    thigh.solve();
    this.face();
    this.tilt(this.heel);
    if (this.loose > 0) ankle.y = Math.max(ankle.y, lerp(-1, CLEAR, this.loose));

    way.subVectors(ankle, thigh.point);
    const away = way.length();
    if (away > reach * 0.9995) ankle.copy(thigh.point).addScaledVector(way, (reach * 0.9995) / away);

    way.subVectors(ankle, thigh.point).normalize();
    this.pole.set(this.out * this.sign, -way.z, way.y);
    solveJoint(thigh.point, ankle, this.pole, this.upper, this.lower, knee);
    this.clear();

    way.subVectors(ankle, thigh.point).normalize();
    hinge.crossVectors(this.pole, way);

    makeFrame(line.subVectors(knee, thigh.point), hinge, turn).multiply(this.restThigh);
    thigh.face(turn);
    shin.solve();
    makeFrame(line.subVectors(ankle, shin.point), hinge, turn).multiply(this.restShin);
    shin.face(turn);
    foot.solve();
    foot.face(this.footTurn);
    toes.solve();

    if (this.planted) {
      toes.face(turn.copy(level).multiply(this.footTurn.setFromAxisAngle(ACROSS, -this.bend)));
    } else {
      toes.turn.setFromAxisAngle(ACROSS, this.bend);
      toes.solve();
    }
  }
}
