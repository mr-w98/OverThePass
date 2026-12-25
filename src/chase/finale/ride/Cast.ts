import { type Mesh, Quaternion, Vector3 } from 'three';
import { clamp, lerp, smoothstep } from '../../../core/math';
import type { RiderRig } from '../../../rider/RiderRig';
import type { Creature } from '../../creature/Creature';
import { NO_FLOOR } from '../../creature/hunterMaterial';
import type { FinaleScene } from '../Ending';
import { Frame, frameOf } from '../frame';
import { SLOTS } from '../Hand';
import { MyArm } from '../MyArm';
import { Track } from '../track';
import { RIDE as R } from './beats';
import { Body } from './Body';
import { carry, type Clutch, clutchArm } from './clutch';
import type { Blood } from './Blood';
import type { RideAssets } from './library';
import { Gape } from './Gape';
import { Locks } from './Strands';
import { BREAK, Limb, type LimbState, STRIPPED } from './Limb';

const CHEST = new Track([
  [0, 0.02, 1.68, 0.86], [0.12, 0.02, 1.5, 0.72], [0.4, 0.04, 1.6, 0.68], [R.clamp, 0.08, 1.6, 0.6], [R.snap, 0.08, 1.6, 0.6], [R.rip, 0.08, 1.6, 0.58], [R.sever - 0.02, 0.1, 1.64, 0.68], [R.sever + 0.15, 0.13, 1.72, 0.84],
  [R.surge + 0.4, 0.05, 1.76, 0.6], [R.loom, 0, 1.79, 0.36], [R.stare - 0.2, 0, 1.735, 0.03], [R.unhinge[0], 0, 1.73, 0.02], [R.engulf, 0, 1.75, 0.04], [R.scrape, 0, 1.92, 0.4], [R.black, 0, 1.88, 0.44],
]);
const STOOP = new Track([[0, 20], [0.12, 50], [0.5, 34], [R.clamp, 42], [R.sever, 38], [R.sever + 0.15, 24], [R.loom, 62], [R.stare, 84], [R.engulf, 84], [R.scrape, 70], [R.black, 70]]);
const HEAD = new Track([
  [0, 0.05, 1.86, 0.62], [0.12, 0.03, 1.66, 0.52], [0.5, -0.18, 1.72, 0.44], [R.sever, -0.16, 1.72, 0.46], [R.surge + 0.4, -0.05, 1.84, 0.36], [R.loom, 0, 1.88, 0.1], [R.loom + 0.35, 0.004, 1.76, -0.16], [R.stare - 0.18, 0, 1.49, -0.17], [R.stare, 0, 1.478, -0.155],
  [R.unhinge[0], 0, 1.474, -0.135], [R.unhinge[2], 0, 1.452, -0.12], [R.unhinge[2] + 0.2, 0, 1.44, -0.092], [R.engulf, 0, 1.44, -0.084], [R.engulf + 0.16, 0, 1.5, -0.1], [R.engulf + 0.3, 0, 1.63, -0.05], [R.engulf + 0.42, 0, 1.85, 0.03], [R.scrape + 0.1, 0, 1.86, 0.1], [R.black, 0, 1.78, 0.1],
]);
const HEAD_FACE = new Track([
  [0, 0, 0, -1], [0.5, 0.1, -0.35, -0.9], [R.surge + 0.4, 0, -0.5, -0.85], [R.loom, 0, -0.9, -0.45], [R.loom + 0.35, 0, -0.95, 0.35], [R.stare - 0.18, 0, -0.06, 1], [R.stare, 0, -0.02, 1], [R.engulf, 0, 0.04, 1], [R.engulf + 0.16, 0, -0.2, 0.95], [R.engulf + 0.42, 0, -0.85, 0.45], [R.scrape + 0.1, 0, -1, -0.2], [R.black, 0, -1, -0.2],
]);
const HEAD_UP = new Track([
  [0, 0, 1, 0], [0.5, -0.3, 0.9, -0.3], [R.surge + 0.4, 0, 0.85, -0.5], [R.loom, 0, 0.45, -0.9], [R.loom + 0.35, 0, -0.35, -0.95], [R.stare - 0.18, 0, -1, -0.06], [R.stare, 0, -1, -0.02], [R.engulf, 0, -1, 0.04], [R.engulf + 0.16, 0, -0.95, -0.2], [R.engulf + 0.42, 0, -0.45, -0.85], [R.scrape + 0.1, 0, 0.2, -1], [R.black, 0, 0.2, -1],
]);
const NECK = new Track([[0, 1], [R.surge + 0.4, 1], [R.loom + 0.5, 1.26], [R.black, 1.26]]);
const OPEN = new Track([[0, 0.2], [0.4, 0.45], [R.clamp, 0.1], [R.sever, 0.3], [R.loom, 0], [R.unhinge[0] - 0.02, 0], [R.unhinge[0] + 0.09, 0.62], [R.unhinge[0] + 0.2, 0.55], [R.unhinge[1] - 0.02, 0.58], [R.unhinge[1] + 0.09, 1], [R.black, 1]]);
const JAW = 0.52;
const WIND = new Track([[0, 0.5], [R.surge, 0.55], [R.stare, 0.85], [R.black, 1]]);
const WIDE = new Track([[R.unhinge[1] - 0.02, 0], [R.unhinge[1] + 0.1, 0.36], [R.unhinge[1] + 0.2, 0.3], [R.unhinge[2], 0.34], [R.unhinge[2] + 0.14, 0.92], [R.unhinge[2] + 0.26, 0.84], [R.breath + 0.2, 0.92], [R.engulf, 1], [R.black, 1]]);

const COMING = new Track([[0, 0.3, 1.72, 0.7], [0.3, 0.34, 1.72, 0.42], [0.62, 0.42, 1.56, 0.16], [0.95, 0.46, 1.33, 0.05], [R.clamp, 0.44, 1.24, 0.08]]);
const HOVER = new Track([[0, 0.3, 1.72, 0.7], [0.35, 0.38, 1.7, 0.32], [0.85, 0.35, 1.45, -0.2], [1.35, 0.34, 1.41, -0.25], [1.85, 0.46, 1.8, 0.6], [2.2, 0.42, 1.8, 0.95]]);
const KINK = new Track([[R.snap - 0.02, 0], [R.snap + 0.05, 62], [R.snap + 0.2, 46], [R.snap + 0.4, 52], [R.rip, 50], [R.sever, 16]]);
const APART = new Track([[R.rip, 0], [R.rip + 0.18, 0.018], [R.rip + 0.5, 0.045], [R.sever - 0.04, 0.105], [R.sever + 0.1, 0.3]]);
const PULLED = new Vector3(-0.12, 0.5, 0.86).normalize();
const STUMP_ELBOW = new Track([[R.sever + 0.1, 0.36, 1.28, 0.42], [R.surge, 0.4, 1.2, 0.42], [5.42, 0.38, 1.17, 0.36], [5.75, 0.15, 1.27, -0.03], [5.95, 0.158, 1.262, -0.02], [6.2, 0.15, 1.266, -0.03], [R.loom + 0.3, 0.32, 1.06, 0.1], [R.black, 0.34, 1.02, 0.14]]);
const STUMP_WAY = new Track([[R.sever + 0.1, -0.1, 0.1, 1], [R.surge, 0.1, -0.2, 0.8], [5.42, 0.2, -0.4, 0.6], [5.75, 0.56, -0.74, -0.3], [6.2, 0.5, -0.76, -0.34], [R.loom + 0.3, 0.2, -0.2, 0.9], [R.black, 0.2, -0.1, 0.9]]);
const TWIST = new Track([[R.twist, 0], [R.twist + 0.3, 0.55], [R.snap - 0.05, 1.75], [R.snap + 0.05, 2.3], [R.rip, 2.2], [R.rip + 0.4, 1.5], [R.sever, 1.2], [R.surge, 0.9]]);
const WRUNG = new Track([[R.twist, 0], [R.snap - 0.05, 0.8], [R.snap + 0.05, 1]]);
const WEB = new Track([[R.rip + 0.02, 0], [R.rip + 0.3, 0.34], [R.rip + 0.55, 0.7], [R.rip + 0.85, 1]]);
const DROOP = new Track([[R.sever, 0], [R.sever + 0.16, 0.5], [R.sever + 0.34, 0.24], [R.sever + 0.52, 0.42], [R.sever + 0.7, 0.33], [R.surge + 0.12, 0.2], [R.surge + 0.4, 0.4], [R.black, 0.42]]);
const AWAY = new Track([[R.sever + 0.1, 0.36, 1.62, 0.42], [R.sever + 0.4, 0.4, 1.9, 0.62], [R.loom, 0.42, 1.8, 0.95], [R.black, 0.42, 1.75, 0.95]]);
const SPURTS = [
  ...R.strands.map((at, i) => ({ at, mine: i % 2 === 1, count: 9 + i * 3, speed: 2.2, spread: 0.5, most: 0.0026 })),
  { at: R.sever, mine: false, count: 120, speed: 4.6, spread: 0.34, most: 0.0034 },
  { at: R.sever + 0.05, mine: true, count: 50, speed: 3.4, spread: 0.4, most: 0.003 },
  ...Array.from({ length: 13 }, (_, i) => ({ at: R.sever + 0.42 + i * 0.52, mine: i % 2 === 0 && i < 6, count: Math.round(26 - i * 1.3), speed: 2.5 - i * 0.12, spread: 0.12, most: 0.0025 })),
].flatMap((spurt) => (spurt.at > R.sever + 0.2 ? Array.from({ length: 6 }, (_, k) => ({ ...spurt, at: spurt.at + k * 0.022, count: Math.ceil(spurt.count / 6) })) : [spurt])).sort((a, b) => a.at - b.at);
const PEG = new Vector3(0.23, 0.5, 0.6);
const SHOULDER = new Vector3(0.2, 1.235, 0.27);
const UPPER = 0.3;
const FORE = 0.27;

const THROWN = 0.3;
const point = new Vector3();
const other = new Vector3();
const third = new Vector3();
const turnA = new Quaternion();
const chunk = new Frame();

export class Cast {
  readonly body: Body;
  readonly arm = new MyArm(true);
  readonly still = new Frame();
  readonly torn = new Frame();
  private readonly hold: { grip: Clutch; open: Clutch; error: number };
  private readonly bent = new Float32Array(25);
  private readonly eye = new Vector3(0, 1.45, 0.16);
  private spilt = 0;
  blood: Blood | null = null;
  readonly limb: Limb;
  readonly gape: Gape;
  readonly locks: Locks;
  readonly facing = new Vector3(0, 0, -1);
  readonly wound = new Vector3();
  readonly stump = new Vector3();
  private readonly state: LimbState = { twist: 0, clench: 0, wrung: 0, parted: 0, bleed: 0, bare: false, web: 0, spent: 0 };
  private side = -1;
  private calm = false;

  constructor(private readonly creature: Creature, private readonly rig: RiderRig, assets: RideAssets) {
    this.body = new Body(creature.figure);
    this.hold = clutchArm(this.body.right.hand);
    this.limb = new Limb(rig, assets);
    this.gape = new Gape(creature.figure, assets);
    this.locks = new Locks(assets.pieces.hair);
  }

  begin(scene: FinaleScene, stage: Frame, side: number, calm: boolean): void {
    this.spilt = 0;
    this.calm = calm;
    const { root, figure } = this.creature;
    this.side = side;
    root.updateMatrixWorld(true);
    point.copy(figure.joint('pelvis').point).applyMatrix4(root.matrixWorld);
    this.body.hold(stage.into(point, other));
    this.arm.take(scene.vehicle.rider, -1);
    this.creature.dress(true);
    this.creature.uniforms.uFloor.value = NO_FLOOR;
    root.visible = true;
    root.updateMatrixWorld(true);
    root.add(this.locks.mesh);
    if (calm) return;

    this.limb.show(true);
    this.gape.wear();
    root.add(this.gape.gullet, this.gape.tongue);
  }

  act(stage: Frame, head: Frame, time: number, dt: number, own: number): void {
    const { root } = this.creature;
    root.position.copy(stage.at);
    root.quaternion.copy(stage.turn);
    root.scale.set(1, 1, 1);
    root.updateMatrixWorld(true);

    this.eye.copy(head.at);
    this.mine(this.calm ? 0 : time);
    this.trunk(time);
    if (this.calm) this.hover(own);
    else this.long(time);

    this.short();
    this.sit();
    this.body.watched.copy(head.at);
    this.body.pose(smoothstep(0, 0.3, time));
    this.rig.settle();
    const swallowed = time > 10.78;
    this.locks.mesh.visible = time > R.surge && !swallowed;
    this.creature.figure.parts.hair.visible = time <= R.surge;
    this.locks.blow(this.gape.aim(), own, WIND.at(time), 0.34 * smoothstep(R.loom + 0.1, R.stare, time));
    if (this.calm) return;

    this.gape.open(WIDE.at(time), time);
    this.part(time, dt);
  }

  private part(time: number, dt: number): void {
    const { state, limb, still, torn, body, hold } = this;
    const { hand } = body.right;
    state.twist = TWIST.at(time);
    state.clench = smoothstep(R.clamp - 0.04, R.clamp + 0.34, time);
    state.wrung = WRUNG.at(time);
    state.parted = smoothstep(R.rip + 0.01, R.rip + 0.12, time);
    state.bleed = smoothstep(R.rip + 0.04, R.surge + 0.3, time);
    state.bare = time >= R.sever;
    state.web = WEB.at(time);
    state.spent = clamp((time - R.sever - 0.12) / 0.3, 0, 1);
    hand.solve();
    chunk.turn.copy(hold.grip.facing).invert().premultiply(hand.facing);
    chunk.at.copy(hold.grip.wrist).applyQuaternion(chunk.turn).negate().add(hand.wrist);
    limb.carry(chunk);
    still.out(this.wound.set(BREAK, 0, 0), this.wound);
    torn.out(this.stump.set(STRIPPED, 0, 0), this.stump);
    limb.pose(still, torn, state, hand, time, dt);
    this.bleed(time);
  }

  private mine(time: number): void {
    const { arm, still, torn } = this;
    arm.share = 0;
    arm.observe();
    arm.commit();
    still.set(arm.fore.at, arm.fore.turn);
    this.limb.remember();
    if (time > R.sever) {
      this.limb.sag(still, DROOP.at(time));
      this.limb.twitch(time);
    }

    torn.set(arm.fore.at, arm.fore.turn);
    if (time < R.snap - 0.02) return;

    const free = smoothstep(R.sever + 0.02, R.sever + 0.3, time);
    const pivot = still.out(point.set(BREAK, 0, 0), new Vector3());
    const kink = (KINK.at(time) * Math.PI) / 180;
    torn.turn.setFromAxisAngle(other.set(1, 0, 0), -kink).multiply(still.turn);
    torn.at.set(-BREAK, 0, 0).applyQuaternion(torn.turn).add(pivot).addScaledVector(PULLED, APART.at(time));

    if (free > 0) {
      STUMP_ELBOW.into(time, point);
      STUMP_WAY.into(time, other).normalize();
      frameOf(other, third.set(0, 1, -0.4), turnA);
      torn.turn.slerp(turnA, free);
      torn.out(third.set(FORE, 0, 0), third).lerp(point, free);
      torn.at.set(-FORE, 0, 0).applyQuaternion(torn.turn).add(third);
    }

    const elbow = torn.out(point.set(FORE, 0, 0), new Vector3());
    arm.wrist.copy(torn.at);
    arm.shoulder.subVectors(SHOULDER, elbow).normalize().multiplyScalar(UPPER).add(elbow);
    other.subVectors(arm.wrist, arm.shoulder).normalize();
    third.subVectors(elbow, arm.shoulder);
    arm.pole.copy(third).addScaledVector(other, -third.dot(other)).normalize();
    arm.share = 1;
    arm.commit();
  }

  private bleed(time: number): void {
    const { blood, still, torn } = this;
    if (!blood || time < R.rip) return;

    while (this.spilt < SPURTS.length && SPURTS[this.spilt].at <= time) {
      const { at, mine, count, speed, spread, most } = SPURTS[this.spilt++];
      const frame = mine ? torn : still;
      const base = mine ? (at > R.sever ? 0.186 : 0.17) : 0.172;
      frame.out(point.set(base, -0.004, 0.006), point);
      const aim = mine ? other.set(-1, 0.3, 0.1) : other.set(1, 0.75, 0.55);
      aim.normalize().applyQuaternion(frame.turn);
      if (!mine && at <= R.sever + 0.1) aim.lerp(third.copy(this.eye).sub(point).normalize(), 0.62);
      blood.spurt({ from: point, way: aim, count, speed, spread, least: 0.0005, most });
    }
  }

  private trunk(time: number): void {
    const { body } = this;
    const early = 1 - smoothstep(0.5, 1.1, time);
    CHEST.into(time, body.chestAt);
    body.chestAt.x -= this.side * 0.16 * early;
    body.chestTurn.setFromAxisAngle(point.set(1, 0, 0), (-STOOP.at(time) * Math.PI) / 180);
    body.hipsTurn.setFromAxisAngle(point.set(1, 0, 0), (-STOOP.at(time) * 0.45 * Math.PI) / 180);
    HEAD.into(time, body.headAt);
    body.headAt.x -= this.side * 0.12 * early;
    HEAD_FACE.into(time, point).normalize();
    this.facing.copy(point);
    HEAD_UP.into(time, other);
    third.crossVectors(point, other).normalize();
    frameOf(third, other.crossVectors(third, point), body.headTurn);
    body.headTurn.multiply(turnA.setFromAxisAngle(point.set(1, 0, 0), THROWN * WIDE.at(time)));
    body.neckPole.set(0, 1, -0.35).lerp(point.set(0, 0.2, -1), smoothstep(R.loom, R.stare - 0.1, time)).normalize();
    body.stretch = NECK.at(time);
    body.fallWay.set(0.05 * Math.sin(time * 5.3) + 0.03 * Math.sin(time * 11.9), -1, 0.35 + 0.06 * Math.sin(time * 7.1)).normalize();
    body.splay = smoothstep(R.loom - 0.2, R.stare - 0.4, time);
    this.emote(time);
    const swallowed = time > 10.72;
    for (const part of ['face', 'mouth', 'eyes'] as const) this.creature.figure.parts[part].visible = !swallowed;
  }

  private emote(time: number): void {
    const { figure, uniforms } = this.creature;
    const open = OPEN.at(time);
    figure.morph('open', open);
    this.body.jaw = -open * JAW;
    figure.morph('snarl', open * 0.6);
    figure.morph('lid', 0.1 + 0.2 * smoothstep(R.loom, R.stare, time));
    const gripped = smoothstep(R.clamp, R.clamp + 0.4, time) * (1 - smoothstep(R.sever + 0.2, R.surge + 0.4, time));
    figure.morph('grip', this.calm ? 0 : gripped);
    figure.morph('tense', 0.6);
    figure.morph('breath', 0.5 + 0.5 * Math.sin(time * 3.3));
    uniforms.uPress.value = this.calm ? 0 : gripped;
    uniforms.uShroud.value = Math.min(uniforms.uShroud.value, 1 - smoothstep(0, 0.3, time));
  }

  private long(time: number): void {
    const { hand, pole } = this.body.right;
    const { grip, open } = this.hold;
    carry(this.torn, grip, hand);
    COMING.into(time, point);
    hand.wrist.lerp(point, 1 - smoothstep(0.8, R.clamp + 0.05, time));

    for (let i = 0; i < 5; i++) {
      const closed = smoothstep(R.clamp - 0.05 + 0.06 * (4 - i), R.clamp + 0.12 + 0.07 * (4 - i), time);
      for (let k = 0; k < SLOTS; k++) this.bent[i * SLOTS + k] = lerp(open.fingers[i * SLOTS + k], grip.fingers[i * SLOTS + k], closed);
    }

    hand.fingers.set(this.bent);
    AWAY.into(time, point);
    hand.wrist.lerp(point, smoothstep(R.sever, R.sever + 0.3, time));
    pole.set(0.75, 0.75, 0.1).lerp(other.set(0.35, 0.5, 1), smoothstep(R.surge, R.loom, time));
  }

  private hover(time: number): void {
    const { hand, pole } = this.body.right;
    const { open } = this.hold;
    carry(this.torn, open, hand);
    HOVER.into(time, hand.wrist);
    this.wound.copy(hand.wrist);
    this.stump.copy(hand.wrist);
    hand.fingers.set(open.fingers);
    pole.set(0.75, 0.75, 0.1).lerp(other.set(0.35, 0.5, 1), smoothstep(1.5, 2.1, time));
  }

  private short(): void {
    const { hand, pole } = this.body.left;
    hand.wrist.set(-0.3, 1.3, 0.42);
    frameOf(hand.along, hand.inward, turnA).invert();
    frameOf(point.set(0.1, -0.5, -0.86), other.set(0.6, -0.6, 0.3), hand.facing).multiply(turnA);
    hand.shape([[0.2, 0.3, 0.3, 0.3, 0.4], [0.35, 0.4, 0.3, 0.1, 0], [0.38, 0.42, 0.3, 0, 0], [0.4, 0.45, 0.3, -0.08, 0], [0.4, 0.45, 0.3, -0.16, 0]]);
    pole.set(-1, 0.2, 0.3);
  }

  private sit(): void {
    const { feet, knees, soles } = this.body;

    for (let i = 0; i < 2; i++) {
      const out = i === 0 ? -1 : 1;
      feet[i].set(PEG.x * out, PEG.y, PEG.z);
      knees[i].set(0.5 * out, 0.15, -1);
      soles[i].identity();
    }
  }

  get players(): readonly Mesh[] {
    this.limb.rehearse();

    return [...this.limb.doubles, ...this.limb.solids, ...this.gape.rehearsal(), this.gape.gullet, this.gape.tongue, this.locks.mesh];
  }

  reset(): void {
    const { figure, uniforms } = this.creature;
    for (const name of ['neck2', 'head']) figure.joint(name).slide.set(0, 0, 0);
    figure.joint('jaw').turn.identity();
    uniforms.uShroud.value = 1;
    uniforms.uPress.value = 0;
    uniforms.uGlimColor.value.set(0, 0, 0);
    this.arm.share = 0;
    this.limb.reset();
    this.gape.reset();
    this.gape.gullet.removeFromParent();
    this.gape.tongue.removeFromParent();
    this.locks.mesh.removeFromParent();
    figure.parts.hair.visible = true;
  }
}
