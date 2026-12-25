import { Matrix4, type Object3D, Quaternion, Vector3 } from 'three';
import { clamp, damp, noise2, saturate, smoothstep } from '../core/math';
import { type BodyPose, RagdollJoint as J, type RideState, type RiderPose } from '../core/types';
import { felt } from '../chase/feel/felt';
import type { LeverReach } from './LeverReach';
import { type ArmPose, type FingerPose, RiderArm } from './RiderArm';
import { limitTurn, makeFrame } from './riderIk';
import { RiderLeg } from './RiderLeg';
import type { RiderSkeleton } from './RiderSkeleton';
import { type RigSource, toVector } from './riderRigData';

const ACROSS = new Vector3(1, 0, 0);
const CHEST_STOOP = 0.45;
const NECK_LIMIT = 1.2;
const PEG_CONTACT = new Vector3(0.004, -0.107, -0.07);
const SOLE_DROP = 0.107;
const INHALE = 0.4;
const BREATH_RISE = 0.0021;
const CLENCH_RISE = 0.03;
const CLENCH_REACH = 0.016;
const CROUCH_REACH = 0.055;
const CROUCH_SINK = 0.045;
const HEAVE_RISE = 0.009;
const WRIST_HELP = (12 * Math.PI) / 180;
const CLUTCH_HAND: readonly [FingerPose, FingerPose] = [
  { cover: 1, touch: 1 },
  { cover: 1, touch: 1 },
];

const pointA = new Vector3();
const pointB = new Vector3();
const pointC = new Vector3();
const turnA = new Quaternion();
const turnB = new Quaternion();

class Spring {
  value = 0;
  velocity = 0;

  constructor(private readonly frequency: number, private readonly damping: number) {}

  step(target: number, dt: number): number {
    const omega = this.frequency * Math.PI * 2;
    const steps = Math.max(1, Math.ceil(dt / 0.006));
    const h = dt / steps;

    for (let i = 0; i < steps; i++) {
      this.velocity += (omega * omega * (target - this.value) - 2 * this.damping * omega * this.velocity) * h;
      this.value += this.velocity * h;
    }

    return this.value;
  }

  rest(): void {
    this.value = 0;
    this.velocity = 0;
  }
}

interface Stance {
  share: number;
  planted: boolean;
}

class ArmLoad {
  readonly shoulder = new Spring(1.7, 0.78);
  readonly elbow = new Spring(3.3, 0.5);
  readonly wrist = new Spring(7.5, 0.55);

  step(shoulder: number, elbow: number, wrist: number, dt: number): void {
    this.shoulder.step(shoulder, dt);
    this.elbow.step(elbow, dt);
    this.wrist.step(wrist, dt);
  }

  rest(): void {
    this.shoulder.rest();
    this.elbow.rest();
    this.wrist.rest();
  }
}

export class RiderBody {
  readonly arms: [RiderArm, RiderArm];
  readonly legs: [RiderLeg, RiderLeg];

  private readonly pelvis: Vector3;
  private readonly lumbar: Vector3;
  private readonly thorax: Vector3;
  private readonly nape: Vector3;
  private readonly skull: Vector3;
  private readonly shoulderCenter = new Vector3();
  private readonly spineFrame = new Quaternion();
  private readonly hipsFrame = new Quaternion();
  private readonly chestFrame = new Quaternion();

  private readonly hang = new Spring(1.5, 0.95);
  private readonly brace = new Spring(2.2, 0.8);
  private readonly bounce = new Spring(3.1, 0.34);
  private readonly sway = new Spring(2.6, 0.4);
  private readonly heave = new Spring(1.25, 0.9);
  private readonly loads: [ArmLoad, ArmLoad] = [new ArmLoad(), new ArmLoad()];
  private readonly stances: [Stance, Stance] = [
    { share: 0, planted: false },
    { share: 0, planted: false },
  ];

  private readonly hipsTurn = new Quaternion();
  private readonly spineTurn = new Quaternion();
  readonly chestTurn = new Quaternion();
  private readonly neckTurn = new Quaternion();
  private readonly headTurn = new Quaternion();
  private readonly hipsPoint = new Vector3();
  private readonly spinePoint = new Vector3();
  private readonly chestPoint = new Vector3();
  private readonly neckPoint = new Vector3();
  private readonly headPoint = new Vector3();
  private readonly target = new Vector3();
  private readonly pole = new Vector3();
  private readonly ankle = new Vector3();
  private readonly hip = new Vector3();
  private readonly local: Vector3[] = Array.from({ length: 16 }, () => new Vector3());
  private readonly grips: ArmPose = { throttle: 0, pull: 0, fingers: CLUTCH_HAND, tension: 0.5, loosen: 0, flex: 0 };
  private pedal = 0;
  private toeLift = 0;
  private shiftWay = 1;
  private shiftBefore = 0;
  private tuck = 0;
  private breath = 0;
  private lungs = 0;

  constructor(rig: RigSource, private readonly bones: RiderSkeleton) {
    this.pelvis = toVector(rig.trunk.pelvis);
    this.lumbar = toVector(rig.trunk.lumbar);
    this.thorax = toVector(rig.trunk.thorax);
    this.nape = toVector(rig.trunk.neck);
    this.skull = toVector(rig.trunk.head);
    this.arms = [new RiderArm(rig, -1, bones), new RiderArm(rig, 1, bones)];
    this.legs = [new RiderLeg(rig, -1, bones), new RiderLeg(rig, 1, bones)];

    this.shoulderCenter.addVectors(this.arms[0].bindShoulder, this.arms[1].bindShoulder).multiplyScalar(0.5);
    makeFrame(pointA.subVectors(this.shoulderCenter, this.pelvis), ACROSS, this.spineFrame).invert();
    makeFrame(pointA.subVectors(this.lumbar, this.pelvis), ACROSS, this.hipsFrame).invert();
    makeFrame(pointA.set(0, Math.cos(CHEST_STOOP), -Math.sin(CHEST_STOOP)), ACROSS, this.chestFrame).invert();
  }

  reset(): void {
    for (const spring of [this.hang, this.brace, this.bounce, this.sway, this.heave, ...this.loads]) {
      spring.rest();
    }

    for (const limb of [...this.arms, ...this.legs]) {
      limb.settle();
    }
  }

  ride(pose: RiderPose, reach: LeverReach, gripLeft: Object3D, gripRight: Object3D, inverse: Matrix4, state: RideState | undefined, dt: number): void {
    const lean = state?.lean ?? 0;
    const hang = this.hang.step(clamp(lean / 0.72, -1, 1), dt);
    const brace = this.brace.step(clamp(-(state?.accel ?? 0) / 8.5, -0.6, 1.1), dt);
    const jolt = Math.max(state?.front.impact ?? 0, state?.rear.impact ?? 0);
    const knock = (state?.scrape.impulse ?? 0) * -(state?.scrape.side ?? 0);
    this.tuck = damp(this.tuck, saturate(state?.tuck ?? 0), 7, dt);

    const bounce = clamp(this.bounce.step(-jolt * 0.03, dt), -0.045, 0.035);
    const sway = clamp(this.sway.step(clamp(knock, -1, 1) * 0.04 - (state?.wobble ?? 0) * 0.004, dt), -0.05, 0.05);
    const standing = this.updateStances(state, lean, dt);

    this.breathe(state?.speed ?? 0, dt);
    this.loadArms(state, brace, dt);
    this.placeHips(hang, brace, bounce, sway, standing);
    this.grips.throttle = saturate(state?.throttle ?? pose.throttle);
    this.grabGrips(pose, reach, gripLeft, gripRight, inverse, hang, brace, bounce, sway, standing, dt);
    this.placeTrunk(hang, lean);
    this.bendArms(hang, brace, inverse);
    this.rideLegs(state, hang, brace, lean, dt);
    this.placeSpine();
  }

  private breathe(speed: number, dt: number): void {
    this.breath = (this.breath + dt * (0.2 + 0.11 * noise2(this.breath * 1.7, 3, 71))) % 4096;
    const cycle = this.breath % 1;
    const filled = cycle < INHALE ? smoothstep(0, INHALE, cycle) : 1 - smoothstep(INHALE + 0.04, 0.96, cycle);
    const depth = 0.6 + 0.6 * noise2(Math.floor(this.breath) * 0.73, 9, 71);
    this.lungs = damp(this.lungs, filled * depth * (1 - 0.8 * smoothstep(1, 8, speed)), 6, dt);
  }

  private loadArms(state: RideState | undefined, brace: number, dt: number): void {
    const travel = -((state?.forkTravel ?? 0) + (state?.shockTravel ?? 0)) / 2;
    const lag = clamp(this.heave.step(travel, dt) - travel, -0.05, 0.05);
    const front = state?.front.impact ?? 0;
    const rear = state?.rear.impact ?? 0;
    const steer = state?.steerAngle ?? 0;
    const side = (state?.lateralAccel ?? 0) / 9.81;
    const drive = Math.max(0, (state?.accel ?? 0) / 8);
    const stop = Math.max(0, brace);

    this.loads.forEach((load, i) => {
      const sign = i === 0 ? -1 : 1;
      const pressed = clamp(steer * sign * 1.6 - side * sign * 0.35, -1, 1);

      load.step(
        lag * 0.75 - rear * 0.006 - stop * 0.006,
        stop * 0.034 + front * 0.042 + lag * 0.5 + pressed * 0.012 - drive * 0.014,
        stop * 0.045 + front * 0.05 + pressed * 0.012 - drive * 0.02,
        dt,
      );
    });
  }

  private updateStances(state: RideState | undefined, lean: number, dt: number): number {
    if (!state) return 0;

    const slow = Math.abs(state.speed) < 0.9;
    const fast = Math.abs(state.speed) > 1.7 || (state.throttle > 0.25 && state.speed > 0.7);
    const [left, right] = this.stances;

    if (slow && !left.planted && !right.planted) {
      (lean < -0.05 ? right : left).planted = true;
    }

    if (fast) {
      left.planted = false;
      right.planted = false;
    }

    for (const stance of this.stances) {
      const goal = stance.planted ? 1 : 0;
      stance.share = clamp(stance.share + Math.sign(goal - stance.share) * dt * 2.6, 0, 1);
    }

    return smoothstep(0, 1, right.share) - smoothstep(0, 1, left.share);
  }

  private placeHips(hang: number, brace: number, bounce: number, sway: number, standing: number): void {
    const stood = Math.abs(standing);
    this.hipsPoint.copy(this.pelvis);
    this.hipsPoint.x += -hang * 0.05 + sway * 0.4 + standing * 0.05;
    this.hipsPoint.y += bounce * 0.8 - Math.abs(hang) * 0.006 - this.tuck * 0.012 - stood * 0.014;
    this.hipsPoint.z += -brace * 0.018 + this.tuck * 0.022 - stood * 0.055;
  }

  private grabGrips(
    pose: RiderPose,
    reach: LeverReach,
    gripLeft: Object3D,
    gripRight: Object3D,
    inverse: Matrix4,
    hang: number,
    brace: number,
    bounce: number,
    sway: number,
    standing: number,
    dt: number,
  ): void {
    this.arms.forEach((arm, i) => {
      const inside = saturate(-hang * arm.sign);
      const outside = saturate(hang * arm.sign);
      const { grips, target } = this;
      const load = this.loads[i];
      target.copy(i === 0 ? pose.shoulderLeft : pose.shoulderRight);
      target.x += -hang * 0.032 + sway + standing * 0.02;
      target.y += this.lungs * BREATH_RISE + bounce * 0.4 + load.shoulder.value - inside * 0.03 + outside * 0.012 - this.tuck * 0.03;
      target.z += this.lungs * BREATH_RISE * 0.6 - this.tuck * 0.03 - inside * 0.012 + Math.max(0, brace) * 0.008;
      target.add(felt.shoulders[i]);
      target.y += felt.clench * CLENCH_RISE + felt.heave * HEAVE_RISE - felt.crouch * CROUCH_SINK;
      target.z -= felt.clench * CLENCH_REACH + felt.crouch * CROUCH_REACH;
      grips.pull = i === 0 ? reach.clutch : reach.pull;
      grips.fingers = i === 0 ? CLUTCH_HAND : reach.fingers;
      grips.tension = saturate(pose.grip + Math.max(0, felt.clench) * 0.4 + load.elbow.value * 5 - (i === 0 ? 0 : 0.16 * Math.sin(Math.PI * reach.cover)));
      grips.loosen = i === 0 ? 0 : reach.loosen;
      grips.flex = clamp(load.wrist.value * 0.5, -0.03, 0.03) + felt.flinch[i] * 0.75 + felt.tremor[i] + (i === 0 ? 0 : WRIST_HELP * Math.sin(Math.PI * reach.cover ** 0.8) ** 2);
      arm.grab(grips, target, i === 0 ? gripLeft : gripRight, inverse, dt);
    });
  }

  private placeTrunk(hang: number, lean: number): void {
    const [left, right] = this.arms;
    const center = pointA.addVectors(left.shoulder, right.shoulder).multiplyScalar(0.5);
    const across = pointB.subVectors(right.shoulder, left.shoulder).normalize();
    makeFrame(pointC.subVectors(center, this.hipsPoint), across, this.chestTurn).multiply(this.spineFrame);
    this.hipsTurn.identity().slerp(this.chestTurn, 0.3);
    this.spineTurn.copy(this.hipsTurn).slerp(this.chestTurn, 0.55);
    this.chestPoint.subVectors(this.thorax, this.shoulderCenter).applyQuaternion(this.chestTurn).add(center);

    const nod = this.tuck * 0.1 - this.bounce.value * 1.2;
    this.headTurn.setFromAxisAngle(pointC.set(0, 0, 1), -lean * 0.55);
    this.headTurn.multiply(turnA.setFromAxisAngle(pointC.set(0, 1, 0), hang * 0.24));
    this.headTurn.multiply(turnA.setFromAxisAngle(ACROSS, nod));
    this.neckTurn.copy(this.chestTurn).slerp(this.headTurn, 0.5);
  }

  private placeSpine(): void {
    const { bones } = this;
    this.spinePoint.subVectors(this.lumbar, this.pelvis).applyQuaternion(this.hipsTurn).add(this.hipsPoint);
    this.neckPoint.subVectors(this.nape, this.thorax).applyQuaternion(this.chestTurn).add(this.chestPoint);
    this.headPoint.subVectors(this.skull, this.nape).applyQuaternion(this.neckTurn).add(this.neckPoint);
    bones.place(0, this.hipsTurn, this.hipsPoint);
    bones.place(1, this.spineTurn, this.spinePoint);
    bones.place(2, this.chestTurn, this.chestPoint);
    bones.place(3, this.neckTurn, this.neckPoint);
    bones.place(4, this.headTurn, this.headPoint);
  }

  private bendArms(hang: number, brace: number, inverse: Matrix4): void {
    const push = Math.max(0, brace);

    this.arms.forEach((arm, i) => {
      const give = this.loads[i].elbow.value + felt.flinch[i] * 2;
      const inside = saturate(-hang * arm.sign);
      const outside = saturate(hang * arm.sign);
      const wide = 0.85 - 0.4 * felt.clench - 0.22 * inside - 0.12 * this.tuck + 0.22 * push;
      this.pole.set((wide + give * 3) * arm.sign, -0.5 - 0.6 * inside + 0.26 * outside - 0.22 * this.tuck + 0.16 * push - give * 4, 0.2);
      arm.ride(this.pole, inverse, this.chestTurn);
    });
  }

  private rideLegs(state: RideState | undefined, hang: number, brace: number, lean: number, dt: number): void {
    this.pedal = damp(this.pedal, saturate(state ? Math.max(state.brakeRear, state.brake * 0.35) : 0), 16, dt);
    const shifting = state?.shifting ?? 0;
    if (shifting > 0 && this.shiftBefore <= 0) this.shiftWay = (state?.throttle ?? 0) > 0.15 ? 1 : -1;
    this.shiftBefore = shifting;
    this.toeLift = damp(this.toeLift, shifting > 0 ? Math.sin(Math.PI * shifting) * this.shiftWay : 0, 34, dt);

    this.legs.forEach((leg, i) => {
      const share = smoothstep(0, 1, this.stances[i].share);
      const work = i === 1 ? -0.1 * this.pedal : 0.15 * this.toeLift;
      const pitch = work * (1 - share) - 0.2 * share;
      const inside = saturate(-hang * leg.sign);

      turnA.setFromAxisAngle(ACROSS, pitch);
      pointA.set(PEG_CONTACT.x * leg.sign, PEG_CONTACT.y, PEG_CONTACT.z).add(leg.bindAnkle);
      this.ankle.subVectors(leg.bindAnkle, pointA).applyQuaternion(turnA).add(pointA);
      this.ankle.z -= i === 0 ? Math.abs(this.toeLift) * 0.012 : this.pedal * 0.008;

      if (share > 0) {
        const x = leg.sign * 0.345;
        const lift = Math.sin(Math.PI * share);
        pointB.set(x, SOLE_DROP + 0.032 - x * Math.tan(lean), 0.17);
        this.ankle.lerp(pointB, share);
        this.ankle.x += leg.sign * 0.05 * lift;
        this.ankle.y += 0.05 * lift;
        turnA.premultiply(turnB.setFromAxisAngle(pointB.set(0, 1, 0), -leg.sign * 0.16 * share));
      }

      this.pole.copy(leg.bindPole);
      this.pole.x += leg.sign * (0.5 * inside + 0.2 * share - 0.1 * this.tuck - 0.1 * Math.max(0, brace));
      this.hip.subVectors(leg.bindHip, this.pelvis).applyQuaternion(this.hipsTurn).add(this.hipsPoint);
      leg.ride(this.hipsTurn, this.hip, this.ankle, turnA, i === 1 ? 0 : 0.1 * this.toeLift, this.pole);
    });
  }

  fall(joints: readonly Vector3[], head: BodyPose, dt: number): void {
    const p = this.local;
    const origin = joints[J.Pelvis];

    for (let i = 0; i < p.length; i++) {
      p[i].subVectors(joints[i], origin);
    }

    pointA.subVectors(p[J.Chest], p[J.Pelvis]).normalize();
    pointB.subVectors(p[J.HipRight], p[J.HipLeft]);
    makeFrame(pointA, pointB, this.hipsTurn).multiply(this.hipsFrame);

    pointC.subVectors(p[J.Neck], p[J.Chest]).normalize().multiplyScalar(0.62).addScaledVector(pointA, 0.38);
    pointB.subVectors(p[J.ShoulderRight], p[J.ShoulderLeft]);
    makeFrame(pointC, pointB, this.chestTurn).multiply(this.chestFrame);
    this.spineTurn.copy(this.hipsTurn).slerp(this.chestTurn, 0.5);

    this.headTurn.copy(this.chestTurn).invert().multiply(head.quaternion);
    limitTurn(this.headTurn, NECK_LIMIT).premultiply(this.chestTurn);
    this.neckTurn.copy(this.chestTurn).slerp(this.headTurn, 0.5);

    this.hipsPoint.addVectors(p[J.HipLeft], p[J.HipRight]).multiplyScalar(0.5);
    this.placeColumn();
    pointA.subVectors(p[J.Neck], this.neckPoint).multiplyScalar(0.55);
    this.hipsPoint.add(pointA);
    this.placeColumn();
    this.placeSpine();

    this.arms.forEach((arm, i) => {
      const elbow = p[i === 0 ? J.ElbowLeft : J.ElbowRight];
      const wrist = p[i === 0 ? J.HandLeft : J.HandRight];
      this.target.subVectors(arm.bindShoulder, this.thorax).applyQuaternion(this.chestTurn).add(this.chestPoint);
      this.pole.subVectors(elbow, this.target).normalize();
      pointC.copy(this.target).addScaledVector(this.pole, arm.upperLength);
      this.ankle.subVectors(wrist, pointC).normalize();
      arm.fall(this.target, this.pole, this.ankle, this.chestTurn, dt);
    });

    this.legs.forEach((leg, i) => {
      this.hip.subVectors(leg.bindHip, this.pelvis).applyQuaternion(this.hipsTurn).add(this.hipsPoint);
      leg.fall(this.hipsTurn, this.hip, p[i === 0 ? J.KneeLeft : J.KneeRight], p[i === 0 ? J.FootLeft : J.FootRight], dt);
    });
  }

  private placeColumn(): void {
    this.spinePoint.subVectors(this.lumbar, this.pelvis).applyQuaternion(this.hipsTurn).add(this.hipsPoint);
    this.chestPoint.subVectors(this.thorax, this.lumbar).applyQuaternion(this.spineTurn).add(this.spinePoint);
    this.neckPoint.subVectors(this.nape, this.thorax).applyQuaternion(this.chestTurn).add(this.chestPoint);
  }
}
