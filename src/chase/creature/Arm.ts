import { Quaternion, Vector3 } from 'three';
import { clamp, saturate } from '../../core/math';
import { makeFrame, solveJoint, twistAngle } from '../../rider/riderIk';
import { DIGITS, type Joint, type Side, type Skeleton } from './Skeleton';

export type Grasp = readonly (readonly [base: number, middle: number, tip: number, spread: number])[];

export interface Surface {
  gap(point: Vector3): number;
}

const STRAIGHT = 0.992;
const BENT = 0.03;
const CLEAR = 0.045;

const from = new Vector3();
const to = new Vector3();
const hinge = new Vector3();
const elbow = new Vector3();
const wrist = new Vector3();
const tipAt = new Vector3();
const frameA = new Quaternion();
const frameB = new Quaternion();
const bendTurn = new Quaternion();
const spreadTurn = new Quaternion();

interface Finger {
  joints: readonly [Joint, Joint, Joint];
  curl: Vector3;
  end: Vector3;
}

export class Arm {
  readonly clavicle: Joint;
  readonly upper: Joint;
  readonly fore: Joint;
  readonly hand: Joint;
  readonly sign: number;
  readonly reach: number;
  readonly palmRest = new Vector3();
  readonly knuckleRest = new Vector3();
  readonly along = new Vector3();
  readonly inward = new Vector3();

  readonly palm = new Vector3();
  readonly facing = new Quaternion();
  readonly pole = new Vector3(0, 0, 1);
  readonly fingers = new Float32Array(DIGITS.length * 4);
  twistShare = 0.62;

  private readonly digits: readonly Finger[];
  private readonly spreadAxis = new Vector3();
  private readonly restUpper = new Quaternion();
  private readonly restFore = new Quaternion();
  private readonly restHand = new Quaternion();
  private readonly foreAxis = new Vector3();
  private readonly upperLength: number;
  private readonly foreLength: number;

  constructor(skeleton: Skeleton, side: Side) {
    const joint = (name: string): Joint => skeleton.joint(name + side);
    this.sign = side === 'L' ? -1 : 1;
    this.clavicle = joint('clavi');
    this.upper = joint('upper');
    this.fore = joint('fore');
    this.hand = joint('hand');
    this.upperLength = this.fore.span.length();
    this.foreLength = this.hand.span.length();
    this.reach = this.upperLength + this.foreLength;

    for (const name of DIGITS.slice(1)) {
      this.knuckleRest.add(joint(`${name}1`).rest);
    }

    this.knuckleRest.multiplyScalar(0.25);
    this.along.subVectors(joint('middle1').rest, this.hand.rest).normalize();
    const across = new Vector3().subVectors(joint('index1').rest, joint('little1').rest).normalize();
    this.inward.crossVectors(this.along, across).normalize();
    to.set(0, 0, 0);

    for (const name of DIGITS.slice(1)) {
      from.subVectors(skeleton.end(`${name}3${side}`), joint(`${name}1`).rest);
      to.add(from.addScaledVector(this.along, -from.dot(this.along)));
    }

    if (Math.abs(to.dot(this.inward)) > 0.004) this.inward.multiplyScalar(Math.sign(to.dot(this.inward)));
    else if (this.inward.x * this.sign > 0) this.inward.negate();

    this.palmRest.lerpVectors(this.hand.rest, this.knuckleRest, 0.62).addScaledVector(this.inward, 0.016);
    this.knuckleRest.addScaledVector(this.inward, 0.012);
    this.spreadAxis.copy(this.inward).multiplyScalar(Math.sign(from.crossVectors(this.inward, this.along).dot(across)) || 1);

    this.digits = DIGITS.map((name, i) => {
      const joints = [joint(`${name}1`), joint(`${name}2`), joint(`${name}3`)] as const;
      const end = skeleton.end(`${name}3${side}`);
      const line = new Vector3().subVectors(end, joints[0].rest).normalize();
      const press = i === 0 ? new Vector3().copy(this.inward).multiplyScalar(0.64).addScaledVector(across, -0.76) : this.inward;

      return { joints, curl: new Vector3().crossVectors(line, press).normalize(), end };
    });

    from.subVectors(this.hand.rest, this.upper.rest).normalize();
    to.subVectors(this.fore.rest, this.upper.rest);
    this.pole.copy(to).addScaledVector(from, -to.dot(from));
    if (this.pole.length() < BENT) this.pole.set(0, 0, 1).addScaledVector(from, -from.z);

    this.pole.normalize();
    hinge.crossVectors(this.pole, from);
    makeFrame(to, hinge, this.restUpper).invert();
    this.foreAxis.subVectors(this.hand.rest, this.fore.rest).normalize();
    makeFrame(this.foreAxis, hinge, this.restFore).invert();
    makeFrame(this.along, this.inward, this.restHand).invert();
    this.palm.copy(this.palmRest);
  }

  orient(along: Vector3, inward: Vector3, out: Quaternion): Quaternion {
    return makeFrame(along, inward, out).multiply(this.restHand);
  }

  shrug(raise: number, thrust: number): void {
    bendTurn.setFromAxisAngle(from.set(0, 0, 1), raise * this.sign);
    this.clavicle.turn.setFromAxisAngle(from.set(0, 1, 0), thrust * this.sign).multiply(bendTurn);
  }

  settle(): void {
    this.clavicle.solve();
    this.upper.turn.identity();
    this.upper.solve();
  }

  private root(out: Vector3): Vector3 {
    return out.subVectors(this.hand.rest, this.palmRest).applyQuaternion(this.facing).add(this.palm);
  }

  short(out: Vector3): number {
    this.settle();
    out.subVectors(this.root(wrist), this.upper.point);
    const away = out.length();
    const spare = away - this.reach * STRAIGHT;
    if (spare <= 0) return 0;

    out.multiplyScalar(spare / away);

    return spare;
  }

  private raise(): void {
    from.copy(this.pole).normalize();
    to.set(this.sign * 0.35, 1, 0.1);
    let low = 0;
    let high = 1;

    for (let i = 0; i < 6; i++) {
      const share = i === 0 ? 1 : (low + high) / 2;
      this.pole.lerpVectors(from, to, share);
      solveJoint(this.upper.point, wrist, this.pole, this.upperLength, this.foreLength, elbow);
      if (elbow.y < CLEAR) low = share;
      else high = share;
    }

    this.pole.lerpVectors(from, to, high);
    solveJoint(this.upper.point, wrist, this.pole, this.upperLength, this.foreLength, elbow);
  }

  solve(): void {
    const { upper, fore, hand, reach } = this;
    this.settle();
    this.root(wrist);
    from.subVectors(wrist, upper.point);
    const away = from.length();
    if (away > reach * 0.9995) wrist.copy(upper.point).addScaledVector(from, (reach * 0.9995) / away);

    solveJoint(upper.point, wrist, this.pole, this.upperLength, this.foreLength, elbow);

    if (elbow.y < CLEAR) this.raise();

    from.subVectors(wrist, upper.point).normalize();
    hinge.crossVectors(this.pole, from);

    makeFrame(to.subVectors(elbow, upper.point), hinge, frameA).multiply(this.restUpper);
    upper.face(frameA);
    fore.solve();

    makeFrame(to.subVectors(wrist, fore.point), hinge, frameA).multiply(this.restFore);
    frameB.copy(frameA).invert().multiply(this.facing);
    frameA.multiply(frameB.setFromAxisAngle(this.foreAxis, clamp(twistAngle(frameB, this.foreAxis) * this.twistShare, -2, 2)));
    fore.face(frameA);
    hand.solve();
    hand.face(this.facing);
    this.curl();
  }

  curl(): void {
    this.digits.forEach(({ joints, curl }, i) => {
      const at = i * 4;
      spreadTurn.setFromAxisAngle(this.spreadAxis, this.fingers[at + 3]);

      joints.forEach((joint, k) => {
        joint.turn.setFromAxisAngle(curl, this.fingers[at + k]);
        if (k === 0) joint.turn.premultiply(spreadTurn);
        joint.solve();
      });
    });
  }

  shape(grasp: Grasp, share: number): void {
    const { fingers } = this;
    const mix = saturate(share);

    grasp.forEach((digit, i) => {
      for (let k = 0; k < 4; k++) {
        fingers[i * 4 + k] += (digit[k] - fingers[i * 4 + k]) * mix;
      }
    });
  }

  wrap(surface: Surface, share: number, limits: readonly [base: number, middle: number, tip: number]): void {
    const mix = saturate(share);
    if (mix <= 0) return;

    this.digits.forEach(({ joints, curl, end }, i) => {
      joints.forEach((joint, k) => {
        const next = joints[k + 1];
        const slot = i * 4 + k;
        let low = k === 0 ? -0.5 : -0.05;
        let high = limits[k];

        const bend = (angle: number): void => {
          joint.turn.setFromAxisAngle(curl, angle);
          if (k === 0) joint.turn.premultiply(spreadTurn.setFromAxisAngle(this.spreadAxis, this.fingers[i * 4 + 3]));
          joint.solve();
        };

        for (let n = 0; n < 8; n++) {
          const angle = (low + high) / 2;
          bend(angle);

          if (next) {
            next.solve();
            tipAt.copy(next.point);
          } else {
            joint.carry(end, tipAt);
          }

          const gap = Math.min(surface.gap(tipAt), surface.gap(tipAt.add(joint.point).multiplyScalar(0.5)));
          if (gap > 0) low = angle;
          else high = angle;
        }

        this.fingers[slot] += (low - this.fingers[slot]) * mix;
        bend(this.fingers[slot]);
      });
    });
  }
}

export const HANDS = {
  limp: [[0.1, 0.12, 0.1, 0], [0.08, 0.16, 0.12, -0.02], [0.14, 0.2, 0.16, 0], [0.2, 0.24, 0.2, 0.02], [0.24, 0.28, 0.22, 0.05]],
  slap: [[-0.3, -0.05, 0.05, 0.5], [-0.12, 0.04, 0.12, 0.26], [-0.12, 0.05, 0.14, 0.06], [-0.12, 0.05, 0.14, -0.14], [-0.1, 0.04, 0.12, -0.36]],
  rake: [[0.1, 0.3, 0.35, 0.3], [0.1, 0.62, 0.6, 0.16], [0.12, 0.68, 0.62, 0.04], [0.14, 0.68, 0.62, -0.1], [0.16, 0.62, 0.6, -0.24]],
  open: [[-0.42, -0.2, -0.14, 0.44], [-0.42, -0.12, 0.02, 0.26], [-0.46, -0.14, 0.02, 0.06], [-0.44, -0.14, 0.02, -0.16], [-0.38, -0.12, 0.02, -0.38]],
  splay: [[-0.3, 0, 0.1, 0.62], [-0.2, 0.12, 0.2, 0.3], [-0.24, 0.14, 0.2, 0.07], [-0.22, 0.14, 0.2, -0.18], [-0.12, 0.12, 0.2, -0.44]],
  claw: [[-0.22, 0.2, 0.34, 0.36], [-0.26, 0.42, 0.42, 0.18], [-0.28, 0.46, 0.44, 0.04], [-0.24, 0.46, 0.44, -0.11], [-0.16, 0.42, 0.42, -0.26]],
  wrap: [[0.38, 0.4, 0.34, 0], [0.62, 0.86, 0.62, 0.02], [0.66, 0.9, 0.66, 0], [0.68, 0.92, 0.68, -0.02], [0.72, 0.92, 0.7, -0.05]],
  fist: [[0.55, 0.6, 0.6, 0.05], [1.1, 1.35, 0.9, 0.06], [1.15, 1.4, 0.92, 0], [1.18, 1.4, 0.94, -0.05], [1.15, 1.35, 0.92, -0.12]],
  tucked: [[0.2, 0.3, 0.3, 0.1], [0.5, 0.7, 0.5, 0.06], [0.62, 0.86, 0.6, 0.01], [0.74, 0.96, 0.66, -0.05], [0.8, 1, 0.7, -0.12]],
} as const satisfies Record<string, Grasp>;
