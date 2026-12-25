import { Line3, type PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { clamp, lerp, noise2, smoothstep, wrapAngle } from '../../../core/math';
import { HANDS } from '../../creature/Arm';
import { Track } from '../track';
import { ACT as FALL } from './beats';
import type { Chest } from './Chest';
import { type Haunt, LAIR } from './Haunt';
import { aimed, type Me } from './Me';
import { mixShape, createPosture, shape, type Posture } from './posture';
import type { Stage } from './Stage';
import { STAND, type Stride } from './Stride';
import type { Bearing, Titan } from './Titan';

const DEGREE = Math.PI / 180;
const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);
const TURNED = Math.PI;

const GRIP = 0.052;

const ratchet = (time: number, times: readonly number[], span: number): number => {
  let sum = 0;

  for (const at of times) {
    sum += smoothstep(at - 0.02, at + span, time);
  }

  return sum / times.length;
};

const LYING = shape(createPosture(), {
  bend: [34, 0, 0],
  arms: [[-0.5, -0.62, 0.6], [0.05, -0.75, -0.66], [0.5, -0.62, 0.6], [-0.05, -0.72, -0.7]],
  legs: [[-0.2, -1, -0.12], [-0.02, -1, 0.05], [0.3, -0.84, -0.46], [0.02, -0.9, 0.44]],
  ankles: [-0.1, -0.25],
});
const FLAT = { first: new Vector3(0.36, -0.93, -0.06), second: new Vector3(0.14, -0.98, 0.1) } as const;
const PRONE = shape(createPosture(), {
  bend: [-24, 0, 0],
  arms: [[-0.42, 0.88, -0.2], [0.1, 0.96, -0.28], [0.42, 0.88, -0.2], [-0.1, 0.96, -0.28]],
  legs: [[-0.05, -1, 0], [0, -1, 0.03], [0.24, -0.94, 0.1], [0.1, -0.86, 0.5]],
  ankles: [0.5, 0.4],
});
const HUNG = shape(createPosture(), {
  bend: [8, 0, 4],
  arms: [[-0.5, 0.82, -0.28], [-0.05, 0.95, -0.3], [0.52, 0.8, -0.2], [0.1, 0.94, -0.32]],
  legs: [[0.02, -1, 0], [0, -1, 0.02], [0.42, -0.72, -0.55], [0.12, -0.55, 0.82]],
  ankles: [0.35, 0.1],
});
const BROKEN = shape(createPosture(), {
  bend: [26, 0, 0],
  arms: [[-0.6, 0.62, -0.5], [0.1, 0.7, -0.7], [0.6, 0.62, -0.5], [-0.1, 0.7, -0.7]],
  legs: [[-0.2, -0.62, -0.76], [-0.02, 0.86, -0.5], [0.42, -0.62, -0.62], [0.05, -0.62, 0.78]],
  ankles: [0.5, 0.1],
});
const FOLDED = shape(createPosture(), {
  bend: [6, 0, 0],
  arms: [[-0.62, -0.68, -0.38], [0.45, 0.05, -0.88], [0.62, -0.68, -0.38], [-0.45, 0.05, -0.88]],
  legs: [[-0.34, 0.5, -0.8], [0.12, 0.95, -0.08], [0.34, 0.44, -0.83], [-0.1, 0.95, -0.02]],
  ankles: [0.4, 0.3],
});

const PACKED = shape(createPosture(), {
  bend: [4, 0, 0],
  arms: [[-0.62, -0.68, -0.38], [0.45, 0.05, -0.88], [0.62, -0.68, -0.38], [-0.45, 0.05, -0.88]],
  legs: [[-0.86, 0, -0.4], [0, 0.95, -0.03], [0.88, -0.06, -0.35], [0, 0.97, -0.02]],
  ankles: [0.4, 0.3],
});
const NEST = new Vector3(0, 1.39, 0.155);
const RECLINE = 0.47;
const CHEST = 2;
const SKIN = 0.0095;
const BOOT = 0.058;
const CLENCH = [1.5, 1.75, 1.3] as const;

const HAND_ALONG = new Track([[5.1, 0.86], [5.24, 0.62], [5.38, -0.15], [5.52, -1.1], [5.72, -2.1], [5.94, -3.1], [6.2, -4.2], [6.48, -5.2], [6.76, -6.0], [7, LAIR + 0.46], [9.5, LAIR + 0.45], [10.9, LAIR + 0.29], [11.2, LAIR + 0.3]]);
const HAND_ASIDE = new Track([[5.1, 0.17], [5.24, 0.62], [5.38, 0.9], [5.52, 0.72], [5.72, 0.32], [6, 0.2], [6.76, 0.1], [7, 0]]);
const HAND_UP = new Track([[5.1, 0.16], [5.24, 0.5], [5.38, 0.55], [5.52, 0.5], [5.72, 0.36], [6.76, 0.34], [6.9, 0.4], [7.14, 1.3], [7.4, 2.7], [7.55, 3.0], [7.72, 2.93], [8, 2.95]]);
const SPIN = new Track([[5.1, 0], [5.22, 18], [5.42, 118], [5.6, 176], [5.75, 184], [5.95, 180]]);
const ROLL = new Track([[5.14, 0], [5.3, 40], [5.5, 150], [5.62, 186], [5.8, 180]]);
const NAPE = new Track([[5.1, -92], [5.3, -40], [5.5, 40], [5.64, 78], [5.8, 88], [6.9, 90]]);
const FLIP = new Track([[6.9, -90], [7.1, -112], [7.34, -168], [7.52, -186], [7.75, -178], [8, -180], [11.18, -180], [11.3, -196], [11.5, -226], [11.66, -262], [11.86, -318], [12.02, -352], [12.3, -360]]);
const GAZE = new Track([[6.9, 0], [7.1, -18], [7.34, -120], [7.52, -196], [7.75, -172], [8, -182], [8.6, -180], [10.9, -181], [11.14, -196], [11.3, -226], [11.45, -238], [11.68, -243], [11.84, -282], [12, -346], [12.12, -364], [12.3, -360], [12.68, -363], [12.98, -416], [13.5, -422], [13.86, -368], [14.6, -362], [15.05, -363]]);
const FIELD = new Track([[0, 49], [0.7, 47], [1.3, 48], [2.4, 49], [2.9, 47], [3.7, 40], [4.12, 38], [4.41, 33], [4.8, 54], [5.3, 78], [5.8, 70], [6.9, 70], [7.4, 82], [8, 66], [9, 60], [11, 56], [11.6, 70], [12.2, 78], [13, 70], [13.8, 74], [15, 72], [17.4, 66], [20, 56], [23, 50], [24.05, 54], [24.3, 74]]);
const LAIR_EYE = new Vector3(0, 1.59, 0.045);
const RIDE_EYE = new Vector3(0, 1.575, 0.085);
const ENTER = new Track([[11.2, 0], [11.4, 0.7], [11.66, 0.96], [11.9, 1]]);
const DEPTH = new Track([[11.2, -0.74], [11.7, -0.72], [11.99, -0.6], [12.1, -0.46], [12.3, -0.43], [12.37, -0.42], [12.48, -0.24], [12.66, -0.21], [12.73, -0.2], [12.84, 0.012], [13, 0]]);
const RAISE = new Track([[11.2, -0.12], [11.66, -0.1], [11.99, 0.1], [12.4, 0.05], [12.84, 0]]);

const spot = new Vector3();
const way = new Vector3();
const other = new Vector3();
const hand = new Vector3();
const boot = new Vector3();
const turn = new Quaternion();
const spare = new Quaternion();
const nip = new Vector3();
const base = new Quaternion();
const sway = new Quaternion();
const pose = createPosture();

export class Play {
  private readonly shin = new Line3();
  readonly look = new Vector3();
  field = 70;

  private readonly gaze = new Quaternion();

  constructor(private readonly stage: Stage, private readonly me: Me, private readonly titan: Titan, private readonly stride: Stride, private readonly haunt: Haunt) {}

  begin(): void {
    this.gaze.copy(this.stage.turn);
  }

  private tumble(yaw: number, roll: number, out: Quaternion): Quaternion {
    out.setFromAxisAngle(Y, this.stage.yaw + yaw * DEGREE);
    out.multiply(spare.setFromAxisAngle(X, Math.PI / 2));

    return out.multiply(spare.setFromAxisAngle(Y, roll * DEGREE));
  }

  private wheel(angle: number, out: Quaternion): Quaternion {
    return out.setFromAxisAngle(Y, this.stage.yaw).multiply(spare.setFromAxisAngle(X, angle * DEGREE));
  }

  handAt(time: number, out: Vector3): Vector3 {
    return this.stage.at(HAND_ALONG.at(time), HAND_ASIDE.at(time), HAND_UP.at(time), out);
  }

  lie(time: number): void {
    const { me, stage } = this;
    const { posture } = me;
    const retreat = 0.1 * smoothstep(1.4, 4.2, time);
    stage.at(-retreat, 0, 0.115, posture.at);
    this.tumble(0, 0, posture.turn);
    copy(posture, LYING);
    const kick = Math.sin(time * 9) * smoothstep(1.2, 2.2, time) * (1 - smoothstep(4.3, 4.6, time));
    const spread = 1 - smoothstep(1.7, 3.1, time);
    posture.legs[1].first.lerp(FLAT.first, spread).normalize();
    posture.legs[1].second.lerp(FLAT.second, spread).normalize();
    posture.legs[1].first.y += 0.03 * kick;
    posture.legs[1].second.z += 0.12 * kick;
    me.feet[0].share = 0;
    this.watch(time);
  }

  private watch(time: number): void {
    const { me, look, stage } = this;
    const eye = me.sight();
    way.subVectors(look, eye);
    aimed(way, Y, base);
    const drowsy = 1 - smoothstep(0.42, 1.25, time);
    const jolt = this.stride.jolt(time);
    turn.setFromAxisAngle(Z, (-0.32 * drowsy + 0.05) * stage.side);
    base.multiply(turn).multiply(turn.setFromAxisAngle(X, -0.16 * drowsy + 0.02 * jolt));
    me.head.copy(base);
    this.gaze.copy(base);
  }

  haul(time: number): void {
    const { me, stage } = this;
    const { posture } = me;
    this.handAt(time, hand);
    const spin = SPIN.at(time);
    const roll = ROLL.at(time);
    const share = smoothstep(5.18, 5.6, time);
    copy(posture, LYING);
    mixShape(posture, PRONE, share);
    this.tumble(spin, roll, posture.turn);
    way.copy(Z).applyQuaternion(turn.setFromAxisAngle(Y, stage.yaw + spin * DEGREE));
    const free = smoothstep(5.1, 5.36, time);
    const behind = lerp(0.86, 0.84, free);
    stage.at(0, 0, 0.115, spot);
    other.copy(hand).addScaledVector(way, behind);
    other.y = stage.height(other.x, other.z) + 0.115 + 0.1 * Math.sin(smoothstep(5.2, 5.62, time) * Math.PI);
    posture.at.lerpVectors(spot, other, free);
    const jolt = noise2(time * 13, 1, 5) - 0.5;
    posture.at.y += 0.025 * jolt * share;
    me.feet[0].share = 1;
    me.feet[0].at.copy(hand);
    me.feet[0].pole.copy(Y).addScaledVector(way, -0.3);
    base.setFromAxisAngle(Y, stage.yaw + spin * DEGREE).multiply(spare.setFromAxisAngle(X, Math.PI / 2)).multiply(spare.setFromAxisAngle(Y, roll * DEGREE)).multiply(spare.setFromAxisAngle(X, NAPE.at(time) * DEGREE));
    me.head.copy(this.gaze).slerp(base, smoothstep(5.1, 5.2, time));
    const shake = share * (1 - smoothstep(6.6, 6.9, time));
    turn.setFromAxisAngle(Z, (noise2(time * 9, 3, 8) - 0.5) * 0.34 * shake).multiply(spare.setFromAxisAngle(X, (noise2(time * 11, 7, 9) - 0.42) * 0.2 * shake));
    me.head.multiply(turn);
    me.sight();
    this.claw(time);
  }

  claw(time: number): void {
    const { me, stage } = this;
    const share = smoothstep(5.14, 5.3, time) * (1 - smoothstep(6.92, 7.12, time));
    const { claws } = FALL;
    const yaw = stage.yaw;
    way.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    other.set(Math.cos(yaw), 0, -Math.sin(yaw));

    for (const i of [0, 1] as const) {
      const glove = me.hands[i];
      glove.share = share;
      if (share <= 0) continue;

      const sign = i === 0 ? -1 : 1;
      const own = claws.filter((_, k) => k % 2 === i);
      let since = 1;
      let until = 1;

      for (const at of own) {
        if (time >= at) since = time - at;
        else if (until === 1) until = at - time;
      }

      const caught = smoothstep(0.3, 0.42, since) < 1 && since < 1 ? 1 - smoothstep(0.3, 0.42, since) : 0;
      const slip = clamp(since / 0.36, 0, 1);
      const raised = Math.max(0, 1 - caught) * smoothstep(0, 0.14, until);
      const reach = caught > 0 ? lerp(0.34, 0.6, slip) : lerp(0.6, 0.34, smoothstep(0.42, 0.56, since));
      const flutter = (noise2(time * 23, i * 5, 3) - 0.5) * caught;
      spot.copy(me.eye).addScaledVector(way, reach).addScaledVector(other, sign * (0.2 - 0.05 * slip) + 0.012 * flutter);
      const ground = stage.height(spot.x, spot.z);
      glove.wrist.set(spot.x, ground + 0.062 + 0.075 * raised + 0.006 * flutter, spot.z).addScaledVector(way, -0.085);
      boot.copy(way).addScaledVector(other, -sign * (0.16 + 0.1 * flutter));
      boot.y = -0.3 + 0.45 * raised;
      hand.copy(Y).addScaledVector(way, 0.25);
      me.twin.arms[i].aim(boot.normalize(), hand.normalize(), glove.hand);
      glove.pole.copy(Y).multiplyScalar(0.45).addScaledVector(other, sign);
      glove.loose.fill(1);

      for (let digit = 0; digit < 5; digit++) {
        const lag = noise2(time * 9 + digit * 3.7, i * 11, 13) - 0.5;
        me.twin.arms[i].relax(digit, clamp(lerp(0.95, 0.62, caught) + 0.3 * lag * caught + 0.08 * raised, 0, 1.05), glove.fingers);
      }
    }
  }

  hang(time: number): void {
    const { me } = this;
    const { posture } = me;
    this.handAt(time, hand);
    const flip = FLIP.at(time);
    const up = smoothstep(6.95, 7.5, time);
    copy(posture, PRONE);
    mixShape(posture, HUNG, smoothstep(7, 7.5, time));
    this.wheel(flip, posture.turn);
    const since = Math.max(0, time - 7.5);
    const ease = Math.exp(-since * 1.05) * smoothstep(7.2, 7.6, time);
    sway.setFromAxisAngle(way.copy(Z).applyQuaternion(turn.setFromAxisAngle(Y, this.stage.yaw)), 0.2 * Math.sin(since * 4.1 + 0.6) * ease);
    sway.multiply(spare.setFromAxisAngle(way.copy(X).applyQuaternion(turn), 0.11 * Math.sin(since * 3.7) * ease + 0.012 * Math.sin(time * 2.1)));
    posture.turn.premultiply(sway);
    way.set(0, 1, 0).applyQuaternion(posture.turn);
    const length = lerp(0.84, 0.853, up);
    posture.at.copy(hand).addScaledVector(way, length);
    const floor = this.stage.height(posture.at.x, posture.at.z) + 0.115;
    posture.at.y = Math.max(posture.at.y, floor);
    me.feet[0].share = 1;
    me.feet[0].at.copy(hand);
    me.feet[0].pole.copy(Z).applyQuaternion(posture.turn).negate();
    this.wheel(GAZE.at(time), me.head).premultiply(sway);
    me.sight();
    this.claw(time);
  }

  enfold(time: number): void {
    const { me, titan } = this;
    const { posture } = me;
    const snap = (at: number): number => 0.62 * smoothstep(at - 0.01, at + 0.07, time) + 0.38 * smoothstep(at + 0.05, at + 0.42, time);
    const left = snap(FALL.folds[0]);
    const right = snap(FALL.folds[1]);
    copy(posture, HUNG);
    copy(pose, BROKEN);
    mixShape(posture, pose, left);
    if (left > 0) fold(posture, left, right);

    mixShape(posture, FOLDED, smoothstep(11.7, 12.2, time));
    mixShape(posture, PACKED, smoothstep(12.7, 13.7, time));
    const { root } = titan.creature;
    this.wheel(FLIP.at(time), turn);
    const inside = smoothstep(12, 12.9, time);
    spare.copy(root.quaternion).multiply(titan.chest.facing);
    posture.turn.copy(turn).slerp(spare.multiply(sway.setFromAxisAngle(X, RECLINE)), inside);
    base.copy(posture.turn);
    this.wheel(GAZE.at(time), me.head);
    const share = ENTER.at(time);
    this.handAt(time, hand);
    way.set(0, 1, 0).applyQuaternion(posture.turn);
    spot.copy(hand).addScaledVector(way, 0.853);
    posture.at.set(0, 0, 0);
    other.copy(me.sight());
    way.copy(other).add(spot);
    boot.copy(LAIR_EYE);
    boot.z += DEPTH.at(time);
    boot.y += RAISE.at(time);
    titan.chest.carry(boot, boot);
    titan.out(boot, boot);
    me.eye.lerpVectors(way, boot, share);
    posture.at.copy(me.eye).sub(other).lerp(this.nest(way), inside);
    me.feet[0].share = 1 - smoothstep(FALL.folds[0] - 0.02, FALL.folds[0] + 0.1, time);
    me.feet[0].at.copy(hand);
    me.feet[0].pole.copy(Z).applyQuaternion(posture.turn).negate();
  }

  private settle(time: number): void {
    const { haunt, stage, titan } = this;

    if (time < FALL.leave) {
      stage.at(LAIR, 0, 0, spot);
      titan.place(spot, stage.yawAt(LAIR));

      return;
    }

    if (time < FALL.later) haunt.leave(time);
    else haunt.lurk(time);

    const { root } = titan.creature;
    root.position.copy(haunt.at);
    root.rotation.set(haunt.pitch, haunt.yaw, haunt.roll, 'YXZ');
    root.updateMatrixWorld(true);
  }

  await(time: number, seconds: number): void {
    const { titan, haunt } = this;
    const { bearing } = titan;
    this.settle(time);
    crouch(bearing, time);
    bearing.gaze.set(0, 1, -6);
    titan.solve(seconds);
    this.field = FIELD.at(time);
    this.stage.near = haunt.along;
    titan.creature.root.updateMatrixWorld(true);
  }

  grapple(time: number, seconds: number): void {
    const { titan, me } = this;
    const { bearing, creature } = titan;
    this.settle(time);
    stoop(bearing, 1, time);
    const { long, short } = bearing;
    const pushing = smoothstep(11.86, 12.02, time);
    const leaving = smoothstep(12.86, 13.3, time);
    me.ankle(0, boot);
    titan.into(boot, long.palm);
    long.palm.x += GRIP;

    if (pushing > 0) {
      spot.set(0.02, -0.22, -0.2).applyQuaternion(me.head).add(me.eye);
      titan.into(spot, hand);
      hand.set(0.03, 1.36, DEPTH.at(Math.min(time, 13)) - 0.16);
      long.palm.lerp(hand, pushing);
      long.along.lerp(other.set(-0.72, 0.5, 0.1), pushing);
      long.inward.lerp(other.set(0.05, 0.1, 1), pushing);
      long.pole.lerp(other.set(0.9, -0.3, -0.5), pushing);
      long.wrap = 1 - pushing;
      long.grasp = pushing > 0.5 ? HANDS.open : HANDS.wrap;
      long.raise *= 1 - pushing;
    }

    if (leaving > 0) {
      long.palm.lerp(other.set(0.5, 0.9, -0.3), leaving);
      long.along.lerp(other.set(0.05, -1, -0.1), leaving);
      long.inward.lerp(other.set(-1, 0, 0.2), leaving);
      long.grasp = HANDS.claw;
    }

    const second = smoothstep(11.5, 11.8, time) * (1 - smoothstep(12.7, 13.1, time));
    me.ankle(0, boot);
    titan.into(boot, hand);
    hand.x -= GRIP;
    short.palm.lerp(hand, second);
    short.along.lerp(other.set(0.3, 0.75, -0.55), second);
    short.inward.lerp(other.set(1, 0, 0), second);
    short.pole.lerp(other.set(-1, -0.4, 0.1), second);
    if (second > 0.4) short.grasp = HANDS.wrap;
    const away = smoothstep(12.7, 13.2, time);
    short.palm.lerp(other.set(-0.62, 1.25, 0.02), away);
    short.along.lerp(other.set(-0.1, -1, -0.2), away);
    titan.into(me.eye, bearing.gaze);
    bearing.feet[0].set(-0.17, 0, 0.1);
    bearing.feet[1].set(0.17, 0, -0.06);
    bearing.heels[0] = 0;
    bearing.heels[1] = 0;
    const over = smoothstep(10.9, 11.4, time) * (1 - smoothstep(12.2, 12.8, time));
    bearing.head.lerp(other.set(0.06, 2.1, -0.36), over);
    bearing.tilt = lerp(bearing.tilt, 14, over);
    bearing.jaw = lerp(bearing.jaw, 0.42, over);
    titan.solve(seconds);
    this.field = FIELD.at(time);
    creature.root.updateMatrixWorld(true);
  }

  meet(): void {
    this.stride.rootAt(FALL.waking, this.look);
    this.look.y += 1.1;
  }

  stand(time: number, seconds: number): void {
    const { titan, stage, me, stride } = this;
    const { bearing } = titan;
    stride.rootAt(time, spot);
    titan.place(spot, stage.yawAt(stride.along(time)) + TURNED);
    rise(bearing, time);
    stride.pose(bearing, titan, time);
    titan.into(me.eye, bearing.gaze);
    me.ankle(0, boot);
    this.seize(time, boot);
    titan.solve(seconds);
    const { crane } = FALL;
    const high = smoothstep(crane + 0.2, crane + 0.42, time) * (1 - smoothstep(4.5, 4.78, time));
    const risen = smoothstep(FALL.rise + 0.4, crane - 0.3, time);
    spot.copy(bearing.head);
    spot.y = lerp(lerp(spot.y - 0.12, 1.32, risen), spot.y - 0.3, high);
    titan.out(spot, spot);
    const down = smoothstep(4.56, 4.86, time);
    spot.lerp(boot, down * 0.8);
    this.look.lerp(spot, 1 - Math.exp(-(6 + 6 * down) * seconds));
    this.field = FIELD.at(time);
  }

  private seize(time: number, ankle: Vector3): void {
    const { bearing } = this.titan;
    const { long } = bearing;
    const share = smoothstep(4.42, 4.74, time);
    if (share <= 0) return;

    this.titan.into(ankle, hand);
    hand.y += 0.02;
    long.palm.lerp(way.copy(hand).add(other.set(0, 0.35 * (1 - share) + GRIP, 0)), share);
    long.along.lerp(other.set(-0.9, -0.2, -0.45), share);
    long.inward.lerp(other.set(0, -1, 0), share);
    long.pole.lerp(other.set(0.7, 0.8, 0.4), share);
    long.grasp = share > 0.5 ? HANDS.wrap : HANDS.open;
    long.wrap = smoothstep(FALL.ankle - 0.05, FALL.ankle + 0.1, time);
  }

  carryOff(time: number, seconds: number): void {
    const { titan, stage } = this;
    const { bearing } = titan;
    const along = ROOT_ALONG.at(time);
    const aside = ROOT_ASIDE.at(time);
    stage.at(along, aside, 0, spot);
    const back = smoothstep(6.55, 7.15, time);
    titan.place(spot, stage.yawAt(along) + TURNED * (1 + back));
    stoop(bearing, smoothstep(6.95, 7.5, time), time);
    this.handAt(time, hand);
    titan.into(hand, bearing.long.palm);
    titan.into(this.me.eye, bearing.gaze);
    this.steps(time);
    titan.solve(seconds);
    this.field = FIELD.at(time);
  }

  private steps(time: number): void {
    const { titan, stage } = this;
    const { bearing } = titan;

    for (const i of [0, 1] as const) {
      const phase = time / STEP + i * 0.5;
      const cycle = Math.floor(phase);
      const share = phase - cycle;
      const plant = (n: number, out: Vector3): Vector3 => {
        const at = Math.min((n + 0.32 - i * 0.5) * STEP, 7.2);
        const side = i === 0 ? -0.15 : 0.15;
        const facing = Math.cos(TURNED * (1 + smoothstep(6.55, 7.15, at)));

        return stage.at(ROOT_ALONG.at(at), ROOT_ASIDE.at(at) - side * facing, 0, out);
      };
      const goal = bearing.feet[i];
      plant(cycle, goal);
      const swing = smoothstep(0.62, 1, share);

      if (swing > 0) {
        goal.lerp(plant(cycle + 1, other), swing);
        goal.y += 0.12 * Math.sin(swing * Math.PI);
      }

      titan.into(goal, goal);
      bearing.heels[i] = 30 * Math.sin(swing * Math.PI);
    }
  }

  inside(time: number, prey: Vector3 | null): void {
    const { titan, me, haunt } = this;
    const { chest, creature } = titan;
    chest.carry(RIDE_EYE, other);
    titan.out(other, boot);
    turn.copy(chest.facing).premultiply(creature.root.quaternion);
    let { yaw } = haunt;

    if (prey) {
      const off = wrapAngle(Math.atan2(boot.x - prey.x, boot.z - prey.z) - yaw);
      yaw += clamp(off, -0.75, 0.75) * smoothstep(FALL.glimmer + 0.1, FALL.gather, time);
    }

    base.setFromAxisAngle(Y, yaw).multiply(spare.setFromAxisAngle(X, -0.05));
    spare.copy(turn).multiply(sway.setFromAxisAngle(X, 0.5));
    me.head.copy(base).slerp(spare, 0.3);
    copy(me.posture, PACKED);
    me.posture.turn.copy(turn).multiply(spare.setFromAxisAngle(X, RECLINE));
    this.lodge(boot);
    this.field = FIELD.at(time);
  }

  private lodge(eye: Vector3): void {
    const { me } = this;
    me.posture.at.set(0, 0, 0);
    me.sight();
    this.nest(me.posture.at);
    me.eye.copy(eye);
    me.feet[0].share = 0;
  }

  private nest(out: Vector3): Vector3 {
    const { titan, me } = this;
    titan.out(titan.chest.carry(NEST, out), out);

    return out.sub(me.twin.bones.points[CHEST]);
  }

  cling(time: number, chest: Chest): void {
    const { me, titan } = this;
    const { creature } = titan;
    const share = smoothstep(FALL.close - 0.05, FALL.close + 0.4, time);
    spare.copy(titan.chest.facing).premultiply(creature.root.quaternion);

    for (const i of [0, 1] as const) {
      const glove = me.hands[i];
      glove.share = share;
      if (share <= 0) continue;

      const sign = i === 0 ? -1 : 1;
      const tremble = (noise2(time * 13, i * 7, 31) - 0.5) * 0.12;
      const slot = i === 0 ? 8 : 9;
      const held = i === 0 ? 0.42 : 0.47;
      chest.along(slot, held + 0.1, way);
      chest.along(slot, held - 0.1, spot);
      way.sub(spot).normalize();
      chest.along(slot, held, spot);
      titan.out(spot, spot);
      boot.set(-sign * 0.25, 0.12 * tremble, -1);
      boot.addScaledVector(way, -boot.dot(way)).normalize();
      other.crossVectors(way, boot).multiplyScalar(-sign);
      way.copy(boot).applyQuaternion(spare);
      boot.copy(other).applyQuaternion(spare);
      glove.wrist.copy(spot).addScaledVector(way, -0.088).addScaledVector(boot, 0.03);
      me.twin.arms[i].aim(way, boot, glove.hand);
      glove.pole.set(sign * 0.8, -0.6, 0.3).applyQuaternion(spare);
      glove.loose.fill(1);
      const arm = me.twin.arms[i];
      arm.relax(0, 0.1, glove.fingers);
      glove.wrist.sub(me.posture.at);
      arm.free(glove, me.twin.chest);
      glove.wrist.add(me.posture.at);

      for (let digit = 1; digit < 5; digit++) {
        arm.curlOnto((point) => chest.gap(slot, titan.into(point.add(me.posture.at), nip)) - SKIN, digit, CLENCH, glove.fingers);
      }
    }
  }

  yearn(time: number): void {
    const { me, titan } = this;
    const share = smoothstep(FALL.gather + 0.35, FALL.strike + 0.1, time);
    if (share <= 0) return;

    const glove = me.hands[1];
    const arm = me.twin.arms[1];
    const shiver = 0.012 * (noise2(time * 11, 5, 17) - 0.5);
    spot.set(0.17 + shiver, -0.2 + 0.05 * share, -0.34 - 0.14 * share).applyQuaternion(me.head).add(me.eye);
    glove.share = 1;
    glove.wrist.lerp(spot, share);
    way.set(-0.12, 0.22, -1).applyQuaternion(me.head).normalize();
    other.set(-0.35, -1, -0.1).applyQuaternion(me.head).normalize();
    arm.aim(way, other, spare);
    glove.hand.slerp(spare, share);
    glove.pole.set(0.8, -0.7, 0.3).applyQuaternion(titan.creature.root.quaternion);

    for (let digit = 0; digit < 5; digit++) {
      arm.relax(digit, lerp(0.9, 0.16 + 0.1 * noise2(time * 5, digit * 3.1, 7), share), glove.fingers);
    }
  }

  grasp(time: number, prey: Vector3): void {
    const { titan, me } = this;
    const { creature, long } = titan;
    const share = smoothstep(FALL.gather + 0.3, FALL.strike + 0.12, time);
    if (share <= 0) return;

    const { figure } = creature;
    figure.joint('handR').carry(long.palmRest, spot);
    way.copy(prey).setY(prey.y + 0.75).sub(me.eye).applyQuaternion(spare.copy(me.head).invert()).normalize();
    way.x = clamp(way.x, -0.3, 0.24) + 0.175;
    way.y = clamp(way.y, -0.12, 0.05) + 0.015;
    way.z = -0.92 - 0.14 * smoothstep(FALL.strike, FALL.black, time);
    way.applyQuaternion(me.head).add(me.eye);
    titan.into(way, hand);
    long.palm.lerpVectors(spot, hand, share);
    spare.copy(creature.root.quaternion).invert().multiply(me.head);
    way.set(-0.3, 0.5, -0.81).applyQuaternion(spare);
    other.set(-0.12, -0.84, -0.53).applyQuaternion(spare);
    base.copy(figure.joint('handR').facing);
    long.orient(way, other, sway);
    long.facing.copy(base).slerp(sway, share);
    long.pole.set(0.8, 0.15, 0.5);
    long.shrug(0.1 * share, 0.5 * share);
    long.shape(HANDS.claw, 1);
    long.shape(HANDS.splay, 0.92);
    long.solve();
    figure.solve();
    figure.commit();
  }

  private boots(): void {
    const { me, titan, shin } = this;
    titan.into(me.ankle(0, boot), shin.start);
    titan.into(me.knee(0, boot), shin.end);
    titan.surface = this;
  }

  gap(point: Vector3): number {
    const { start, end } = this.shin;
    const share = clamp(nip.subVectors(point, start).dot(other.subVectors(end, start)) / other.lengthSq(), -0.12, 0.7);

    return nip.addScaledVector(other, -share).length() - BOOT;
  }

  view(camera: PerspectiveCamera): void {
    camera.position.copy(this.me.eye);
    camera.quaternion.copy(this.me.head);
    camera.fov = this.field;
    camera.updateMatrixWorld(true);
    this.boots();
  }
}

const STEP = 0.52;
const ROOT_ALONG = new Track([[5.1, STAND], [5.26, 2.3], [5.44, 0.7], [5.62, -1.5], [5.86, -3.4], [6.2, -4.9], [6.5, -6], [6.8, LAIR]]);
const ROOT_ASIDE = new Track([[5.1, 0], [5.3, 0.75], [5.5, 0.95], [5.75, 0.5], [6.2, 0.1], [6.8, 0]]);

const copy = (out: Posture, from: Posture): void => {
  out.bend.copy(from.bend);

  for (const i of [0, 1] as const) {
    out.arms[i].first.copy(from.arms[i].first);
    out.arms[i].second.copy(from.arms[i].second);
    out.legs[i].first.copy(from.legs[i].first);
    out.legs[i].second.copy(from.legs[i].second);
    out.ankles[i] = from.ankles[i];
  }
};

const fold = (out: Posture, left: number, right: number): void => {
  out.legs[0].first.set(0.02 - 0.4 * left, -1 + 0.88 * left, -0.9 * left).normalize();
  out.legs[0].second.set(0.06 * left, -1 + 1.9 * left, -0.6 * Math.sin(left * Math.PI) + 0.34 * left).normalize();
  out.legs[1].first.set(0.42, -0.72 + 0.6 * right, -0.55 - 0.35 * right).normalize();
  out.legs[1].second.set(0.12 - 0.18 * right, -0.55 + 1.46 * right, 0.82 - 0.48 * right - 1.1 * Math.sin(right * Math.PI)).normalize();
};

const rise = (b: Bearing, time: number): void => {
  const unfold = 0.5 + 0.5 * ratchet(time, FALL.cricks, 0.13);
  const crane = smoothstep(FALL.crane - 0.03, FALL.crane + 0.34, time);
  const bow = smoothstep(4.42, 4.76, time);
  const legs = smoothstep(0, 0.62, unfold);
  const back = smoothstep(0.2, 1, unfold);
  const breath = Math.sin(time * 2.4);
  const lean = legs * (1 - crane);
  b.pelvis.set(0.13 * lean, lerp(lerp(0.66, 1.08, legs), 1.13, crane), lerp(lerp(0.42, 0.34, legs), 0.28, crane));
  b.hips.set(lerp(lerp(50, 14, legs), -3, crane), 0, -7 * lean);
  b.chest.set(lerp(lerp(78, 36, back), -7, crane) + breath, -10 * lean, lerp(-15 * lean, 5, crane));
  b.stretch = lerp(0.17 * back, 0.27, crane);

  if (bow > 0) {
    b.pelvis.lerp(spot.set(0, 0.84, -0.18), bow);
    b.hips.x = lerp(b.hips.x, 48, bow);
    b.chest.x = lerp(b.chest.x, 82, bow);
    b.stretch = lerp(b.stretch, 0.18, bow);
  }

  const pitch = b.chest.x * DEGREE;
  const reach = 0.57 + b.stretch + 0.17;
  other.set(b.pelvis.x, b.pelvis.y + Math.cos(pitch) * reach, b.pelvis.z - Math.sin(pitch) * reach * 0.8);
  const top = way.set(0.015, other.y + 0.33, other.z - 0.07);
  b.head.set(other.x + 0.02 - 0.19 * back, other.y - lerp(0.08, 0.2, back), other.z - lerp(0.2, 0.15, back));
  const arc = Math.sin(crane * Math.PI) * 0.22;
  b.head.lerp(top, crane);
  b.head.z -= arc;
  b.head.x += arc * 0.4;
  if (bow > 0) b.head.lerp(spot.set(-0.05, 1.18, -1.05), bow);

  b.tilt = lerp(lerp(70, 158, back), 18, crane) + 22 * bow;
  b.nod = 0;
  b.feet[0].set(-0.13, 0, 0.36);
  b.feet[1].set(0.13, 0, lerp(0.42, -0.42, smoothstep(4.36, 4.62, time)));
  b.feet[1].y = 0.12 * Math.sin(smoothstep(4.36, 4.62, time) * Math.PI);
  b.heels[0] = 34 * bow + 10 * (1 - legs);
  b.heels[1] = 10 * (1 - legs);

  const lift = smoothstep(0.1, 0.55, unfold);
  const shoulder = other.set(0.2, b.pelvis.y + Math.cos(pitch) * (0.62 + b.stretch), b.pelvis.z - Math.sin(pitch) * 0.6);
  b.long.palm.set(0.3, 0.012, -0.42).lerp(spot.set(0.36, Math.max(0.2, shoulder.y - 1.05), shoulder.z + 0.02 - 0.05 * breath), lift);
  b.long.along.set(0.32, 0, -1).lerp(spot.set(0.03, -1, -0.06), lift);
  b.long.inward.set(0, -1, 0).lerp(spot.set(-0.8, 0, 0.6), lift);
  b.long.pole.set(0.6, 0.4, 0.7);
  b.long.grasp = lift > 0.4 ? HANDS.claw : HANDS.slap;
  b.long.wrap = 0;
  b.long.share = 1;
  tuck(b);
  b.jaw = 0.06 + 0.18 * crane;
  b.snarl = 0.2 + 0.2 * crane;
  b.lid = 0.6;
  b.strain = 0.3 * crane;
};

const crouch = (b: Bearing, time: number): void => {
  const load = smoothstep(FALL.gather, FALL.strike - 0.1, time);
  const breath = Math.sin(time * 1.7);
  const lunge = smoothstep(FALL.strike - 0.06, FALL.black, time);
  b.pelvis.set(0, 0.62 - 0.06 * load + 0.42 * lunge, 0.24 + 0.08 * load - 0.3 * lunge);
  b.hips.set(lerp(34, 12, lunge), 0, 0);
  b.chest.set(lerp(33 - 9 * load, 14, lunge) + 1.2 * breath, 0, 0);
  b.stretch = 0.08;
  b.head.set(0.05, 1.62, -0.72);
  b.tilt = 26;
  b.nod = 0;
  b.feet[0].set(-0.24, 0, 0.14);
  b.feet[1].set(0.26, 0, 0.3);
  b.heels[0] = 24;
  b.heels[1] = 34;
  b.long.palm.set(0.46, 0.02, -0.92);
  b.long.along.set(-0.2, -0.1, -1);
  b.long.inward.set(0, -1, 0);
  b.long.pole.set(0.8, 0.6, 0.3);
  b.long.grasp = HANDS.slap;
  b.long.wrap = 0;
  b.long.raise = 0;
  tuck(b);
  b.short.palm.y -= 0.13;
  b.short.palm.x -= 0.08;
  b.jaw = 0.1 + 0.2 * load;
  b.snarl = 0.3;
  b.strain = 0.4 * load;
};

const tuck = (b: Bearing): void => {
  const pitch = b.chest.x * DEGREE;
  const up = 0.5 + b.stretch * 0.8;
  const forward = 0.2;
  b.short.palm.set(-0.05, b.pelvis.y + Math.cos(pitch) * up - Math.sin(pitch) * forward, b.pelvis.z - Math.sin(pitch) * up - Math.cos(pitch) * forward);
  b.short.along.set(0.75, 0.62 * Math.cos(pitch), -0.62 * Math.sin(pitch) - 0.2);
  b.short.inward.set(0.1, Math.sin(pitch), Math.cos(pitch));
  b.short.pole.set(-0.8, -0.2, 0.5);
  b.short.grasp = HANDS.tucked;
  b.short.wrap = 0;
};

const stoop = (b: Bearing, raised: number, time: number): void => {
  b.pelvis.set(0, lerp(0.92, 1.04, raised), 0.02);
  b.hips.set(lerp(30, 2, raised), 0, 0);
  b.chest.set(lerp(56, 2, raised), 0, lerp(0, -4, raised));
  b.stretch = lerp(0.1, 0.12, raised);
  b.head.set(0, lerp(1.62, 2.24, raised), lerp(-0.62, -0.2, raised));
  b.tilt = lerp(10, 38, raised);
  b.nod = 0;
  b.long.along.set(-0.96, lerp(0, 0.1, raised), lerp(0.2, -0.24, raised));
  b.long.inward.set(lerp(-0.1, -0.15, raised), lerp(-0.1, 0, raised), lerp(1, -1, raised));
  b.long.pole.set(0.9, lerp(0.4, -0.3, raised), 0.5);
  b.long.grasp = HANDS.wrap;
  b.long.wrap = 1;
  b.long.raise = 0.55 * raised;
  tuck(b);
  b.jaw = 0.2 + 0.05 * Math.sin(time * 5);
  b.snarl = 0.35;
  b.strain = 0.2;
};

