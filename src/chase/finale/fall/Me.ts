import { type Object3D, Quaternion, Vector3 } from 'three';
import type { FreeArm } from '../../../rider/RiderArm';
import { solveJoint } from '../../../rider/riderIk';
import type { RiderTwin } from '../../../rider/RiderTwin';
import { frameOf } from '../frame';
import { createPosture, type Posture } from './posture';

const X = new Vector3(1, 0, 0);

const first = new Vector3();
const second = new Vector3();
const across = new Vector3();
const hip = new Vector3();
const knee = new Vector3();
const way = new Vector3();
const local = new Vector3();
const chest = new Quaternion();

export interface Pull {
  readonly at: Vector3;
  readonly pole: Vector3;
  share: number;
}

const pull = (): Pull => ({ at: new Vector3(), pole: new Vector3(0, 1, 0), share: 0 });

const freeArm = (): FreeArm => ({ shoulder: new Vector3(), wrist: new Vector3(), hand: new Quaternion(), pole: new Vector3(0, 1, 0), fingers: new Float32Array(15), loose: new Float32Array(5), share: 0 });

export class Me {
  readonly posture: Posture = createPosture();
  readonly head = new Quaternion();
  readonly eye = new Vector3();
  readonly feet: readonly [Pull, Pull] = [pull(), pull()];
  readonly hands: readonly [FreeArm, FreeArm] = [freeArm(), freeArm()];

  constructor(readonly twin: RiderTwin) {}

  show(home: Object3D | null): void {
    const { root } = this.twin;

    if (!home) {
      root.removeFromParent();

      return;
    }

    if (root.parent !== home) home.add(root);
    root.visible = true;
  }

  begin(): void {
    this.twin.refresh();
    this.twin.loosen();

    for (const foot of this.feet) {
      foot.share = 0;
    }

    for (const hand of this.hands) {
      hand.share = 0;
      hand.loose.fill(0);
    }
  }

  sight(): Vector3 {
    const { twin, posture, head, eye } = this;
    twin.column(posture.at, posture.turn, posture.bend, head);

    return eye.copy(twin.skull);
  }

  ankle(index: number, out: Vector3): Vector3 {
    return out.copy(this.twin.legs[index].ankle).add(this.twin.root.position);
  }

  knee(index: number, out: Vector3): Vector3 {
    return out.copy(this.twin.legs[index].knee).add(this.twin.root.position);
  }

  solve(dt: number): void {
    const { twin, posture, head } = this;
    const { at, turn, bend, arms, legs, ankles } = posture;
    twin.root.position.copy(at);
    twin.root.quaternion.identity();
    twin.column(local.set(0, 0, 0), turn, bend, head);
    chest.multiplyQuaternions(turn, bend);

    twin.legs.forEach((leg, i) => {
      const { share, at: goal, pole } = this.feet[i];
      const [thigh, shin] = leg.spans;
      twin.hip(i, hip);
      first.copy(legs[i].first).applyQuaternion(turn);
      second.copy(legs[i].second).applyQuaternion(turn);
      across.copy(X).applyQuaternion(turn);

      if (share > 0) {
        way.subVectors(goal, at);
        solveJoint(hip, way, pole, thigh, shin, knee);
        const straight = way.distanceTo(hip) > thigh + shin ? 1 : 0;
        if (straight) knee.copy(hip).addScaledVector(second.subVectors(way, hip).normalize(), thigh);
        const lower = way.sub(knee).normalize();
        second.copy(legs[i].second).applyQuaternion(turn).lerp(lower, share).normalize();
        first.lerp(knee.sub(hip).normalize(), share).normalize();
      }

      across.addScaledVector(first, -across.dot(first)).normalize();
      leg.bend(twin.hips, hip, first, second, across, ankles[i], 0.1);
    });

    twin.arms.forEach((arm, i) => {
      first.copy(arms[i].first).applyQuaternion(chest);
      second.copy(arms[i].second).applyQuaternion(chest);
      arm.fall(twin.shoulder(i, hip), first, second, twin.chest, Math.max(dt, 1e-4));
      const hand = this.hands[i];
      if (hand.share <= 0) return;

      hand.shoulder.copy(hip);
      hand.wrist.sub(at);
      arm.free(hand, twin.chest);
      hand.wrist.add(at);
    });

    twin.settle();
  }

  shift(by: Vector3): void {
    this.posture.at.add(by);
    this.twin.root.position.add(by);
  }
}

export const aimed = (forward: Vector3, up: Vector3, out: Quaternion): Quaternion => {
  return frameOf(across.crossVectors(forward, up), local.copy(up).addScaledVector(forward, -up.dot(forward) / forward.lengthSq()), out);
};
