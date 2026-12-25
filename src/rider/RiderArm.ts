import { Matrix4, type Object3D, Quaternion, Vector3 } from 'three';
import { BIKE, LEVER } from '../bike/dimensions';
import { clamp, damp, lerp, saturate, smoothstep, wrapAngle } from '../core/math';
import { FLEX_COUNT, WRIST_FLEX } from './gloveFolds';
import { makeFrame, signedAngle, solveJoint, twistAngle } from './riderIk';
import type { RiderSkeleton } from './RiderSkeleton';
import { type RigSource, suffix, toSide } from './riderRigData';

type Turns = [number, number, number];

interface Finger {
  slot: number;
  digit: number;
  splay: number;
  joints: Vector3[];
  bones: number[];
  contact: Vector3;
  lever: [number, number];
  lengths: Turns;
  held: Turns;
  open: Turns;
  wrapped: Turns;
}

interface Reach {
  radius: number;
  pitch: [number, number];
  along: [number, number];
  hover: number;
  crossing: readonly [Turns, Turns];
  rolled: readonly [Turns, Turns];
  passing: readonly [number, number];
  give: number;
}

export interface FingerPose {
  readonly cover: number;
  readonly touch: number;
}

export interface FreeArm {
  readonly shoulder: Vector3;
  readonly wrist: Vector3;
  readonly hand: Quaternion;
  readonly pole: Vector3;
  readonly fingers: Float32Array;
  readonly loose: Float32Array;
  share: number;
}

export type GripSense = (point: Vector3, digit: number) => number;

export interface ArmPose {
  throttle: number;
  pull: number;
  fingers: readonly [FingerPose, FingerPose];
  tension: number;
  loosen: number;
  flex: number;
}

const DEGREE = Math.PI / 180;
const REACH_LIMIT = 0.985;
const WRAP_RADII: Turns = [0.0282, 0.0269, 0.0246];
const REACHES: Reach[] = [
  {
    radius: 0.0068,
    pitch: [34 * DEGREE, 54 * DEGREE],
    along: [0.017, 0.013],
    hover: 0.0042,
    crossing: [
      [-8 * DEGREE, 29 * DEGREE, 82 * DEGREE],
      [-17 * DEGREE, 5 * DEGREE, 57 * DEGREE],
    ],
    rolled: [
      [29 * DEGREE, 64 * DEGREE, 88 * DEGREE],
      [28 * DEGREE, 50 * DEGREE, 60 * DEGREE],
    ],
    passing: [0.37, 0.65],
    give: 0.0066,
  },
  {
    radius: 0.0084,
    pitch: [46 * DEGREE, 68 * DEGREE],
    along: [0.013, 0.01],
    hover: 0.0056,
    crossing: [
      [-23 * DEGREE, 52 * DEGREE, 103 * DEGREE],
      [-35 * DEGREE, 20 * DEGREE, 72 * DEGREE],
    ],
    rolled: [
      [29 * DEGREE, 78 * DEGREE, 130 * DEGREE],
      [13 * DEGREE, 34 * DEGREE, 85 * DEGREE],
    ],
    passing: [0.34, 0.61],
    give: 0.0082,
  },
];
const EASED: Turns[] = [
  [-5 * DEGREE, -10 * DEGREE, -7 * DEGREE],
  [-2 * DEGREE, -5 * DEGREE, -4 * DEGREE],
];
const EASING = 2.2 * DEGREE;
const CHECKS = [0, 0.35, 0.7, 1];
const FORESEEN = 0.011;
const WIDER = 1.3;
const CLEAR = -0.7;
const REST: FingerPose = { cover: 1, touch: 1 };
const RELAXED: Turns[] = [
  [0.22, 0.62, 0.9],
  [0.32, 0.78, 1.08],
  [0.38, 0.9, 1.2],
  [0.42, 0.94, 1.22],
];
const SPLAY: Record<number, [left: number, right: number]> = {
  2: [1.2 * DEGREE, -1.3 * DEGREE],
  3: [-2.4 * DEGREE, 0.4 * DEGREE],
};
const LEFT_PITCH = -0.07;
const ROLL_LIMIT = 1.9;
const WRIST_GAIN = 2.6;
const POLE = new Vector3(0.85, -0.5, 0.2);

const ONE = new Vector3(1, 1, 1);
const matrixA = new Matrix4();
const matrixB = new Matrix4();
const matrixC = new Matrix4();
const turnA = new Quaternion();
const turnB = new Quaternion();
const turnC = new Quaternion();
const pointA = new Vector3();
const pointB = new Vector3();
const pointC = new Vector3();
const scale = new Vector3();
const turns: Turns = [0, 0, 0];

const gripBind = (sign: number): Matrix4 => {
  const outward = new Vector3(BIKE.gripAxis.x * sign, BIKE.gripAxis.y, BIKE.gripAxis.z);
  const up = new Vector3(0, 1, 0).addScaledVector(outward, -outward.y).normalize();
  const third = new Vector3().crossVectors(outward, up);

  return new Matrix4()
    .makeBasis(outward, up, third)
    .setPosition(BIKE.gripCenter.x * sign, BIKE.gripCenter.y, BIKE.gripCenter.z);
};

const rigid = (source: Matrix4, out: Matrix4): Matrix4 => {
  source.decompose(pointA, turnA, scale);

  return out.compose(pointA, turnA, ONE);
};

const glide = (from: number, to: number, leaving: number, arriving: number, span: number, t: number): number => {
  const t2 = t * t;
  const t3 = t2 * t;

  return (2 * t3 - 3 * t2 + 1) * from + (t3 - 2 * t2 + t) * span * leaving + (3 * t2 - 2 * t3) * to + (t3 - t2) * span * arriving;
};

export class RiderArm {
  readonly bindShoulder: Vector3;
  readonly bindElbow: Vector3;
  readonly bindWrist: Vector3;
  readonly shoulder: Vector3;
  readonly elbow: Vector3;
  readonly wrist: Vector3;
  readonly pole: Vector3;
  readonly upperLength: number;
  readonly foreLength: number;
  readonly flexes = new Float32Array(FLEX_COUNT);
  readonly gripAt = new Vector3();
  readonly gripAxis = new Vector3();
  readonly bladeFrom = new Vector3();
  readonly bladeSpan = new Vector3();
  readonly bladeSag = new Vector3();
  readonly bladeUp = new Vector3();
  gripPress = 0;
  leverPress = 0;
  leverBend = 0;

  private readonly slots: Record<string, number> = {};
  private readonly axis: Vector3;
  private readonly upperAxis: Vector3;
  private readonly bindNormal: Vector3;
  private readonly thumbward: Vector3;
  private readonly forward: Vector3;
  readonly bindDorsal: Vector3;
  private readonly dorsal: Vector3;
  private readonly flex: Vector3;
  private readonly upperFrame: Quaternion;
  private readonly foreFrame: Quaternion;
  private readonly gripInverse: Matrix4;
  private readonly gripCenter: Vector3;
  private readonly leverUp: Vector3;
  private readonly leverPivot: Vector3;
  private readonly bladePoints: Vector3[];
  private readonly leverBind = new Matrix4();
  private readonly leverFingers: Finger[];
  private readonly wrapFingers: Finger[];
  private readonly thumb: Finger;
  private readonly digits: readonly Finger[];
  private readonly grip = new Matrix4();
  private readonly hand = new Matrix4();
  private readonly handInverse = new Matrix4();
  readonly handTurn = new Quaternion();
  private readonly upperTurn = new Quaternion();
  readonly foreTurn = new Quaternion();
  private readonly normal = new Vector3();
  private readonly live = new Vector3();
  private lever: Object3D | null = null;
  private twist = 0;
  private pull = 0;
  private fingers: readonly [FingerPose, FingerPose] = [REST, REST];
  private tension = 0.5;
  private loosen = 0;
  private opened = 0;
  private roll = 0;
  private rolled = false;
  private readonly bent = new Float32Array(15);

  constructor(rig: RigSource, readonly sign: number, private readonly bones: RiderSkeleton) {
    const side = (values: readonly number[]): Vector3 => toSide(values, sign > 0);
    const end = suffix(sign);

    for (const name of bones.names) {
      if (name.endsWith(end)) this.slots[name.slice(0, -2)] = bones.slot(name);
    }

    this.bindShoulder = side(rig.left.shoulder);
    this.bindElbow = side(rig.left.elbow);
    this.bindWrist = side(rig.left.wrist);
    this.shoulder = this.bindShoulder.clone();
    this.elbow = this.bindElbow.clone();
    this.wrist = this.bindWrist.clone();
    this.pole = new Vector3(POLE.x * sign, POLE.y, POLE.z).normalize();
    this.thumbward = side(rig.left.thumbward);
    this.forward = side(rig.left.forward);
    this.dorsal = side(rig.left.dorsal);
    this.bindDorsal = this.dorsal;
    this.flex = new Vector3().crossVectors(this.forward, this.dorsal).negate();

    const grip = gripBind(sign);
    this.gripInverse = grip.clone().invert();
    this.gripCenter = new Vector3().setFromMatrixPosition(grip);
    this.upperLength = this.bindShoulder.distanceTo(this.bindElbow);
    this.foreLength = this.bindElbow.distanceTo(this.bindWrist);
    this.axis = new Vector3().subVectors(this.bindWrist, this.bindElbow).normalize();
    this.upperAxis = new Vector3().subVectors(this.bindElbow, this.bindShoulder).normalize();

    const reach = new Vector3().subVectors(this.bindWrist, this.bindShoulder);
    this.bindNormal = new Vector3().crossVectors(reach, new Vector3().subVectors(this.bindElbow, this.bindShoulder)).normalize();
    this.upperFrame = makeFrame(this.upperAxis, this.bindNormal, new Quaternion()).invert();
    this.foreFrame = makeFrame(this.axis, this.bindNormal, new Quaternion()).invert();

    this.leverUp = new Vector3(LEVER.axisRight.x * sign, LEVER.axisRight.y, LEVER.axisRight.z);
    this.leverPivot = new Vector3(LEVER.pivotRight.x * sign, LEVER.pivotRight.y, LEVER.pivotRight.z);

    this.bladePoints = [LEVER.bladeFrom, LEVER.bladeMiddle, LEVER.bladeTo].map((point) => new Vector3(point.x * sign, point.y, point.z));

    const lever = side(rig.left.lever);
    this.thumb = this.createFinger(rig, 1, lever);
    this.leverFingers = [this.createFinger(rig, 2, lever), this.createFinger(rig, 3, lever)];
    this.wrapFingers = [this.createFinger(rig, 4, lever), this.createFinger(rig, 5, lever)];
    this.digits = [this.thumb, ...this.leverFingers, ...this.wrapFingers];
  }

  private createFinger(rig: RigSource, index: number, lever: Vector3): Finger {
    const joints = [1, 2, 3, 4].map((j) => toSide(rig.left.joints[`f${index}${j}`], this.sign > 0));
    const along = new Vector3().subVectors(joints[0], lever).dot(this.thumbward);
    const segments = [0, 1, 2].map((i) => this.plane(joints[i], joints[i + 1]));
    const held = segments.map(([x, y]) => Math.atan2(y, x)) as Turns;
    const lengths = segments.map(([x, y]) => Math.hypot(x, y)) as Turns;
    const relaxed = index === 1 ? held : RELAXED[index - 2];

    const [left, right] = SPLAY[index] ?? [0, 0];

    return {
      slot: (index - 1) * 3,
      digit: index - 1,
      splay: (this.sign < 0 ? left : right) * this.sign,
      joints,
      held,
      lengths,
      open: held.map((angle, i) => angle + wrapAngle(relaxed[i] - angle)) as Turns,
      wrapped: this.wrap(joints[0], lengths),
      bones: [1, 2, 3].map((j) => this.slots[`f${index}${j}`]),
      contact: lever.clone().addScaledVector(this.thumbward, along),
      lever: [0, 0],
    };
  }

  private wrap(knuckle: Vector3, lengths: Turns): Turns {
    const [cx, cy] = this.plane(knuckle, this.gripCenter);
    let x = 0;
    let y = 0;
    let last = 0;

    return lengths.map((length, i) => {
      const range = Math.max(Math.hypot(cx - x, cy - y), WRAP_RADII[i]);
      const angle = Math.atan2(cy - y, cx - x) - Math.asin(WRAP_RADII[i] / range);
      last += wrapAngle(angle - last);
      x += Math.cos(last) * length;
      y += Math.sin(last) * length;

      return last;
    }) as Turns;
  }

  attachLever(lever: Object3D, grip: Object3D): void {
    lever.updateWorldMatrix(true, false);
    grip.updateWorldMatrix(true, false);
    this.lever = lever;
    this.leverBind.copy(lever.matrixWorld).invert().multiply(rigid(grip.matrixWorld, matrixA)).multiply(this.gripInverse);
  }

  grab(pose: ArmPose, shoulder: Vector3, grip: Object3D, inverse: Matrix4, dt: number): void {
    grip.updateWorldMatrix(true, false);
    rigid(matrixA.multiplyMatrices(inverse, grip.matrixWorld), this.grip);

    this.twist = this.sign > 0 ? LEVER.throttleTurn * saturate(pose.throttle) + pose.flex : pose.flex;
    this.pull = saturate(pose.pull);
    this.fingers = pose.fingers;
    this.loosen = saturate(pose.loosen);
    this.opened = saturate(pose.throttle);
    this.tension = damp(this.tension, pose.tension, 14, dt);

    this.hand.copy(this.grip).multiply(matrixB.makeRotationX(this.twist)).multiply(this.gripInverse);
    this.handTurn.setFromRotationMatrix(this.hand);
    this.handInverse.copy(this.hand).invert();
    this.wrist.copy(this.bindWrist).applyMatrix4(this.hand);
    this.reach(shoulder);
  }

  ride(pole: Vector3, inverse: Matrix4, chest: Quaternion): void {
    this.aimElbow(pole);
    solveJoint(this.shoulder, this.wrist, this.pole, this.upperLength, this.foreLength, this.elbow);
    this.normal.subVectors(this.wrist, this.shoulder).cross(this.pole);

    this.placeLimb(chest);
    this.bones.place(this.slots.hand, this.handTurn, this.wrist);
    this.placeTwist();
    this.placeRidingFingers(inverse);
    this.measureContact(inverse);
  }

  private reach(target: Vector3): void {
    const follow = pointC.subVectors(this.wrist, this.bindWrist);
    this.shoulder.copy(target).addScaledVector(follow, 0.16);
    this.shoulder.y = target.y + follow.y * 0.1;

    pointC.subVectors(this.wrist, this.shoulder);
    const distance = pointC.length();
    const excess = distance - (this.upperLength + this.foreLength) * REACH_LIMIT;

    if (excess > 0) this.shoulder.addScaledVector(pointC, excess / distance);
  }

  private aimElbow(pole: Vector3): void {
    pointA.copy(this.bindElbow).applyMatrix4(this.hand);
    pointB.addVectors(this.shoulder, this.wrist).multiplyScalar(0.5);
    pointA.sub(pointB).normalize();
    this.pole.copy(pole).normalize().addScaledVector(pointA, 0.55).normalize();
  }

  private placeLimb(chest: Quaternion): void {
    makeFrame(pointA.subVectors(this.elbow, this.shoulder), this.normal, this.upperTurn).multiply(this.upperFrame);
    makeFrame(pointA.subVectors(this.wrist, this.elbow), this.normal, this.foreTurn).multiply(this.foreFrame);
    this.bones.place(this.slots.delt, turnA.copy(chest).slerp(this.upperTurn, 0.5), this.shoulder);
    this.bones.place(this.slots.upper, this.upperTurn, this.shoulder);
    this.bones.place(this.slots.elbow, turnA.copy(this.upperTurn).slerp(this.foreTurn, 0.5), this.elbow);
    this.bones.place(this.slots.fore, this.foreTurn, this.elbow);
  }

  private placeTwist(): void {
    turnA.copy(this.foreTurn).invert().multiply(this.handTurn);
    const twist = clamp(twistAngle(turnA, this.axis), -1.4, 1.4);
    this.bones.place(this.slots.twistA, turnA.setFromAxisAngle(this.axis, twist * 0.4).premultiply(this.foreTurn), this.elbow);
    this.bones.place(this.slots.twistB, turnA.setFromAxisAngle(this.axis, twist * 0.85).premultiply(this.foreTurn), this.elbow);

    turnA.copy(this.foreTurn).invert().multiply(this.handTurn);
    this.flexes[WRIST_FLEX] = twistAngle(turnA, this.flex) * WRIST_GAIN;
  }

  private bladePoint(bindPoint: Vector3, inverse: Matrix4, out: Vector3): Vector3 {
    const reach = saturate((this.leverPivot.distanceTo(bindPoint) - LEVER.root) / LEVER.length);
    out.copy(bindPoint).addScaledVector(LEVER.bend, this.leverBend * reach * reach);

    if (this.lever) {
      this.lever.updateWorldMatrix(true, false);
      out.applyMatrix4(this.leverBind).applyMatrix4(this.lever.matrixWorld).applyMatrix4(inverse);
    } else {
      out.applyMatrix4(matrixC.copy(this.grip).multiply(this.gripInverse));
    }

    return out;
  }

  private leverPoint(bindPoint: Vector3, inverse: Matrix4, out: Vector3): Vector3 {
    return this.bladePoint(bindPoint, inverse, out).applyMatrix4(this.handInverse);
  }

  private measureContact(inverse: Matrix4): void {
    const [from, middle, to] = this.bladePoints;
    this.gripAt.setFromMatrixPosition(this.grip);
    this.gripAxis.setFromMatrixColumn(this.grip, 0);
    this.bladePoint(from, inverse, this.bladeFrom);
    this.bladePoint(to, inverse, this.bladeSpan);
    this.bladePoint(middle, inverse, this.bladeSag);
    this.bladeUp.copy(middle).addScaledVector(this.leverUp, 0.01);
    this.bladePoint(pointA.copy(this.bladeUp), inverse, this.bladeUp).sub(this.bladeSag).normalize();
    this.bladeSag.addScaledVector(this.bladeFrom, -0.5).addScaledVector(this.bladeSpan, -0.5);
    this.bladeSpan.sub(this.bladeFrom);
    this.gripPress = clamp(0.28 + (this.tension - 0.4) * 1.5, 0.24, 1);
    this.leverPress = this.fingers[0].cover * this.fingers[0].touch * (0.45 + 0.55 * this.pull);
  }

  private placeRidingFingers(inverse: Matrix4): void {
    this.leverFingers.forEach((finger, i) => {
      const { cover, touch } = this.fingers[i];
      this.press(finger, REACHES[i], touch, inverse, turns);
      if (cover < 1) this.cross(finger, REACHES[i], cover, turns);
      this.poseFinger(finger, turns, smoothstep(0.3, 1, cover));
    });

    const squeeze = (this.tension - 0.5) * 0.09;

    this.wrapFingers.forEach((finger, i) => {
      const [base, middle, tip] = finger.held;
      const [first, second, third] = EASED[i];
      const { loosen } = this;
      this.poseFinger(finger, [base + squeeze * 0.4 + first * loosen, middle + squeeze + (first + second) * loosen, tip + squeeze * 1.5 + (first + second + third) * loosen]);
    });

    const [base, middle, tip] = this.thumb.held;
    this.poseFinger(this.thumb, [base + squeeze * 0.35, middle + squeeze * 0.6, tip + squeeze]);
  }

  private cross(finger: Finger, reach: Reach, cover: number, out: Turns): void {
    const { wrapped } = finger;
    const { crossing, rolled } = reach;
    const [early, late] = reach.passing;

    for (let k = 0; k < 3; k++) {
      const goal = out[k];
      const first = lerp(crossing[0][k], rolled[0][k], this.opened);
      const second = lerp(crossing[1][k], rolled[1][k], this.opened);
      const leaving = (first - wrapped[k]) / early;
      const rising = (second - wrapped[k]) / late;
      const settling = (goal - first) / (1 - early);
      const arriving = (goal - second) / (1 - late);

      if (cover < early) {
        out[k] = glide(wrapped[k], first, leaving, rising, early, cover / early);
      } else if (cover < late) {
        out[k] = glide(first, second, rising, settling, late - early, (cover - early) / (late - early));
      } else {
        out[k] = glide(second, goal, settling, arriving, 1 - late, (cover - late) / (1 - late));
      }
    }

    const aware = smoothstep(0.35, 0.5, cover) * (1 - smoothstep(0.86, 1, cover));
    if (aware <= 0) return;

    const lift = EASING * Math.log1p(Math.exp(this.obstructed(finger, reach.radius - reach.give, out) / EASING)) * aware;

    for (let k = 0; k < 3; k++) {
      out[k] -= lift;
    }
  }

  private obstructed({ lever: [cx, cy], lengths }: Finger, girth: number, angles: Readonly<Turns>): number {
    const far = Math.hypot(cx, cy);
    const way = Math.atan2(cy, cx);
    const room = LEVER.halfHeight + girth;
    let x = Math.cos(angles[0]) * lengths[0];
    let y = Math.sin(angles[0]) * lengths[0];
    let worst = CLEAR;

    for (let k = 1; k < 3; k++) {
      const dx = Math.cos(angles[k]) * lengths[k];
      const dy = Math.sin(angles[k]) * lengths[k];

      for (const share of CHECKS) {
        const px = x + dx * share;
        const py = y + dy * share;
        const range = Math.hypot(px, py);
        const edge = far - room * WIDER;
        const nearing = smoothstep(edge - FORESEEN, edge, range);
        if (nearing === 0 || range >= far + room) continue;

        const inside = saturate((range - edge) / (far - edge));
        const apart = range < far ? Math.asin(room / far) * inside * (2 - inside) : Math.acos(clamp((range * range + far * far - room * room) / (2 * range * far), -1, 1));
        worst = Math.max(worst, lerp(CLEAR, Math.atan2(py, px) - way + apart, nearing));
      }

      x += dx;
      y += dy;
    }

    return worst;
  }

  private press(finger: Finger, reach: Reach, touch: number, inverse: Matrix4, out: Turns): void {
    const [knuckle] = finger.joints;
    const [first, second] = finger.lengths;
    const [cx, cy] = this.plane(knuckle, this.leverPoint(finger.contact, inverse, pointC));
    const [tx, ty] = this.plane(knuckle, this.leverPoint(pointA.copy(finger.contact).addScaledVector(this.leverUp, 0.01), inverse, pointC));
    const size = Math.hypot(tx - cx, ty - cy);
    finger.lever[0] = cx;
    finger.lever[1] = cy;
    const ux = (tx - cx) / size;
    const uy = (ty - cy) / size;

    const lifted = 1 - smoothstep(0, 1, touch);
    const pitch = lerp(reach.pitch[0], reach.pitch[1], this.pull) - 0.1 * lifted + (this.sign < 0 ? LEFT_PITCH : 0);
    const dx = Math.cos(pitch);
    const dy = Math.sin(pitch);
    const nx = dy;
    const ny = -dx;
    const support = reach.radius + 0.0009 * this.pull + Math.hypot(LEVER.halfHeight * (nx * ux + ny * uy), LEVER.halfDepth * (ny * ux - nx * uy));
    const hover = reach.hover * lifted;
    const ax = cx + nx * support + ux * hover;
    const ay = cy + ny * support + uy * hover;

    const limit = (first + second) * 0.992;
    const middle = ax * dx + ay * dy;
    const spare = middle * middle - (ax * ax + ay * ay - limit * limit);
    const along = Math.max(lerp(reach.along[0], reach.along[1], this.pull), spare > 0 ? middle - Math.sqrt(spare) : middle);
    const x = ax - dx * along;
    const y = ay - dy * along;

    const range = clamp(Math.hypot(x, y), Math.abs(first - second) + 0.004, limit);
    const inner = Math.acos(clamp((first * first + range * range - second * second) / (2 * first * range), -1, 1));
    const outer = Math.acos(clamp((first * first + second * second - range * range) / (2 * first * second), -1, 1));
    out[0] = Math.atan2(y, x) - inner;
    out[1] = out[0] + Math.PI - outer;
    out[2] = Math.max(pitch, out[1] - 0.12);
  }

  private plane(from: Vector3, to: Vector3): [number, number] {
    pointB.subVectors(to, from);

    return [pointB.dot(this.forward), -pointB.dot(this.dorsal)];
  }

  private poseFinger(finger: Finger, angles: Readonly<Turns>, spread = 0): void {
    this.live.copy(finger.joints[0]).sub(this.bindWrist).applyQuaternion(this.handTurn).add(this.wrist);
    turnC.setFromAxisAngle(this.dorsal, finger.splay * spread).premultiply(this.handTurn);
    let before = 0;

    for (let i = 0; i < 3; i++) {
      const bend = angles[i] - finger.held[i];
      this.bent[finger.slot + i] = angles[i];
      this.flexes[finger.slot + i] = bend - before;
      before = bend;
      turnB.setFromAxisAngle(this.flex, bend).premultiply(turnC);
      this.bones.place(finger.bones[i], turnB, this.live);
      this.live.add(pointA.subVectors(finger.joints[i + 1], finger.joints[i]).applyQuaternion(turnB));
    }
  }

  fall(shoulder: Vector3, toElbow: Vector3, toHand: Vector3, chest: Quaternion, dt: number): void {
    const natural = pointA.copy(this.upperAxis).applyQuaternion(chest);
    turnC.setFromUnitVectors(natural, toElbow);
    const rest = pointB.copy(this.bindNormal).applyQuaternion(chest).applyQuaternion(turnC);

    this.normal.crossVectors(toHand, toElbow);
    const bend = smoothstep(0.08, 0.3, this.normal.length());
    const target = bend > 0 ? clamp(signedAngle(rest, this.normal, toElbow), -ROLL_LIMIT, ROLL_LIMIT) * bend : 0;
    this.roll = this.rolled ? damp(this.roll, target, 16, dt) : target;
    this.rolled = true;
    this.normal.copy(rest).applyAxisAngle(toElbow, this.roll);

    this.shoulder.copy(shoulder);
    this.elbow.copy(shoulder).addScaledVector(toElbow, this.upperLength);
    this.wrist.copy(this.elbow).addScaledVector(toHand, this.foreLength);
    this.placeLimb(chest);

    this.handTurn.setFromAxisAngle(this.flex, 0.16).premultiply(this.foreTurn);
    this.bones.place(this.slots.hand, this.handTurn, this.wrist);
    this.placeTwist();

    for (const finger of [this.thumb, ...this.leverFingers, ...this.wrapFingers]) {
      this.poseFinger(finger, finger.open);
    }
  }

  free(pose: FreeArm, chest: Quaternion): void {
    const { share, fingers, loose } = pose;
    this.shoulder.lerp(pose.shoulder, share);
    this.wrist.lerp(pose.wrist, share);
    this.handTurn.slerp(pose.hand, share);
    this.pole.lerp(pose.pole, share).normalize();
    pointC.subVectors(this.wrist, this.shoulder);
    const spare = pointC.length() - (this.upperLength + this.foreLength) * REACH_LIMIT;
    if (spare > 0) this.shoulder.addScaledVector(pointC.normalize(), spare);

    solveJoint(this.shoulder, this.wrist, this.pole, this.upperLength, this.foreLength, this.elbow);
    this.normal.subVectors(this.wrist, this.shoulder).cross(this.pole);
    this.placeLimb(chest);
    this.bones.place(this.slots.hand, this.handTurn, this.wrist);
    this.placeTwist();

    for (const finger of this.digits) {
      const own = loose[finger.digit];

      for (let k = 0; k < 3; k++) {
        turns[k] = lerp(this.bent[finger.slot + k], fingers[finger.slot + k], own);
      }

      this.poseFinger(finger, turns, finger.digit === 1 || finger.digit === 2 ? 1 - own : 0);
    }

    this.gripPress *= 1 - (loose[1] + loose[2] + loose[3] + loose[4]) / 4;
    this.leverPress *= 1 - Math.max(loose[1], loose[2]);
  }

  aim(along: Vector3, back: Vector3, out: Quaternion): Quaternion {
    makeFrame(this.forward, this.dorsal, turnA).invert();

    return makeFrame(along, back, out).multiply(turnA);
  }

  dorsalAt(share: number, out: Vector3): Vector3 {
    pointA.copy(this.dorsal).applyQuaternion(this.handTurn);

    return out.copy(this.dorsal).applyQuaternion(this.foreTurn).lerp(pointA, share);
  }

  curlOnto(sense: GripSense, digit: number, limits: Readonly<Turns>, out: Float32Array): void {
    const { joints, held, slot } = this.digits[digit];
    const at = this.live.copy(joints[0]).sub(this.bindWrist).applyQuaternion(this.handTurn).add(this.wrist);
    let before = 0;

    for (let k = 0; k < 3; k++) {
      let low = before - 0.35;
      let high = before + limits[k];

      for (let n = 0; n < 9; n++) {
        const angle = (low + high) / 2;
        turnB.setFromAxisAngle(this.flex, angle - held[k]).premultiply(this.handTurn);
        pointA.subVectors(joints[k + 1], joints[k]).applyQuaternion(turnB);
        const gap = Math.min(sense(pointB.copy(at).add(pointA), digit), sense(pointB.copy(at).addScaledVector(pointA, 0.5), digit));
        if (gap > 0) low = angle;
        else high = angle;
      }

      turnB.setFromAxisAngle(this.flex, low - held[k]).premultiply(this.handTurn);
      at.add(pointA.subVectors(joints[k + 1], joints[k]).applyQuaternion(turnB));
      out[slot + k] = low;
      before = low;
    }
  }

  relax(digit: number, open: number, out: Float32Array): void {
    const { held, open: relaxed, slot } = this.digits[digit];

    for (let k = 0; k < 3; k++) {
      out[slot + k] = lerp(held[k], relaxed[k], open);
    }
  }

  settle(): void {
    this.gripPress = 0;
    this.leverPress = 0;
    this.rolled = false;
    this.roll = 0;
  }
}
