import { Quaternion, Vector3 } from 'three';
import { clamp, saturate, smoothstep } from '../../../core/math';
import { solveJoint, twistAngle } from '../../../rider/riderIk';
import { Arm, type Grasp, HANDS, type Surface } from '../../creature/Arm';
import type { Creature } from '../../creature/Creature';
import { Leg } from '../../creature/Leg';
import { attitude } from '../../creature/Runner';
import type { Joint } from '../../creature/Skeleton';
import { aimed } from './Me';

const X = new Vector3(1, 0, 0);
const UP = new Vector3(0, 1, 0);
const FULL_JAW = 0.5236;
const SPINE = ['spine1', 'spine2', 'chest'] as const;
const SHARES = [0.34, 0.7, 1] as const;
const MOST_EYE = 0.5;
const TAUT = 1.14;
const DEGREE = Math.PI / 180;

export interface Grip {
  readonly palm: Vector3;
  readonly along: Vector3;
  readonly inward: Vector3;
  readonly pole: Vector3;
  grasp: Grasp;
  share: number;
  wrap: number;
  raise: number;
  thrust: number;
}

export interface Bearing {
  readonly pelvis: Vector3;
  readonly hips: Vector3;
  readonly chest: Vector3;
  readonly head: Vector3;
  readonly gaze: Vector3;
  tilt: number;
  nod: number;
  stretch: number;
  readonly feet: readonly [Vector3, Vector3];
  readonly heels: [number, number];
  readonly long: Grip;
  readonly short: Grip;
  jaw: number;
  snarl: number;
  strain: number;
  lid: number;
  tense: number;
  breath: number;
  press: number;
}

const grip = (): Grip => ({ palm: new Vector3(), along: new Vector3(0, -1, 0), inward: new Vector3(0, 0, 1), pole: new Vector3(0, 0, 1), grasp: HANDS.limp, share: 1, wrap: 0, raise: 0, thrust: 0 });

export const createBearing = (): Bearing => ({
  pelvis: new Vector3(0, 1.1, 0),
  hips: new Vector3(),
  chest: new Vector3(),
  head: new Vector3(0, 2.1, -0.05),
  gaze: new Vector3(0, 1, -5),
  tilt: 0,
  nod: 0,
  stretch: 0,
  feet: [new Vector3(-0.14, 0, 0), new Vector3(0.14, 0, 0)],
  heels: [0, 0],
  long: grip(),
  short: grip(),
  jaw: 0.08,
  snarl: 0.2,
  strain: 0,
  lid: 0.4,
  tense: 0.4,
  breath: 0,
  press: 0,
});

const spot = new Vector3();
const way = new Vector3();
const from = new Vector3();
const middle = new Vector3();
const pole = new Vector3();
const hipFacing = new Quaternion();
const chestFacing = new Quaternion();
const turn = new Quaternion();
const spare = new Quaternion();
const facing = new Quaternion();

export class Titan {
  readonly bearing = createBearing();
  readonly long: Arm;
  readonly short: Arm;
  readonly headFacing = new Quaternion();
  surface: Surface | null = null;

  private readonly legs: readonly [Leg, Leg];
  private readonly pelvis: Joint;
  private readonly spine: readonly Joint[];
  private readonly necks: readonly [Joint, Joint, Joint];
  private readonly jaw: Joint;
  private readonly eyes: readonly [Joint, Joint];
  private readonly heldTurns: Quaternion[];
  private readonly heldSlides: Vector3[];
  private readonly heldBalls: readonly [Vector3, Vector3] = [new Vector3(), new Vector3()];
  private heldAt = new Vector3();
  private heldTurn = new Quaternion();
  private carried = 0;
  private rate = 3;

  constructor(readonly creature: Creature) {
    const { figure } = creature;
    const { skeleton } = figure;
    this.long = new Arm(skeleton, 'R');
    this.short = new Arm(skeleton, 'L');
    this.legs = [new Leg(skeleton, 'L'), new Leg(skeleton, 'R')];
    this.pelvis = skeleton.joint('pelvis');
    this.spine = SPINE.map((name) => skeleton.joint(name));
    this.necks = [skeleton.joint('neck1'), skeleton.joint('neck2'), skeleton.joint('head')];
    this.jaw = skeleton.joint('jaw');
    this.eyes = [skeleton.joint('eyeL'), skeleton.joint('eyeR')];
    this.heldTurns = skeleton.joints.map(() => new Quaternion());
    this.heldSlides = skeleton.joints.map(() => new Vector3());
  }

  hold(seconds: number): void {
    const { joints } = this.creature.figure;
    const { root } = this.creature;

    joints.forEach((joint, i) => {
      this.heldTurns[i].copy(joint.turn);
      this.heldSlides[i].copy(joint.slide);
    });
    this.legs.forEach((leg, i) => {
      this.heldBalls[i].copy(leg.toes.point).applyMatrix4(root.matrixWorld);
    });
    this.heldAt.copy(root.position);
    this.heldTurn.copy(root.quaternion);
    this.carried = 1;
    this.rate = 1 / Math.max(seconds, 1e-3);
  }

  shift(by: Vector3): void {
    this.heldAt.add(by);

    for (const ball of this.heldBalls) {
      ball.add(by);
    }
  }

  loosen(kept = false): void {
    if (!kept) this.carried = 0;

    for (const joint of this.creature.figure.joints) {
      joint.slide.set(0, 0, 0);
    }
  }

  place(at: Vector3, yaw: number): void {
    const { root } = this.creature;
    root.position.copy(at);
    root.rotation.set(0, yaw, 0);
    root.updateMatrixWorld(true);
  }

  into(point: Vector3, out: Vector3): Vector3 {
    return this.creature.root.worldToLocal(out.copy(point));
  }

  out(point: Vector3, result: Vector3): Vector3 {
    return this.creature.root.localToWorld(result.copy(point));
  }

  private torso(): void {
    const { bearing, pelvis, spine } = this;
    const { hips, chest, stretch } = bearing;
    attitude(hips.y * DEGREE, hips.z * DEGREE, hips.x * DEGREE, 0, hipFacing);
    attitude(chest.y * DEGREE, chest.z * DEGREE, chest.x * DEGREE, 0, chestFacing);
    pelvis.parent?.turn.identity();
    pelvis.parent?.solve();
    pelvis.slide.copy(bearing.pelvis).sub(pelvis.rest);
    pelvis.turn.copy(hipFacing);
    pelvis.solve();

    spine.forEach((joint, i) => {
      joint.slide.copy(joint.span).setLength(stretch / 3);
      joint.solve();
      joint.face(turn.copy(hipFacing).slerp(chestFacing, SHARES[i]));
    });
  }

  private drape(): void {
    const { bearing, necks, headFacing } = this;
    const [low, high, head] = necks;
    low.slide.set(0, 0, 0);
    low.turn.identity();
    low.solve();
    way.subVectors(bearing.gaze, bearing.head);
    aimed(way, UP, headFacing);
    headFacing.multiply(turn.setFromAxisAngle(X, bearing.nod * DEGREE)).multiply(turn.setFromAxisAngle(way.set(0, 0, 1), bearing.tilt * DEGREE));

    const lower = high.span.length();
    const upper = head.span.length();
    way.subVectors(bearing.head, low.point);
    if (way.length() > (lower + upper) * TAUT) bearing.head.copy(low.point).add(way.setLength((lower + upper) * TAUT));

    const away = low.point.distanceTo(bearing.head);

    if (away < (lower + upper) * 0.97) {
      pole.subVectors(bearing.head, low.point).applyQuaternion(spare.copy(chestFacing).invert());
      pole.set(0, -pole.z, pole.y + 0.02).applyQuaternion(chestFacing);
      solveJoint(low.point, bearing.head, pole, lower, upper, middle);
    } else {
      from.copy(UP).applyQuaternion(chestFacing).multiplyScalar(away * 0.42).add(low.point);
      way.copy(UP).applyQuaternion(headFacing).multiplyScalar(-away * 0.55).add(bearing.head);
      const share = lower / (lower + upper);
      const rest = 1 - share;
      middle.copy(low.point).multiplyScalar(rest * rest * rest).addScaledVector(from, 3 * rest * rest * share).addScaledVector(way, 3 * rest * share * share).addScaledVector(bearing.head, share * share * share);
      const hung = smoothstep(0.15, 0.75, (low.point.y - bearing.head.y) / away);

      if (hung > 0) {
        from.subVectors(bearing.head, low.point);
        pole.set(from.x, 0, from.z).setLength(Math.max(0.12, Math.hypot(from.x, from.z)));
        from.multiplyScalar(0.3).addScaledVector(pole, 0.52);
        from.y += 0.1 * away;
        middle.lerp(from.add(low.point), hung);
      }
    }

    this.lead(low, high, middle, chestFacing);
    this.lead(high, head, bearing.head, low.facing);
    const twist = twistAngle(spare.copy(high.facing).invert().multiply(headFacing), UP);
    low.face(spare.copy(low.facing).multiply(turn.setFromAxisAngle(way.copy(high.span).normalize(), twist * 0.25)));
    this.settle(high, middle);
    high.face(spare.copy(high.facing).multiply(turn.setFromAxisAngle(way.copy(head.span).normalize(), twist * 0.6)));
    this.settle(head, bearing.head);
    head.face(headFacing);
  }

  private lead(joint: Joint, next: Joint, goal: Vector3, parent: Quaternion): void {
    from.copy(next.span).normalize().applyQuaternion(parent);
    way.subVectors(goal, joint.point).normalize();
    turn.setFromUnitVectors(from, way).multiply(parent);
    joint.face(turn);
    this.settle(next, goal);
    next.facing.copy(joint.facing);
  }

  private settle(joint: Joint, goal: Vector3): void {
    const { parent } = joint;
    if (!parent) return;

    joint.slide.subVectors(goal, parent.point).applyQuaternion(spare.copy(parent.facing).invert()).sub(joint.span);
    joint.point.copy(goal);
  }

  private reach(arm: Arm, hand: Grip): void {
    arm.shrug(hand.raise, hand.thrust);
    arm.orient(way.copy(hand.along).normalize(), spot.copy(hand.inward).normalize(), arm.facing);
    arm.palm.copy(hand.palm);
    arm.pole.copy(hand.pole);
    arm.shape(hand.grasp, hand.share);
    arm.solve();
    if (hand.wrap > 0 && this.surface) arm.wrap(this.surface, hand.wrap, [1.5, 1.75, 1.3]);
  }

  solve(dt: number): void {
    const { bearing, legs, creature, jaw, necks } = this;
    const { figure } = creature;
    this.torso();
    this.drape();

    legs.forEach((leg, i) => {
      leg.planted = true;
      leg.out = 0.2;
      leg.yaw = -0.16 * leg.sign;
      leg.roll = 0;
      leg.loose = 0;
      leg.ball.copy(bearing.feet[i]);
      leg.ball.y += leg.sole;
      leg.heel = bearing.heels[i] * DEGREE;
      leg.bend = 0;
      leg.short(spot);
      leg.solve();
    });

    this.reach(this.long, bearing.long);
    this.reach(this.short, bearing.short);
    jaw.turn.setFromAxisAngle(X, -FULL_JAW * saturate(bearing.jaw));
    this.look(necks[2]);
    this.carry(dt);
    figure.solve();
    this.express();
    figure.commit();
  }

  private look(head: Joint): void {
    for (const eye of this.eyes) {
      eye.turn.identity();
      eye.solve();
      spot.subVectors(this.bearing.gaze, eye.point).normalize();
      way.set(0, 0, -1).applyQuaternion(head.facing);
      turn.setFromUnitVectors(way, spot);
      const angle = 2 * Math.acos(Math.min(1, Math.abs(turn.w)));
      facing.identity().slerp(turn, Math.min(1, MOST_EYE / Math.max(angle, 1e-4)));
      eye.face(facing.multiply(head.facing));
    }
  }

  ease(dt: number): void {
    if (this.carried <= 0) return;

    this.mingle(dt);
    this.creature.figure.commit();
  }

  private mingle(dt: number): number {
    this.carried = Math.max(0, this.carried - dt * this.rate);
    const share = smoothstep(0, 1, this.carried);

    this.creature.figure.joints.forEach((joint, i) => {
      joint.turn.slerp(this.heldTurns[i], share);
      joint.slide.lerp(this.heldSlides[i], share);
    });
    this.creature.figure.solve();

    return share;
  }

  private carry(dt: number): void {
    if (this.carried <= 0) return;

    const share = this.mingle(dt);

    this.legs.forEach((leg, i) => {
      this.into(this.heldBalls[i], spot);
      leg.ball.lerp(spot, share);
      leg.ball.y = Math.max(leg.ball.y, leg.sole) + 0.07 * Math.sin(Math.PI * share);
      leg.solve();
    });
  }

  private express(): void {
    const { bearing, creature } = this;
    const { figure } = creature;
    figure.morph('open', saturate(bearing.jaw));
    figure.morph('snarl', saturate(bearing.snarl));
    figure.morph('strain', saturate(bearing.strain));
    figure.morph('press', saturate(bearing.press));
    figure.morph('lid', saturate(bearing.lid));
    figure.morph('grip', clamp(Math.max(bearing.long.wrap, bearing.short.wrap), 0, 1));
    figure.morph('tense', saturate(bearing.tense));
    figure.morph('breath', saturate(bearing.breath));
  }

  get chest(): Joint {
    return this.spine[2];
  }
}
