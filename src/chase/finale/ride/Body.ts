import { Quaternion, Vector3 } from 'three';
import { clamp } from '../../../core/math';
import { makeFrame, solveJoint, twistAngle } from '../../../rider/riderIk';
import type { Figure } from '../../creature/Figure';
import type { Joint, Side } from '../../creature/Skeleton';
import { settleTwists } from '../../creature/twist';
import { Hand } from '../Hand';

const REACH = 0.992;
const FALLS = [0.34, 0.68, 0.94];
const BENT = 0.03;
const SPLAYS = [-0.85, 0.7, 1.1];
const FURTHEST_LOOK = 0.52;

const from = new Vector3();
const to = new Vector3();
const hinge = new Vector3();
const middle = new Vector3();
const target = new Vector3();
const frameA = new Quaternion();
const frameB = new Quaternion();
const spare = new Quaternion();

const carryAim = (rest: Vector3, facing: Quaternion, aim: Vector3, out: Quaternion): Quaternion => {
  from.copy(rest).normalize().applyQuaternion(facing);

  return out.setFromUnitVectors(from, to.copy(aim).normalize()).multiply(facing);
};

export class Reach {
  readonly hand: Hand;
  readonly pole = new Vector3();
  readonly shoulder: Joint;
  readonly length: number;
  twistShare = 0.7;

  private readonly clavicle: Joint;
  private readonly upper: Joint;
  private readonly fore: Joint;
  private readonly palm: Joint;
  private readonly restUpper = new Quaternion();
  private readonly restFore = new Quaternion();
  private readonly foreAxis = new Vector3();
  private readonly upperLength: number;
  private readonly foreLength: number;
  private readonly sign: number;

  constructor(figure: Figure, side: Side) {
    const joint = (name: string): Joint => figure.joint(name + side);
    this.sign = side === 'L' ? -1 : 1;
    this.clavicle = joint('clavi');
    this.upper = joint('upper');
    this.fore = joint('fore');
    this.palm = joint('hand');
    this.shoulder = this.upper;
    this.hand = new Hand(figure.skeleton, side, figure.parts.hands);
    this.upperLength = this.fore.span.length();
    this.foreLength = this.palm.span.length();
    this.length = this.upperLength + this.foreLength;

    from.subVectors(this.palm.rest, this.upper.rest).normalize();
    to.subVectors(this.fore.rest, this.upper.rest);
    this.pole.copy(to).addScaledVector(from, -to.dot(from));
    if (this.pole.length() < BENT) this.pole.set(0, 0, 1).addScaledVector(from, -from.z);
    this.pole.normalize();
    hinge.crossVectors(this.pole, from);
    makeFrame(to, hinge, this.restUpper).invert();
    this.foreAxis.subVectors(this.palm.rest, this.fore.rest).normalize();
    makeFrame(this.foreAxis, hinge, this.restFore).invert();
  }

  get elbow(): Vector3 {
    return this.fore.point;
  }

  get wrist(): Vector3 {
    return this.palm.point;
  }

  shrug(raise: number, thrust: number): void {
    frameA.setFromAxisAngle(from.set(0, 0, 1), raise * this.sign);
    this.clavicle.turn.setFromAxisAngle(from.set(0, 1, 0), thrust * this.sign).multiply(frameA);
  }

  settle(): void {
    this.clavicle.solve();
    this.upper.turn.identity();
    this.upper.solve();
  }

  short(out: Vector3): number {
    this.settle();
    out.subVectors(this.hand.wrist, this.upper.point);
    const away = out.length();
    const missing = away - this.length * REACH;
    if (missing <= 0) return 0;

    out.multiplyScalar(missing / away);

    return missing;
  }

  solve(): void {
    const { upper, fore, palm, hand } = this;
    this.settle();
    target.copy(hand.wrist);
    solveJoint(upper.point, target, this.pole, this.upperLength, this.foreLength, middle);
    from.subVectors(target, upper.point).normalize();
    hinge.crossVectors(this.pole, from);

    makeFrame(to.subVectors(middle, upper.point), hinge, frameA).multiply(this.restUpper);
    upper.face(frameA);
    fore.solve();

    makeFrame(to.subVectors(target, fore.point), hinge, frameA).multiply(this.restFore);
    frameB.copy(frameA).invert().multiply(hand.facing);
    frameA.multiply(frameB.setFromAxisAngle(this.foreAxis, clamp(twistAngle(frameB, this.foreAxis) * this.twistShare, -2.2, 2.2)));
    fore.face(frameA);
    palm.solve();
    palm.face(hand.facing);
    hand.apply();
  }
}

export class Body {
  readonly left: Reach;
  readonly right: Reach;
  readonly chestAt = new Vector3();
  readonly chestTurn = new Quaternion();
  readonly headAt = new Vector3();
  readonly headTurn = new Quaternion();
  readonly neckPole = new Vector3(0, 0.6, 1);
  readonly hipsTurn = new Quaternion();
  readonly feet: readonly [Vector3, Vector3] = [new Vector3(), new Vector3()];
  readonly knees: readonly [Vector3, Vector3] = [new Vector3(), new Vector3()];
  readonly soles: readonly [Quaternion, Quaternion] = [new Quaternion(), new Quaternion()];
  readonly fallWay = new Vector3(0, -1, 0);
  splay = 0;
  readonly watched = new Vector3(0, 1.45, 0.16);
  jaw = 0;
  stretch = 1;

  private readonly root: Joint;
  private readonly pelvis: Joint;
  private readonly trunk: readonly Joint[];
  private readonly low: Joint;
  private readonly high: Joint;
  private readonly head: Joint;
  private readonly jawJoint: Joint;
  private readonly legs: readonly { thigh: Joint; shin: Joint; foot: Joint; toes: Joint; restThigh: Quaternion; restShin: Quaternion }[];
  private readonly tails: readonly (readonly Joint[])[];
  private readonly eyes: readonly Joint[];
  private readonly hair: readonly Joint[];
  private readonly heldTurns: Quaternion[];
  private readonly heldPelvis = new Vector3();
  private held = 0;

  constructor(readonly figure: Figure) {
    this.left = new Reach(figure, 'L');
    this.right = new Reach(figure, 'R');
    this.root = figure.joint('root');
    this.pelvis = figure.joint('pelvis');
    this.trunk = ['spine1', 'spine2', 'chest'].map((name) => figure.joint(name));
    this.low = figure.joint('neck1');
    this.high = figure.joint('neck2');
    this.head = figure.joint('head');
    this.jawJoint = figure.joint('jaw');
    this.tails = ['strapA', 'strapB', 'strapC'].map((name) => [1, 2, 3].map((k) => figure.joint(name + k)));
    this.eyes = ['eyeL', 'eyeR'].map((name) => figure.joint(name));
    this.hair = ['hair1', 'hair2', 'hair3'].map((name) => figure.joint(name));
    this.heldTurns = figure.joints.map(() => new Quaternion());

    this.legs = (['L', 'R'] as const).map((side) => {
      const thigh = figure.joint(`thigh${side}`);
      const shin = figure.joint(`shin${side}`);
      const foot = figure.joint(`foot${side}`);
      const restThigh = makeFrame(from.copy(shin.span), to.set(1, 0, 0), new Quaternion()).invert();
      const restShin = makeFrame(from.copy(foot.span), to.set(1, 0, 0), new Quaternion()).invert();

      return { thigh, shin, foot, toes: figure.joint(`toes${side}`), restThigh, restShin };
    });
  }

  get skull(): Joint {
    return this.head;
  }

  get chest(): Joint {
    return this.trunk[2];
  }

  hold(at: Vector3): void {
    this.held = 1;
    this.heldPelvis.copy(at);

    this.figure.joints.forEach((joint, i) => {
      this.heldTurns[i].copy(joint.turn);
    });
  }

  pose(share: number): void {
    const { figure, root, pelvis } = this;
    root.turn.identity();
    root.slide.set(0, 0, 0);
    root.solve();
    this.high.slide.copy(this.high.span).multiplyScalar(this.stretch - 1);
    this.head.slide.copy(this.head.span).multiplyScalar(this.stretch - 1);
    this.straighten();

    for (let round = 0; round < 3; round++) {
      let missing = 0;

      for (const arm of [this.right, this.left]) {
        const lack = arm.short(middle);
        if (lack <= 0) continue;

        missing = Math.max(missing, lack);
        this.shove(middle);
      }

      missing = Math.max(missing, this.crane());
      if (missing < 1e-4) break;
    }

    this.bend();
    this.right.solve();
    this.left.solve();
    this.stand();
    this.jawJoint.turn.setFromAxisAngle(from.set(1, 0, 0), this.jaw);
    this.stare();

    if (this.held > 0 && share < 1) {
      figure.joints.forEach((joint, i) => {
        joint.turn.slerp(this.heldTurns[i], 1 - share);
      });
      from.copy(this.heldPelvis).sub(pelvis.rest);
      pelvis.slide.lerp(from, 1 - share);
    }

    settleTwists((name) => figure.joint(name));
    figure.solve();
    this.dangle();
    this.hang();
    figure.solve();
    figure.commit();
  }

  private straighten(): void {
    const { pelvis, trunk } = this;
    pelvis.slide.set(0, 0, 0);
    pelvis.face(this.hipsTurn);
    pelvis.solve();

    trunk.forEach((joint, i) => {
      joint.solve();
      joint.face(frameA.copy(this.hipsTurn).slerp(this.chestTurn, [0.34, 0.7, 1][i]));
    });

    const [, , chest] = trunk;
    pelvis.slide.subVectors(this.chestAt, chest.point);
    pelvis.solve();
    pelvis.face(this.hipsTurn);
    for (const joint of trunk) joint.solve();
  }

  private shove(by: Vector3): void {
    this.pelvis.slide.add(by);
    this.pelvis.solve();
    for (const joint of this.trunk) joint.solve();
  }

  private crane(): number {
    const { low, high, head } = this;
    low.turn.identity();
    low.solve();
    const reach = (high.span.length() + head.span.length()) * this.stretch * 0.99;
    from.subVectors(this.headAt, low.point);
    const away = from.length();
    if (away <= reach) return 0;

    this.shove(from.multiplyScalar((away - reach) / away));

    return away - reach;
  }

  private bend(): void {
    const { low, high, head, headAt, headTurn } = this;
    const chest = this.trunk[2].facing;
    low.turn.identity();
    low.solve();
    target.copy(headAt);
    solveJoint(low.point, target, this.neckPole, high.span.length() * this.stretch, head.span.length() * this.stretch, middle);
    carryAim(high.span, chest, hinge.subVectors(middle, low.point), frameA);
    carryAim(head.span, frameA, hinge.subVectors(target, middle), frameB);
    const twist = twistAngle(spare.copy(frameB).invert().multiply(headTurn), from.copy(head.span).normalize());
    frameA.multiply(spare.setFromAxisAngle(from.copy(high.span).normalize(), twist * 0.33));
    low.face(frameA);
    high.solve();
    frameB.multiply(spare.setFromAxisAngle(from.copy(head.span).normalize(), twist * 0.68));
    high.face(frameB);
    head.solve();
    head.face(headTurn);
  }

  private dangle(): void {
    this.tails.forEach((chain, k) => {
      chain.forEach((joint, i) => {
        const next = chain[i + 1];
        const parent = joint.parent as Joint;
        joint.turn.identity();
        joint.solve();
        if (!next) return;

        from.copy(next.span).normalize().applyQuaternion(parent.facing);
        to.copy(this.fallWay).addScaledVector(from, 0.12);
        to.x += SPLAYS[k] * this.splay;
        to.normalize();
        frameA.setFromUnitVectors(from, to).multiply(parent.facing);
        joint.face(frameA);
      });
    });
  }

  private stare(): void {
    const { eyes, head, watched } = this;

    for (const eye of eyes) {
      eye.turn.identity();
      eye.solve();
      from.set(0, 0, -1).applyQuaternion(head.facing);
      frameA.setFromUnitVectors(from, to.subVectors(watched, eye.point).normalize());
      const turned = 2 * Math.acos(Math.min(1, Math.abs(frameA.w)));
      if (turned > FURTHEST_LOOK) spare.identity().slerp(frameA, FURTHEST_LOOK / turned);
      else spare.copy(frameA);

      eye.face(spare.multiply(head.facing));
    }
  }

  private hang(): void {
    const { hair, head, fallWay } = this;
    from.set(0, -1, 0).applyQuaternion(head.facing);
    frameA.setFromUnitVectors(from, to.copy(fallWay).normalize());

    hair.forEach((joint, i) => {
      spare.identity().slerp(frameA, FALLS[i]).multiply(head.facing);
      joint.turn.identity();
      joint.solve();
      joint.face(spare);
    });
  }

  private stand(): void {
    this.legs.forEach(({ thigh, shin, foot, toes, restThigh, restShin }, i) => {
      thigh.turn.identity();
      thigh.solve();
      const first = shin.span.length();
      const second = foot.span.length();
      solveJoint(thigh.point, this.feet[i], this.knees[i], first, second, middle);
      hinge.crossVectors(to.subVectors(this.feet[i], thigh.point), from.copy(this.knees[i]));
      if (hinge.lengthSq() < 1e-8) hinge.set(1, 0, 0);
      makeFrame(to.subVectors(middle, thigh.point), hinge, frameA).multiply(restThigh);
      thigh.face(frameA);
      shin.solve();
      makeFrame(to.subVectors(this.feet[i], shin.point), hinge, frameA).multiply(restShin);
      shin.face(frameA);
      foot.solve();
      foot.face(this.soles[i]);
      toes.turn.identity();
    });
  }
}
