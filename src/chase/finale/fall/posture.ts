import { Quaternion, Vector3 } from 'three';

export interface LimbShape {
  readonly first: Vector3;
  readonly second: Vector3;
}

export interface Posture {
  readonly at: Vector3;
  readonly turn: Quaternion;
  readonly bend: Quaternion;
  readonly arms: readonly [LimbShape, LimbShape];
  readonly legs: readonly [LimbShape, LimbShape];
  readonly ankles: [number, number];
}

type Triple = readonly [number, number, number];

export interface PostureSeed {
  readonly bend?: Triple;
  readonly arms: readonly [Triple, Triple, Triple, Triple];
  readonly legs: readonly [Triple, Triple, Triple, Triple];
  readonly ankles?: readonly [number, number];
}

const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);
const DEGREE = Math.PI / 180;
const spare = new Quaternion();

const limb = (): LimbShape => ({ first: new Vector3(0, -1, 0), second: new Vector3(0, -1, 0) });

export const createPosture = (): Posture => ({
  at: new Vector3(),
  turn: new Quaternion(),
  bend: new Quaternion(),
  arms: [limb(), limb()],
  legs: [limb(), limb()],
  ankles: [-0.4, -0.4],
});

export const bendOf = ([stoop, roll, twist]: Triple, out: Quaternion): Quaternion => {
  out.setFromAxisAngle(Y, twist * DEGREE);
  out.multiply(spare.setFromAxisAngle(Z, roll * DEGREE));

  return out.multiply(spare.setFromAxisAngle(X, -stoop * DEGREE));
};

export const shape = (out: Posture, { bend = [0, 0, 0], arms, legs, ankles = [-0.4, -0.4] }: PostureSeed): Posture => {
  bendOf(bend, out.bend);

  for (const i of [0, 1] as const) {
    out.arms[i].first.set(...arms[i * 2]).normalize();
    out.arms[i].second.set(...arms[i * 2 + 1]).normalize();
    out.legs[i].first.set(...legs[i * 2]).normalize();
    out.legs[i].second.set(...legs[i * 2 + 1]).normalize();
    out.ankles[i] = ankles[i];
  }

  return out;
};

export const mixShape = (out: Posture, other: Posture, share: number): void => {
  if (share <= 0) return;

  out.bend.slerp(other.bend, share);

  for (const i of [0, 1] as const) {
    out.arms[i].first.lerp(other.arms[i].first, share).normalize();
    out.arms[i].second.lerp(other.arms[i].second, share).normalize();
    out.legs[i].first.lerp(other.legs[i].first, share).normalize();
    out.legs[i].second.lerp(other.legs[i].second, share).normalize();
    out.ankles[i] += (other.ankles[i] - out.ankles[i]) * share;
  }
};
