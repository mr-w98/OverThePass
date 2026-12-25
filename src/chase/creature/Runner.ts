import { type Matrix4, Quaternion, Vector3 } from 'three';
import { clamp, damp, hash2, lerp, saturate, smoothstep, wrapAngle } from '../../core/math';
import { signedAngle } from '../../rider/riderIk';
import { Attack, CueKind, type HuntCue, type HuntState, Limb, Phase, Reel } from '../hunt/types';
import { clamber, cling, drag, fetch, follow, gather, grope, hurl, leap, loom, type Sprawl, sprint, stumble, swipeStrike, swipeWind, toss, tripAt, tumble } from './acts';
import { Arm, HANDS } from './Arm';
import { BikeGrip } from './BikeGrip';
import { Carry } from './Carry';
import type { Figure } from './Figure';
import { bladeLift, creep, crouch, gallop, stanceFoot, type Swing, swingFoot, swingHand } from './gait';
import { Leg } from './Leg';
import { Neck } from './Neck';
import { Ch, createPose, mix, type Pose, set3 } from './pose';
import { PostGrip } from './PostGrip';
import { DIGITS, type Joint, type Skeleton } from './Skeleton';
import { FOOTING, landingAt, widthAt } from './stance';
import { Strands } from './Strands';

const UP = new Vector3(0, 1, 0);
const DOWN = new Vector3(0, -1, 0);
const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);
const FEET = [Limb.FootLeft, Limb.FootRight] as const;
const LIMBS = [Limb.FootLeft, Limb.FootRight, Limb.Hand] as const;
const RELEASE = 11;
const PASSES = 5;
const SWIVEL = 13;
const SCRAPE = 0.74;
const LEAD = 0.055;
const WRAPPED = [1.35, 1.7, 1.2] as const;
const CLEARANCE = 0.012;
const SETTLE = 10;
const GAZE = 9;
const LOCKED = 40;
const FULL_JAW = 0.5236;
const LONGEST = 0.58;
const DIVE = 1.15;
const STOOP = 0.12;
const EARLY = 0.35;
const SLACKEST = 0.5;
const SQUAT = 0.42;
const LUNGE = 48;
const GLIDE = 20;
const LUNGE_BACK = 7;
const EASES = 2.4;
const TUCK = 0.34;
const ASTRAY = 0.8;
const MOST_EYE = 0.45;
const SWING_FOR = 0.34;
const PAST_SWING = 0.13;
const FOLLOW_FOR = 0.55;
const LIGHT = 0.7;
const PAST = 0.36;
const SCREAM_FOR = 1.1;
const TRIP_FOR = 0.6;
const FLICK_EVERY = 7.3;
const HANGING = [0.13, 0.215] as const;
const FURTHEST_HANG = 0.75;
const NAILS = [0.75, 1.35] as const;
const ANGLES: readonly Ch[] = [Ch.HipYaw, Ch.HipRoll, Ch.HipPitch, Ch.HipTwist, Ch.ChestYaw, Ch.ChestRoll, Ch.ChestPitch, Ch.ChestTwist];
const FREED: readonly Ch[] = [Ch.LeftFree, Ch.RightFree, Ch.ShortOpen];
const BULK: readonly (readonly [joint: string, radius: number])[] = [
  ['pelvis', 0.12],
  ['spine1', 0.1],
  ['spine2', 0.11],
  ['chest', 0.13],
  ['neck1', 0.07],
  ['claviL', 0.06],
  ['claviR', 0.06],
];

const turnA = new Quaternion();
const turnB = new Quaternion();
const turnC = new Quaternion();
const need = new Vector3();
const spot = new Vector3();
const way = new Vector3();
const palmWay = new Vector3();
const start = new Vector3();
const end = new Vector3();
const restAt = new Vector3();
const restFacing = new Quaternion();
const swing: Swing = { heel: 0, toes: 0, fore: 0, rise: 0 };

export const attitude = (yaw: number, roll: number, pitch: number, twist: number, out: Quaternion): Quaternion => {
  out.setFromAxisAngle(Y, yaw);
  out.multiply(turnA.setFromAxisAngle(Z, roll));
  out.multiply(turnA.setFromAxisAngle(X, -pitch));

  return out.multiply(turnA.setFromAxisAngle(Y, twist));
};

export class Runner {
  readonly legs: readonly [Leg, Leg];
  readonly arm: Arm;
  readonly short: Arm;
  readonly neck: Neck;
  readonly pose: Pose = createPose();
  readonly gaze = new Vector3(0, 1.3, -10);
  readonly view = new Vector3(0, 0, -1);

  private readonly pelvis: Joint;
  private readonly spine: readonly [Joint, Joint];
  private readonly chest: Joint;
  private readonly head: Joint;
  private readonly jaw: Joint;
  private readonly eyes: readonly [Joint, Joint];
  private readonly strands: Strands;
  readonly postGrip = new PostGrip();
  adjust: ((pose: Pose) => void) | null = null;
  readonly bikeGrip = new BikeGrip();
  private readonly bulk: readonly (readonly [joint: Joint, radius: number])[];
  private readonly other = createPose();
  private readonly shown = createPose();
  private readonly owed = createPose();
  readonly slack = new Vector3();
  readonly lunge = new Vector3();
  private readonly tether = new Vector3();
  private readonly throat = new Vector3();
  private readonly hipFacing = new Quaternion();
  private readonly chestFacing = new Quaternion();
  private readonly watched = new Vector3(0, 1.3, -10);
  private readonly wanted = new Vector3(0, 1.3, -10);
  private readonly grabAt = new Vector3();
  private readonly shortAt = new Vector3();
  private readonly palmCarry = new Carry(11);
  private readonly shortCarry = new Carry(13);
  private readonly reached = new Vector3();
  private readonly goal = new Vector3();
  private leapt = 1;
  private elbowOwed = 0;
  private regular = true;
  private readonly clutch = { reach: 0, close: 0, at: new Vector3() };
  private readonly sprawl: Sprawl = { hop: 0, clamp: 0, claw: 0, clawF: 0 };
  private clock = 0;
  private hold = 0;
  private grab = 0;
  private shortGrab = 0;
  private jolt = 0;
  private wasHeld = false;
  private key = -1;
  private fresh = true;
  private moved = false;
  private shortMoved = false;
  private handT = 0;
  private lifted = false;
  private missed = false;
  private kept = false;
  private dive = 0;
  private thrown = 0;
  private brisk = 1;
  private still = 0;
  private screamed = SCREAM_FOR;
  private tripped = TRIP_FOR;
  private tripSide = 1;
  private tripForce = 0;
  private readonly leaves = [new Vector3(), new Vector3(), new Vector3()] as const;
  private readonly passed = [1, 1, 1];
  private readonly stood = [false, false, false];
  private readonly swivel = new Vector3(0.7, 0, 0.6);
  private posedHand = false;
  private posedFeet = false;
  private slid = 0;
  private aloft = false;
  private flung = 0;
  private clung = 0;
  private nailed = 0;
  beside = 0;
  grasping = 0;
  private stare = 1;
  private slidSide = 1;

  constructor(readonly skeleton: Skeleton, private readonly toRoot: Matrix4) {
    const joint = skeleton.find;
    this.legs = [new Leg(skeleton, 'L'), new Leg(skeleton, 'R')];
    this.arm = new Arm(skeleton, 'R');
    this.short = new Arm(skeleton, 'L');
    this.neck = new Neck(skeleton);
    this.pelvis = joint('pelvis');
    this.spine = [joint('spine1'), joint('spine2')];
    this.chest = joint('chest');
    this.head = joint('head');
    this.jaw = joint('jaw');
    this.eyes = [joint('eyeL'), joint('eyeR')];
    this.strands = new Strands(skeleton);
    this.throat.subVectors(joint('neck1').rest, this.chest.rest);
    this.bulk = BULK.map(([name, radius]) => [joint(name), radius]);
  }

  reset(): void {
    this.slack.set(0, 0, 0);
    this.lunge.set(0, 0, 0);
    this.tether.set(0, 0, 0);
    this.owed.fill(0);
    this.strands.reset();
    this.neck.reset();
    this.postGrip.reset();
    this.bikeGrip.forget();
    this.neck.pinned = 0;
    this.grasping = 0;
    this.flung = 0;
    this.beside = 0;
    this.stare = 1;
    this.palmCarry.reset();
    this.shortCarry.reset();
    this.handT = 0;
    this.elbowOwed = 0;
    this.clock = 0;
    this.hold = 0;
    this.jolt = 0;
    this.wasHeld = false;
    this.key = -1;
    this.fresh = true;
    this.screamed = SCREAM_FOR;
    this.tripped = TRIP_FOR;
  }

  heed(cues: readonly HuntCue[]): void {
    for (const { kind, side, strength } of cues) {
      if (kind === CueKind.Scream) this.screamed = 0;
      if (kind === CueKind.Loosen) this.flung = 1;

      if (kind === CueKind.Stumble) {
        this.tripped = 0;
        this.tripSide = side || 1;
        this.tripForce = strength;
      }
    }
  }

  dress(figure: Figure): void {
    const { pose, clock } = this;
    figure.morph('open', saturate(pose[Ch.Jaw]));
    figure.morph('snarl', saturate(pose[Ch.Snarl]));
    figure.morph('strain', saturate(pose[Ch.Strain]));
    figure.morph('press', saturate(pose[Ch.Press]));
    figure.morph('lid', saturate(pose[Ch.Lid]));
    figure.morph('grip', saturate(pose[Ch.Grip]));
    figure.morph('tense', saturate(pose[Ch.Tense]));
    figure.morph('breath', 0.5 + 0.5 * Math.sin(clock * 7.4));
  }

  update(hunt: Readonly<HuntState>, dt: number): void {
    this.clock += dt;
    this.leapt = 0.3 + 45 * dt;
    const lock = hunt.phase === Phase.Striking || hunt.phase === Phase.Gripping ? LOCKED : GAZE;
    this.attend(hunt, dt);
    this.watched.lerp(this.wanted, this.fresh ? 1 : 1 - Math.exp(-lock * dt));
    this.postGrip.follow(hunt, this.toRoot, dt);
    this.compose(hunt, dt);
    this.adjust?.(this.pose);
    this.settle(hunt, dt);
    this.tip(hunt.lean);
    this.trunk(hunt, dt);
    this.neck.solve(this.chest, this.pose, this.watched, this.lunge, dt);
    this.finish(hunt, dt);
    this.fresh = false;
  }

  private attend(hunt: Readonly<HuntState>, dt: number): void {
    const { gaze, wanted, neck } = this;
    const beside = hunt.phase === Phase.Abreast;
    this.beside = damp(this.beside, beside ? smoothstep(3, 0.4, hunt.gap) : 0, beside ? 7 : 4, dt);
    this.stare = beside ? Math.max(hunt.leer, hunt.gap > 2.4 && hunt.leer <= 0 ? 0 : this.stare * (hunt.since < 0.5 ? Math.exp(-6 * dt) : 1)) : damp(this.stare, 1, 6, dt);
    wanted.copy(gaze);
    if (this.stare < 1) wanted.lerp(spot.set(-0.3 * hunt.side, 1.15, -7), 1 - this.stare);

    neck.pin.copy(gaze);
    const close = smoothstep(0, 1, hunt.leer);
    const aside = -hunt.side * lerp(1.32, 0.56, close);
    const ahead = lerp(1.95, 0.8, close);
    way.copy(this.view).setY(0).normalize();
    neck.pin.x += way.x * ahead - way.z * aside;
    neck.pin.z += way.z * ahead + way.x * aside;
    neck.pin.y -= lerp(0.1, 0.09, close);
  }

  private compose(hunt: Readonly<HuntState>, dt: number): void {
    const { pose, other } = this;
    const { phase, attack, wind, strike, speed, stride } = hunt;
    const withheld = hunt.limbs[Limb.Hand].withheld || (attack === Attack.Throw && hunt.missile.held);
    this.hold = damp(this.hold, withheld ? 1 : 0, withheld ? 7 : 13, dt);
    const tumbling = phase === Phase.Reeling && hunt.reel === Reel.Tumble;
    const grappling = this.wrestles(hunt);
    this.aloft = grappling && hunt.climb > 0.22;
    this.grasping = damp(this.grasping, grappling ? 1 : 0, grappling ? 30 : 9, dt);
    this.flung = damp(this.flung, 0, 3.6, dt);
    this.posedFeet = tumbling || this.aloft || (phase === Phase.Gripping && !grappling) || phase === Phase.Captured || (phase === Phase.Striking && attack === Attack.Pounce);
    this.posedHand = this.posedFeet || grappling || withheld || (phase === Phase.Striking && attack === Attack.Swipe);
    this.regular = (phase === Phase.Chasing || phase === Phase.Flanking) && this.hold < 0.02;
    this.brisk = smoothstep(4.5, 9.5, speed);
    this.still = 1 - smoothstep(0.2, 1.6, speed);
    this.grab = 0;
    this.shortGrab = 0;
    this.sprawl.clamp = 0;
    this.sprawl.claw = 0;
    this.clutch.reach = 0;
    this.dive = 0;
    this.slid = 0;

    this.depart(hunt);
    pose.fill(0);
    gallop(stride, speed, this.hold, pose);

    if (this.brisk < 1) {
      other.fill(0);
      creep(stride, other);
      mix(pose, other, 1 - this.brisk);
    }

    if (this.still > 0) {
      other.fill(0);
      crouch(this.clock, other);
      mix(pose, other, this.still);
    }

    const hand = hunt.limbs[Limb.Hand];
    const landed = this.grounded(hunt, Limb.Hand);
    this.handT = landed ? 0 : hand.withheld ? Math.max(this.handT, this.swung(hunt, Limb.Hand)) : this.swung(hunt, Limb.Hand);
    swingHand(landed ? 1 : this.handT, this.brisk, pose);
    pose[Ch.LeftHeel] = 0.8;
    pose[Ch.RightHeel] = 0.8;
    pose[Ch.Jaw] = 0.1 + 0.2 * Math.max(0, Math.sin((stride - 0.44) * Math.PI * 2)) + 0.06 * Math.sin(this.clock * 3.1);
    pose[Ch.Snarl] = 0.25;
    this.flick(hunt.time);

    if (hunt.rush > 0.01 && this.beside < 0.5) sprint(pose, hunt.rush * (1 - 2 * this.beside), this.clock);
    if (this.beside > 0.01) loom(pose, this.beside, hunt.leer, hunt.side, this.clock);

    if (phase === Phase.Winding) this.brace(hunt);
    else if (phase === Phase.Striking) this.attack(hunt, dt);
    else if (phase === Phase.Reeling) this.reel(hunt);
    else if (phase === Phase.Gripping || phase === Phase.Captured) this.seize(hunt);

    this.jolt = damp(this.jolt, 0, 6, dt);
    if (hunt.missile.held && !this.wasHeld) this.jolt = 1;
    this.wasHeld = hunt.missile.held;

    this.tripped += dt;
    if (this.tripped < TRIP_FOR && phase !== Phase.Reeling) {
      stumble(pose, this.tripped / TRIP_FOR, this.tripSide, this.tripForce * 1.2);
      this.slid = tripAt(this.tripped / TRIP_FOR) * this.tripForce;
      this.slidSide = this.tripSide;
    }

    this.screamed += dt;

    if (this.screamed < SCREAM_FOR) {
      const loud = smoothstep(0, 0.08, this.screamed) * (1 - smoothstep(0.65, SCREAM_FOR, this.screamed));
      pose[Ch.Jaw] = Math.max(pose[Ch.Jaw], loud);
      pose[Ch.Snarl] = Math.max(pose[Ch.Snarl], loud);
      pose[Ch.Strain] = Math.max(pose[Ch.Strain], loud);
      pose[Ch.HeadNod] += (0.28 + 0.03 * Math.sin(this.clock * 61)) * loud;
    }

    if (phase === Phase.Striking && attack === Attack.Swipe) this.grab = smoothstep(0, 0.32, strike);
    if (attack === Attack.Snatch && phase !== Phase.Gripping) this.grab = phase === Phase.Striking ? 1 : this.hold * smoothstep(0.1, 0.7, wind);
    if (phase === Phase.Winding && attack === Attack.Throw) this.grab = hunt.missile.held ? 1 : this.hold * smoothstep(0.02, 0.14, wind);
    if (phase === Phase.Striking && attack === Attack.Throw && hunt.missile.held) this.grab = 1;
    if (this.grab > 0 && this.shortGrab <= 0) {
      if (hunt.missile.held) this.grabAt.copy(this.postGrip.hand);
      else this.grabAt.copy(hunt.hand).applyMatrix4(this.toRoot);
    }

    if (this.clutch.reach > 0) {
      this.grab = this.clutch.reach;
      this.grabAt.copy(this.clutch.at);
    }
  }

  private flick(time: number): void {
    const { pose } = this;
    const turn = Math.floor(time / FLICK_EVERY);
    if (hash2(turn, 17) > 0.6) return;

    const age = time - turn * FLICK_EVERY - 1 - hash2(turn, 29) * 4.6;
    const last = 0.26 + 0.42 * hash2(turn, 43);
    const over = smoothstep(0, 0.07, age) * (1 - smoothstep(last, last + 0.1, age));
    pose[Ch.HeadTilt] *= 1 - 1.86 * over;
  }

  private brace(hunt: Readonly<HuntState>): void {
    const { pose, hold, clock } = this;
    const { attack, wind, side } = hunt;

    if (attack === Attack.Swipe) swipeWind(pose, wind, hold, side, clock);
    else if (attack === Attack.Pounce) gather(pose, wind, hold, clock);
    else if (attack === Attack.Snatch) grope(pose, wind, hold, clock);
    else if (hunt.missile.held) drag(pose, wind, this.jolt);
    else fetch(pose, wind, hold, side);
  }

  private attack(hunt: Readonly<HuntState>, dt: number): void {
    const { pose, clock, toRoot, chest } = this;
    const { attack, strike, since, side } = hunt;

    if (attack === Attack.Swipe) {
      spot.copy(hunt.hand).applyMatrix4(toRoot);
      const past = strike < 1 ? 0 : saturate((since - SWING_FOR) / PAST_SWING);
      swipeStrike(pose, strike, past, side, spot, chest.point);

      if (hunt.wind < LIGHT) {
        pose[Ch.Grip] = 0.15;
        pose[Ch.Jaw] = 0.35;
      } else {
        this.sweep(strike, past);
      }
    } else if (attack === Attack.Pounce) {
      const over = strike < 1 ? 0 : 1 - saturate(hunt.lift / PAST);
      way.subVectors(this.gaze, chest.point);
      leap(pose, strike, over, hunt.lift, Math.atan2(-way.x, -way.z), clock);
      this.miss(strike, over);
      this.sprawl.claw = smoothstep(0.62, 0.96, over);
      this.sprawl.clawF = 0.72;
    } else if (attack === Attack.Snatch) {
      grope(pose, 1, 1, clock);
    } else if (hunt.missile.held) {
      this.thrown = 0;
      hurl(pose, this.postGrip.swing);
    } else {
      this.thrown += dt;
      follow(pose, saturate(this.thrown / FOLLOW_FOR));
    }
  }

  private sweep(strike: number, past: number): void {
    const { clutch } = this;
    this.dive = Math.max(past, EARLY * smoothstep(0.55, 0.95, strike));
    clutch.reach = past > 0 ? 1 : 0;
    clutch.close = 0;
    clutch.at.copy(spot);
    clutch.at.z -= 0.36 * smoothstep(0.4, 1, past);
  }

  private miss(strike: number, over: number): void {
    const { gaze, chest, clutch } = this;
    way.subVectors(chest.point, gaze).setY(0);
    const away = Math.max(way.length(), 1e-3);
    clutch.reach = smoothstep(0.7, 0.9, strike) * (1 - smoothstep(0.4, 0.62, over));
    clutch.close = smoothstep(0.06, 0.26, over);
    clutch.at.copy(gaze).addScaledVector(way, Math.min(0.46, away * 0.5) / away);
    clutch.at.y -= 0.03;
    clutch.at.z -= 0.34 * (1 - smoothstep(0, 0.3, over));
  }

  private reel(hunt: Readonly<HuntState>): void {
    const { pose, clock, sprawl } = this;

    if (hunt.reel === Reel.Tumble && hunt.fall <= 0 && hunt.lift > 0) {
      this.flyOff(hunt);

      return;
    }

    if (hunt.reel === Reel.Tumble) {
      tumble(pose, hunt.fall, clock, sprawl);

      return;
    }

    stumble(pose, hunt.fall, hunt.side);
    this.slid = tripAt(hunt.fall);
    this.slidSide = hunt.side;
  }

  private flyOff(hunt: Readonly<HuntState>): void {
    const { pose, clock, bikeGrip, arm } = this;
    const { lift, since, side } = hunt;
    toss(pose, lift, since, side, clock);
    const reaching = 1 - smoothstep(0.08, 0.3, since);
    if (reaching <= 0) return;

    bikeGrip.hold(arm, this.clung, side, 1 + since * 3, 1);
    this.grab = reaching;
    this.grabAt.copy(bikeGrip.palm);
  }

  private wrestles({ phase, attack }: Readonly<HuntState>): boolean {
    return (phase === Phase.Gripping || phase === Phase.Captured) && attack === Attack.Snatch;
  }

  private grapple(hunt: Readonly<HuntState>): void {
    const { pose, clock, bikeGrip, arm, flung } = this;
    const { climb, pull, side } = hunt;
    const loose = 1 - hunt.grip;
    this.clung = climb;
    const { x, z } = bikeGrip.tail;
    const bearing = clamp(Math.atan2(-x, -Math.min(z, -0.3)), -0.9, 0.9);
    clamber(pose, { climb, pull, loose, bearing, side, flung }, clock);
    bikeGrip.hold(arm, climb, side, loose, flung);
    this.grab = 1;
    this.grabAt.copy(bikeGrip.palm);
    this.shortGrab = smoothstep(0.01, 0.05, climb) * (1 - smoothstep(0.55, 0.8, loose));
    bikeGrip.shortAt(climb, side, this.shortAt);
  }

  private seize(hunt: Readonly<HuntState>): void {
    if (this.wrestles(hunt)) {
      this.grapple(hunt);

      return;
    }

    cling(this.pose, this.clock, hunt.grip);
    way.set(Math.cos(hunt.yaw), 0, -Math.sin(hunt.yaw));
    this.grab = 1;
    this.shortGrab = 1;
    this.grabAt.copy(hunt.seat).addScaledVector(way, 0.13).applyMatrix4(this.toRoot);
    this.shortAt.copy(hunt.seat).addScaledVector(way, -0.12).applyMatrix4(this.toRoot);
  }

  private settle(hunt: Readonly<HuntState>, dt: number): void {
    const { pose, shown, owed } = this;
    const airborne = hunt.phase === Phase.Reeling && hunt.lift > 0;
    const key = hunt.phase * 128 + hunt.attack * 16 + hunt.reel * 4 + (airborne ? 2 : 0) + (hunt.missile.held ? 1 : 0);
    this.moved = !this.fresh && key !== this.key;
    this.shortMoved = this.moved;
    this.key = key;
    const keep = Math.exp(-SETTLE * dt);

    if (this.moved) {
      for (let i = 0; i < Ch.Count; i++) {
        owed[i] = shown[i] - pose[i];
      }

      for (const angle of ANGLES) {
        owed[angle] = wrapAngle(owed[angle]);
      }

      for (const free of FREED) {
        if (pose[free] > shown[free]) owed[free] = 0;
      }
    }

    for (let i = 0; i < Ch.Count; i++) {
      owed[i] *= keep;
      pose[i] += owed[i];
      shown[i] = pose[i];
    }
  }

  private tip(lean: number): void {
    const { pose } = this;
    const up = pose[Ch.HeadU];
    pose[Ch.HeadR] -= Math.sin(lean) * up;
    pose[Ch.HeadU] = Math.cos(lean) * up;
  }

  private torso(lean: number): void {
    const { pose, pelvis, spine, chest, hipFacing, chestFacing, slack, lunge } = this;
    attitude(pose[Ch.HipYaw], pose[Ch.HipRoll] + lean, pose[Ch.HipPitch], pose[Ch.HipTwist], hipFacing);
    attitude(pose[Ch.ChestYaw], pose[Ch.ChestRoll] + lean, pose[Ch.ChestPitch], pose[Ch.ChestTwist], chestFacing);
    const curl = pose[Ch.Curl] * 0.5;

    if (curl !== 0) {
      hipFacing.multiply(turnA.setFromAxisAngle(X, curl));
      chestFacing.multiply(turnA.setFromAxisAngle(X, -curl));
    }

    const height = pose[Ch.PelvisU];
    spot.set(pose[Ch.PelvisR] - Math.sin(lean) * height, Math.cos(lean) * height, -pose[Ch.PelvisF]).add(slack).add(lunge).add(this.tether);

    pelvis.parent?.turn.identity();
    pelvis.parent?.solve();
    pelvis.slide.copy(spot).sub(pelvis.rest);
    pelvis.turn.copy(hipFacing);
    pelvis.solve();

    spine[0].solve();
    spine[0].face(turnB.copy(hipFacing).slerp(chestFacing, 0.34));
    spine[1].solve();
    spine[1].face(turnB.copy(hipFacing).slerp(chestFacing, 0.7));
    chest.solve();
    chest.face(chestFacing);
  }

  private trunk(hunt: Readonly<HuntState>, dt: number): void {
    const { slack, legs, arm, pose, sprawl } = this;
    slack.multiplyScalar(Math.exp(-RELEASE * dt));

    if (sprawl.clamp > 0) {
      this.torso(hunt.lean);
      pose[Ch.PelvisU] += (sprawl.hop - this.lowest()) * sprawl.clamp;
    }

    this.reach(hunt, dt);
    this.hangFromFace(hunt, dt);

    for (let pass = 0; pass < PASSES; pass++) {
      this.torso(hunt.lean);
      let moved = 0;
      const weight = this.bearing(hunt, Limb.Hand);

      if (weight > 0) {
        this.aimHand(hunt, true);
        moved = this.follow(arm.short(need), weight);
      }

      for (const which of FEET) {
        const load = this.bearing(hunt, which);
        if (load <= 0) continue;

        this.aimFoot(hunt, which, true);
        moved = Math.max(moved, this.follow(legs[which].short(need), load));
      }

      if (moved < 1e-4) break;
    }

    this.torso(hunt.lean);
  }

  private hangFromFace(hunt: Readonly<HuntState>, dt: number): void {
    const { tether, neck, beside, chest } = this;

    if (beside < 0.02) {
      this.nailed = 0;
      neck.pinned = 0;
      tether.multiplyScalar(Math.exp(-LUNGE_BACK * dt));

      return;
    }

    tether.set(0, 0, 0);
    this.torso(hunt.lean);
    spot.copy(this.throat).applyQuaternion(chest.facing).add(chest.point);
    way.subVectors(neck.pin, spot);
    const away = way.length();
    this.nailed = damp(this.nailed, beside * (1 - smoothstep(...NAILS, away)), 9, dt);
    neck.pinned = this.nailed;
    tether.copy(way).multiplyScalar(((away - clamp(away, ...HANGING)) * this.nailed) / Math.max(away, 1e-4)).clampLength(0, FURTHEST_HANG);
    tether.y = Math.max(tether.y, -0.16);
  }

  private reach(hunt: Readonly<HuntState>, dt: number): void {
    const { lunge, arm, short, grab, shortGrab } = this;

    if (grab <= 0 && shortGrab <= 0) {
      lunge.multiplyScalar(Math.exp(-LUNGE_BACK * dt));

      return;
    }

    if (this.wrestles(hunt)) lunge.multiplyScalar(Math.exp(-EASES * dt));

    const pointing = hunt.phase === Phase.Winding && !hunt.missile.held;
    const haste = 1 - Math.exp(-(hunt.attack === Attack.Pounce ? GLIDE : LUNGE) * dt);

    for (let pass = 0; pass < 3; pass++) {
      this.torso(hunt.lean);
      this.aimHand(hunt);
      if (arm.short(need) > 0) lunge.addScaledVector(need, grab * haste * (pointing ? 0.3 : 1));

      if (shortGrab > 0) {
        this.fold();
        if (short.short(need) > 0) lunge.addScaledVector(need, shortGrab * haste);
      }

      lunge.clampLength(0, lerp(LONGEST, DIVE, smoothstep(0, 0.6, this.dive)));
      lunge.y = Math.max(lunge.y, -STOOP);
    }
  }

  private lowest(): number {
    const { chest, head, bulk } = this;
    let low = spot.subVectors(head.rest, chest.rest).applyQuaternion(chest.facing).add(chest.point).y - 0.11;

    for (const [joint, radius] of bulk) {
      if (joint.parent === chest) joint.solve();
      low = Math.min(low, joint.point.y - radius);
    }

    return low;
  }

  private bearing(hunt: Readonly<HuntState>, limb: Limb): number {
    if (hunt.limbs[limb].withheld) return 0;

    const planted = this.grounded(hunt, limb);
    const passed = planted ? 1 : this.swung(hunt, limb);

    const free = this.pose[limb === Limb.Hand ? Ch.HandFree : limb === Limb.FootLeft ? Ch.LeftFree : Ch.RightFree];
    const posed = limb === Limb.Hand ? this.posedHand : this.posedFeet;

    const nailed = limb === Limb.Hand && hunt.side < 0 ? 1 - 0.9 * this.nailed : 1;
    const flinging = hunt.phase === Phase.Striking && hunt.attack === Attack.Swipe ? this.grab : 0;
    const peeling = planted && limb !== Limb.Hand && flinging > 0 ? 1 - flinging * 0.85 * smoothstep(0.35, 0.95, this.contact(hunt, limb)) : 1;

    return nailed * (planted ? peeling : smoothstep(limb === Limb.Hand ? 0.8 : 0.88, 1, passed)) * (posed ? saturate(1 - free * 1.02) : 1);
  }

  private follow(spare: number, weight: number): number {
    if (spare <= 0) return 0;

    const { slack } = this;
    const along = slack.dot(need) / spare;
    const wanted = spare * weight - Math.max(0, along) * (1 - weight);
    if (wanted <= 0) return 0;

    slack.addScaledVector(need, wanted / spare).clampLength(0, SLACKEST);
    slack.y = Math.max(slack.y, Math.min(0, SQUAT - this.pose[Ch.PelvisU]));

    return wanted;
  }

  private contact(hunt: Readonly<HuntState>, limb: Limb): number {
    const phase = hunt.stride - FOOTING[limb].touch;
    const passed = saturate((phase - Math.floor(phase)) / widthAt(limb, hunt.speed, hunt.cadence));

    return lerp(passed, 0.34, this.still);
  }

  private swung(hunt: Readonly<HuntState>, limb: Limb): number {
    if (hunt.cadence <= 0 || (limb === Limb.Hand && !hunt.limbs[limb].withheld)) return hunt.limbs[limb].swing;

    const phase = hunt.stride - FOOTING[limb].touch;
    const turn = phase - Math.floor(phase);
    const width = widthAt(limb, hunt.speed, hunt.cadence);
    if (turn < 0.02 && !this.grounded(hunt, limb)) return 1;

    return saturate((turn - width) / (1 - width));
  }

  private flown(hunt: Readonly<HuntState>, limb: Limb): number {
    if (hunt.cadence <= 0) return 0;

    return (hunt.speed / hunt.cadence) * (1 - widthAt(limb, hunt.speed, hunt.cadence));
  }

  private grounded(hunt: Readonly<HuntState>, limb: Limb): boolean {
    return hunt.limbs[limb].planted && !(limb === Limb.Hand && this.missed);
  }

  private depart(hunt: Readonly<HuntState>): void {
    const { planted: down, withheld } = hunt.limbs[Limb.Hand];
    this.missed = down && (this.missed || this.kept);
    this.kept = withheld;

    for (const limb of LIMBS) {
      const { from } = hunt.limbs[limb];
      const planted = this.grounded(hunt, limb);
      const t = planted ? 1 : this.swung(hunt, limb);

      if (!planted && (this.fresh || t < this.passed[limb] - 0.05)) {
        const leave = this.leaves[limb].copy(from).applyMatrix4(this.toRoot);
        leave.z -= this.flown(hunt, limb) * t;
        spot.set(-FOOTING[limb].aside, 0, -FOOTING[limb].ahead + (landingAt(limb, hunt.speed, hunt.cadence) - FOOTING[limb].ahead));
        if (!this.stood[limb]) leave.sub(spot).clampLength(0, 0.5).add(spot);
      }

      if (limb === Limb.Hand) this.lifted = this.stood[limb] && !planted && this.brisk < 0.95;

      this.passed[limb] = t;
      this.stood[limb] = planted;
    }
  }

  private land(hunt: Readonly<HuntState>, limb: Limb, out: Vector3): Vector3 {
    const { at } = hunt.limbs[limb];
    out.copy(at).applyMatrix4(this.toRoot);
    if (this.grounded(hunt, limb)) return out;

    const { aside } = FOOTING[limb];
    const ahead = landingAt(limb, hunt.speed, hunt.cadence);
    out.z += this.flown(hunt, limb) * (1 - this.swung(hunt, limb));
    out.set(clamp(out.x, -aside - ASTRAY, ASTRAY - aside), clamp(out.y, -0.3, 0.3), clamp(out.z, -ahead - ASTRAY, ASTRAY - ahead));

    return out;
  }

  private landing(hunt: Readonly<HuntState>, limb: Limb): number {
    return this.grounded(hunt, limb) ? 1 : smoothstep(0.55, 0.96, this.swung(hunt, limb));
  }

  private aimFoot(hunt: Readonly<HuntState>, which: Limb.FootLeft | Limb.FootRight, landed = false): void {
    const { pose } = this;
    const leg = this.legs[which];
    const limb = hunt.limbs[which];
    const free = saturate(which === Limb.FootLeft ? pose[Ch.LeftFree] : pose[Ch.RightFree]) * (this.posedFeet ? 1 : 1 - this.landing(hunt, which));
    leg.planted = (limb.planted || landed) && free < 0.5;
    leg.out = pose[Ch.KneeOut];
    leg.yaw = -0.12 * leg.sign;
    leg.roll = 0;
    leg.loose = free;
    this.land(hunt, which, end);

    if (limb.planted || landed) {
      const t = limb.planted ? this.contact(hunt, which) : 0;
      stanceFoot(t, swing);
      leg.ball.copy(end);
      leg.ball.x += -this.slidSide * 0.3 * this.slid * t;
      leg.ball.y += leg.sole;
      leg.heel = swing.heel;
      leg.bend = swing.toes;
    } else {
      const t = this.swung(hunt, which);
      start.copy(this.leaves[which]);
      swingFoot(t, this.brisk, swing);
      leg.ball.lerpVectors(start, end, swing.fore);
      leg.ball.y += swing.rise + leg.sole;
      leg.thigh.solve();
      leg.ball.y = Math.max(leg.sole, Math.min(leg.ball.y, leg.thigh.point.y - TUCK));
      leg.heel = swing.heel;
      leg.bend = -swing.toes;
    }

    if (free <= 0) return;

    const at = which === Limb.FootLeft ? Ch.LeftR : Ch.RightR;
    leg.thigh.solve();
    this.unbind(spot.set(pose[at], pose[at + 1], -pose[at + 2]), this.hipFacing).add(leg.thigh.point);
    spot.y = Math.max(spot.y, leg.sole + 0.01);
    leg.ball.lerp(spot, free);
    leg.heel = lerp(leg.heel, pose[which === Limb.FootLeft ? Ch.LeftHeel : Ch.RightHeel], free);
    leg.bend = lerp(leg.bend, -0.15, free);
  }

  private unbind(offset: Vector3, facing: Quaternion): Vector3 {
    const bound = saturate(this.pose[Ch.Bound]);
    if (bound <= 0) return offset;

    return offset.applyQuaternion(turnB.identity().slerp(facing, bound));
  }

  private aimHand(hunt: Readonly<HuntState>, landed = false): void {
    const { arm, pose, grab, sprawl } = this;
    const planted = this.grounded(hunt, Limb.Hand);
    const free = saturate(pose[Ch.HandFree]) * (this.posedHand ? 1 : 1 - this.landing(hunt, Limb.Hand));
    arm.shrug(0, 0);
    arm.settle();

    if (planted || landed) {
      this.land(hunt, Limb.Hand, end);
      this.plant(end, planted ? this.contact(hunt, Limb.Hand) : 0);
      if (landed || (free < 0.005 && grab <= 0)) return;

      restAt.copy(arm.palm);
      restFacing.copy(arm.facing);
      arm.shrug(0, 0);
      arm.settle();
    }

    const t = planted ? 1 : this.handT;
    const at = arm.upper.point;

    if (free < 1) {
      swingHand(Math.min(1, t + LEAD), this.brisk, this.other);
      way.set(this.other[Ch.HandR], this.other[Ch.HandU], -this.other[Ch.HandF]).lerp(spot.set(pose[Ch.HandR], pose[Ch.HandU], -pose[Ch.HandF]), free);
    } else {
      way.set(pose[Ch.HandR], pose[Ch.HandU], -pose[Ch.HandF]);
    }

    this.reachOut(this.unbind(way, this.chestFacing));
    arm.settle();
    this.unbind(spot.set(pose[Ch.HandR], pose[Ch.HandU], -pose[Ch.HandF]), this.chestFacing).add(at);

    if (free < 1 && !planted) {
      start.copy(this.leaves[Limb.Hand]);
      start.sub(way.set(at.x + 0.05, at.y - 0.72, at.z + lerp(0.3, 0.55, this.brisk))).clampLength(0, 0.6);
      this.land(hunt, Limb.Hand, end).sub(way.set(at.x + 0.05, at.y - 0.7, at.z - 0.62)).clampLength(0, 0.9);
      spot.addScaledVector(start, (1 - free) * (1 - smoothstep(0, 0.22, t))).addScaledVector(end, (1 - free) * smoothstep(0.82, 1, t));
    }

    arm.pole.set(pose[Ch.ElbowR], pose[Ch.ElbowU], -pose[Ch.ElbowF]);
    palmWay.set(pose[Ch.PalmR], pose[Ch.PalmU], -pose[Ch.PalmF]).normalize();
    this.unbind(arm.pole, this.chestFacing);
    this.unbind(palmWay, this.chestFacing);
    if (grab > 0) spot.lerp(this.grabAt, grab);
    if (this.clutch.reach > 0 && hunt.attack === Attack.Pounce) palmWay.lerp(way.subVectors(this.gaze, spot).normalize(), this.clutch.reach * 0.8).normalize();

    this.owe(spot, at, hunt);
    way.subVectors(spot, at).normalize().addScaledVector(palmWay, pose[Ch.Wrist]).normalize();
    if (Math.abs(way.dot(palmWay)) > 0.96) palmWay.set(-0.3, -1, 0.2);

    arm.orient(way, palmWay, arm.facing);
    arm.palm.copy(spot);

    if (this.wrestles(hunt)) arm.facing.slerp(this.bikeGrip.facing, this.grasping);

    if (hunt.missile.held) {
      this.postGrip.take(arm, hunt.missile.id, palmWay);
      arm.shape(HANDS.wrap, 1);
    } else {
      arm.shape(HANDS.limp, 1);
      arm.shape(HANDS.open, Math.max(smoothstep(0.6, 0.9, t) * (1 - free), 0));
      arm.shape(HANDS.slap, smoothstep(0.94, 1, t) * (1 - free));
      arm.shape(HANDS.claw, free * saturate(pose[Ch.Grip]));
      arm.shape(HANDS.open, hunt.attack === Attack.Pounce && hunt.phase === Phase.Striking ? 1 : 0);
      arm.shape(HANDS.fist, this.clutch.reach > 0 ? this.clutch.close : 0);
      arm.shape(this.wrestles(hunt) ? HANDS.splay : HANDS.wrap, this.wrestles(hunt) ? 1 : this.shortGrab);
    }

    if (planted) {
      const loose = Math.max(free, grab);
      arm.palm.lerp(restAt, 1 - loose);
      arm.facing.slerp(restFacing, 1 - loose);
    }

    if (sprawl.claw <= 0) return;

    restAt.copy(arm.palm);
    restFacing.copy(arm.facing);
    this.plant(end.set(0.24, 0, -sprawl.clawF), 0.4);
    arm.shape(HANDS.rake, 0.6);
    arm.palm.lerp(restAt, 1 - sprawl.claw);
    arm.facing.slerp(restFacing, 1 - sprawl.claw);
  }

  private owe(palm: Vector3, shoulder: Vector3, hunt: Readonly<HuntState>): void {
    const { palmCarry } = this;

    way.subVectors(palm, shoulder);

    if (this.moved || this.lifted || (!this.fresh && way.distanceTo(this.goal) > this.leapt)) {
      this.moved = false;
      this.lifted = false;
      palmCarry.take(way);
    }

    this.goal.copy(way);

    const { phase, attack, strike, since } = hunt;
    let exact = this.posedHand ? 0 : this.landing(hunt, Limb.Hand);
    if (phase === Phase.Striking && attack === Attack.Swipe) exact = smoothstep(0.4, 0.95, strike);
    if (phase === Phase.Gripping) exact = smoothstep(0.02, 0.2, since);

    palm.addScaledVector(palmCarry.offset, 1 - exact);
    if (hunt.missile.held) this.postGrip.lag.copy(palmCarry.offset);
  }

  private plant(at: Vector3, t: number): void {
    const { arm } = this;
    arm.pole.set(lerp(0.7, 0.5, t), lerp(0.25, 0.5, t), lerp(0.6, 0.7, t));
    spot.copy(at);
    way.set(0.32, 0, -1).normalize();
    arm.orient(way, DOWN, arm.facing);
    const peel = smoothstep(SCRAPE, 1, t) * 0.9;
    end.subVectors(arm.knuckleRest, arm.palmRest).applyQuaternion(arm.facing);
    start.copy(spot).add(end);
    arm.facing.premultiply(turnB.setFromAxisAngle(palmWay.crossVectors(way, UP).normalize(), -peel));
    end.subVectors(arm.knuckleRest, arm.palmRest).applyQuaternion(arm.facing);
    arm.palm.copy(start).sub(end);
    arm.shape(HANDS.slap, 1);

    for (let i = 1; i < 5; i++) {
      arm.fingers[i * 4] -= peel;
      arm.fingers[i * 4 + 2] += peel * 0.35;
    }

    this.reachOut(end.subVectors(spot, arm.upper.point));
    arm.shrug(bladeLift(t), clamp(-end.z * 0.45, -0.4, 0.5));
  }

  private reachOut(toward: Vector3): void {
    const { arm, chest } = this;
    const strain = saturate(toward.length() / arm.reach);
    way.copy(toward).normalize().applyQuaternion(turnB.copy(chest.facing).invert());
    arm.shrug(clamp(way.y * 0.5, -0.25, 0.6) * strain, clamp(-way.z * 0.55, -0.5, 0.6) * strain);
  }

  private finish(hunt: Readonly<HuntState>, dt: number): void {
    const { arm, short, palmCarry, shortCarry, reached, head, jaw, pose } = this;

    for (const which of FEET) {
      this.aimFoot(hunt, which);
      this.legs[which].short(need);
      this.legs[which].solve();
    }

    palmCarry.step(dt);
    shortCarry.step(dt);
    this.aimHand(hunt);
    if (this.grounded(hunt, Limb.Hand)) this.goal.subVectors(arm.palm, arm.upper.point);

    this.turnElbow(dt);
    arm.solve();
    this.clear(arm, hunt.missile.held || (this.grounded(hunt, Limb.Hand) && pose[Ch.HandFree] < 0.02));

    if (hunt.missile.held) {
      this.postGrip.lag.add(arm.hand.carry(arm.palmRest, spot).sub(arm.palm));
      arm.wrap(this.postGrip, this.postGrip.held, WRAPPED);
    }

    if (this.wrestles(hunt)) arm.wrap(this.bikeGrip, this.grasping * this.bikeGrip.held, WRAPPED);

    palmCarry.note(arm.hand.carry(arm.palmRest, reached).sub(arm.upper.point), dt);
    this.fold();
    short.solve();
    this.clear(short, pose[Ch.ShortOpen] < 0.02);
    shortCarry.note(short.hand.carry(short.palmRest, reached).sub(short.upper.point), dt);

    jaw.turn.setFromAxisAngle(X, -FULL_JAW * saturate(pose[Ch.Jaw]));
    jaw.solve();

    for (const eye of this.eyes) {
      eye.turn.identity();
      eye.solve();
      spot.subVectors(this.gaze, eye.point).normalize();
      way.set(0, 0, -1).applyQuaternion(head.facing);
      turnB.setFromUnitVectors(way, spot);
      turnC.identity().slerp(turnB, Math.min(1, MOST_EYE / Math.max(1e-4, 2 * Math.acos(Math.min(1, Math.abs(turnB.w))))));
      eye.face(turnC.multiply(head.facing));
    }

    this.strands.update(hunt.speed, dt);

    this.note();
  }

  private turnElbow(dt: number): void {
    const { arm, swivel } = this;
    way.subVectors(arm.palm, arm.upper.point).normalize();
    spot.copy(arm.pole).addScaledVector(way, -arm.pole.dot(way)).normalize();
    swivel.addScaledVector(way, -swivel.dot(way)).normalize();
    const turned = this.fresh ? 0 : signedAngle(spot, swivel, way);
    if (Math.abs(turned) > 0.5 + 16 * dt && !this.regular) this.elbowOwed = clamp(this.elbowOwed + turned, -Math.PI, Math.PI);

    swivel.copy(spot);
    this.elbowOwed *= Math.exp(-SWIVEL * dt);
    arm.pole.copy(spot).applyQuaternion(turnB.setFromAxisAngle(way, this.elbowOwed));
  }

  private note(): void {
    const { shown, legs, short } = this;

    for (const [at, free, tip, root] of [[Ch.LeftR, Ch.LeftFree, legs[0].ball, legs[0].thigh.point], [Ch.RightR, Ch.RightFree, legs[1].ball, legs[1].thigh.point], [Ch.ShortR, Ch.ShortOpen, short.palm, short.upper.point]] as const) {
      if (shown[free] > 0.02) continue;

      set3(shown, at, tip.x - root.x, tip.y - root.y, root.z - tip.z);
    }
  }

  private clear(arm: Arm, exempt: boolean): void {
    if (exempt) return;

    for (let pass = 0; pass < 3; pass++) {
      let low = CLEARANCE;

      for (const digit of DIGITS) {
        low = Math.min(low, this.skeleton.tip(digit, arm.sign > 0 ? 'R' : 'L', spot).y);
      }

      if (low >= CLEARANCE - 0.004) return;

      arm.hand.carry(arm.palmRest, arm.palm).y += CLEARANCE - low + 0.01 * pass;
      arm.solve();
    }
  }

  private fold(): void {
    const { short, chest, pose, clock } = this;
    const open = saturate(pose[Ch.ShortOpen]);
    const twitch = hash2(Math.floor(clock * 9), 5) > 0.72 ? 1 : 0;
    const pulse = twitch * Math.sin((clock * 9 - Math.floor(clock * 9)) * Math.PI);
    short.shrug(lerp(-0.1, 0.25, open), lerp(0.3, 0.45, open));
    short.settle();

    spot.copy(chest.rest).add(way.set(-0.03, -0.16, -0.17));
    chest.carry(spot, short.palm);
    short.pole.set(-0.7, -0.3, 0.8).applyQuaternion(chest.facing);
    way.set(0.75, 0.62, -0.2).applyQuaternion(chest.facing).normalize();
    palmWay.set(0.2, 0, 1).applyQuaternion(chest.facing).normalize();
    short.orient(way, palmWay, short.facing);
    short.shape(HANDS.tucked, 1);
    short.fingers[4 + Math.floor(hash2(Math.floor(clock * 9), 11) * 4) * 4 + 1] -= 0.7 * pulse;
    short.fingers[1] -= 0.4 * pulse;
    if (open <= 0) return;

    this.unbind(spot.set(pose[Ch.ShortR], pose[Ch.ShortU], -pose[Ch.ShortF]), this.chestFacing).add(short.upper.point);
    if (this.shortGrab > 0) spot.lerp(this.shortAt, this.shortGrab);

    if (this.shortMoved) {
      this.shortMoved = false;
      this.shortCarry.take(way.subVectors(spot, short.upper.point));
    }

    spot.add(this.shortCarry.offset);
    short.palm.lerp(spot, open);
    short.pole.lerp(way.set(-0.85, 0.1, 0.4), open);
    way.subVectors(spot, short.upper.point).normalize();
    palmWay.set(0.35, -0.8, -0.3).normalize();
    short.orient(way, palmWay, turnC);
    short.facing.slerp(turnC, open);
    short.shape(HANDS.claw, open);
    short.shape(HANDS.wrap, this.shortGrab);
  }
}
