import { lerp, smoothstep } from '../../core/math';
import { Cycle, type Key, Track } from './cycle';
import { Ch, type Pose, set3 } from './pose';

const DEGREE = Math.PI / 180;

const cycle = (...keys: Key[]): Cycle => new Cycle(keys);
const turn = (...keys: Key[]): Cycle => new Cycle(keys, DEGREE);
const track = (...keys: Key[]): Track => new Track(keys);
const fling = (...keys: Key[]): Track => new Track(keys, 1, true);
const bend = (...keys: Key[]): Track => new Track(keys, DEGREE);

interface Beat {
  curves: readonly (readonly [channel: Ch, curve: Cycle])[];
}

const GALLOP: Beat = {
  curves: [
    [Ch.PelvisR, cycle([0, -0.07], [0.12, -0.05], [0.27, 0.02], [0.43, 0.07], [0.55, 0.04], [0.8, -0.05])],
    [Ch.PelvisU, cycle([0, -0.005], [0.055, -0.065], [0.13, -0.04], [0.2, -0.045], [0.255, -0.095], [0.345, 0], [0.44, 0.06], [0.52, 0.055], [0.57, 0.045], [0.66, 0.06], [0.8, 0.06], [0.92, 0.035])],
    [Ch.PelvisF, cycle([0, 0.05], [0.1, 0.02], [0.22, 0], [0.36, 0.03], [0.49, 0.1], [0.57, 0.04], [0.64, 0], [0.8, 0], [0.93, 0.03])],
    [Ch.HipYaw, turn([0, -15], [0.13, 6], [0.2, 14], [0.33, -8], [0.5, 0], [0.7, 2], [0.88, -8])],
    [Ch.HipRoll, turn([0.07, -8], [0.27, 8], [0.42, 2], [0.57, -4], [0.8, 0])],
    [Ch.HipPitch, turn([0, 42], [0.1, 47], [0.25, 56], [0.35, 65], [0.46, 80], [0.54, 83], [0.61, 72], [0.68, 56], [0.78, 42], [0.9, 38])],
    [Ch.ChestYaw, turn([0, -20], [0.12, -23], [0.24, -13], [0.34, 9], [0.43, 27], [0.5, 23], [0.57, 7], [0.65, -7], [0.8, -15])],
    [Ch.ChestRoll, turn([0.2, 5], [0.57, -8], [0.8, 0])],
    [Ch.ChestPitch, turn([0, 73], [0.08, 77], [0.18, 68], [0.3, 57], [0.4, 60], [0.48, 76], [0.54, 89], [0.6, 85], [0.66, 82], [0.76, 82], [0.88, 77])],
    [Ch.ChestTwist, turn([0, -28], [0.12, -31], [0.25, -14], [0.36, 13], [0.45, 29], [0.52, 25], [0.6, 6], [0.67, -5], [0.82, -20])],
  ],
};

const WALK: Beat = {
  curves: [
    [Ch.PelvisR, cycle([0.2, -0.035], [0.5, 0.03], [0.85, 0.01])],
    [Ch.PelvisU, cycle([0.03, 0.01], [0.12, -0.03], [0.25, 0.005], [0.34, -0.03], [0.48, 0.012], [0.6, -0.022], [0.8, 0.01])],
    [Ch.PelvisF, cycle([0, 0.02], [0.3, -0.01], [0.5, 0.03], [0.75, -0.03])],
    [Ch.HipYaw, turn([0, -10], [0.2, 6], [0.4, 8], [0.62, -4])],
    [Ch.HipRoll, turn([0.14, -6], [0.42, 6], [0.8, 0])],
    [Ch.HipPitch, turn([0, 52], [0.3, 58], [0.55, 60], [0.8, 50])],
    [Ch.ChestYaw, turn([0, -10], [0.45, 16], [0.7, 2], [0.9, -10])],
    [Ch.ChestRoll, turn([0.2, 4], [0.7, -6])],
    [Ch.ChestPitch, turn([0, 70], [0.3, 66], [0.52, 80], [0.72, 82], [0.9, 74])],
    [Ch.ChestTwist, turn([0, -8], [0.3, -14], [0.5, 12], [0.7, -10], [0.88, 2])],
  ],
};

const STANCE_HEEL = bend([0, 30], [0.26, 3], [0.46, 9], [0.74, 38], [1, 78]);
const STANCE_TOES = bend([0, -8], [0.2, 0], [0.82, 0], [1, 38]);

const SWING_FORE = track([0, 0], [0.08, 0], [0.18, 0.08], [0.3, 0.24], [0.46, 0.53], [0.62, 0.84], [0.78, 1.06], [0.9, 1.12], [1, 1]);
const SWING_RISE = fling([0, 0], [0.08, 0.31], [0.18, 0.53], [0.3, 0.56], [0.46, 0.43], [0.62, 0.36], [0.78, 0.3], [0.89, 0.2], [0.96, 0.08], [1, 0]);
const SWING_HEEL = bend([0, 78], [0.09, 118], [0.22, 148], [0.4, 118], [0.58, 62], [0.77, 22], [0.91, 8], [1, 30]);
const SWING_TOES = bend([0, 38], [0.2, -14], [0.6, 6], [0.88, 22], [1, 8]);

const CREEP_PATH = [
  track([0, 0.05], [0.3, 0.34], [0.6, 0.36], [0.85, 0.2], [1, 0.05]),
  track([0, -0.72], [0.3, -0.42], [0.6, -0.26], [0.85, -0.38], [1, -0.7]),
  track([0, -0.3], [0.3, -0.12], [0.6, 0.38], [0.85, 0.74], [1, 0.62]),
] as const;

const HAND_PATH = [
  fling([0, 0.05], [0.07, 0.15], [0.2, 0.3], [0.36, 0.42], [0.52, 0.42], [0.66, 0.34], [0.78, 0.24], [0.87, 0.17], [0.94, 0.11], [1, 0.05]),
  fling([0, -0.72], [0.07, -0.63], [0.2, -0.46], [0.36, -0.32], [0.52, -0.22], [0.66, -0.1], [0.78, 0.04], [0.87, 0.02], [0.94, -0.28], [1, -0.7]),
  fling([0, -0.55], [0.07, -0.78], [0.2, -0.82], [0.36, -0.52], [0.52, -0.02], [0.66, 0.44], [0.78, 0.82], [0.87, 1.04], [0.94, 1], [1, 0.62]),
] as const;

const ELBOW_PATH = [
  track([0, 0.5], [0.12, 0.55], [0.3, 0.62], [0.5, 0.7], [0.68, 0.78], [0.84, 0.7], [0.93, 0.6], [1, 0.7]),
  track([0, 0.5], [0.12, 0.8], [0.3, 1], [0.5, 1], [0.68, 0.8], [0.84, 0.5], [0.93, 0.35], [1, 0.25]),
  track([0, -0.7], [0.12, -0.45], [0.3, -0.2], [0.5, 0], [0.68, 0.05], [0.84, -0.2], [0.93, -0.45], [1, -0.6]),
] as const;

const PALM_PATH = [
  track([0, 0], [0.12, -0.1], [0.3, -0.2], [0.56, -0.25], [0.8, -0.1], [1, 0]),
  track([0, -1], [0.1, -0.6], [0.28, -0.25], [0.5, -0.7], [0.68, -0.9], [0.84, -0.5], [0.93, -0.7], [1, -1]),
  track([0, 0], [0.1, -0.8], [0.28, -1], [0.5, -0.6], [0.68, 0.1], [0.84, 0.8], [0.93, 0.6], [1, 0]),
] as const;

const SHORT_PATH = [
  cycle([0, -0.2], [0.18, -0.28], [0.34, -0.14], [0.5, -0.12], [0.7, -0.3], [0.88, -0.34]),
  cycle([0, -0.22], [0.14, -0.14], [0.27, -0.46], [0.36, -0.6], [0.48, -0.56], [0.62, -0.3], [0.8, -0.2]),
  cycle([0, 0.3], [0.14, 0.52], [0.27, 0.52], [0.36, 0.3], [0.48, -0.14], [0.62, -0.32], [0.8, -0.05]),
] as const;

const WRIST = track([0, -0.6], [0.05, -0.45], [0.16, 0.3], [0.32, 0.55], [0.52, 0.4], [0.7, 0.1], [0.84, -0.5], [0.94, -0.7], [1, -0.3]);

const BLADE_LIFT = track([0, 0.16], [0.22, 0.6], [0.5, 0.44], [1, 0.1]);

export const bladeLift = (t: number): number => BLADE_LIFT.sample(t);

export interface Stance {
  heel: number;
  toes: number;
}

export interface Swing extends Stance {
  fore: number;
  rise: number;
}

export const stanceFoot = (t: number, out: Stance): void => {
  out.heel = STANCE_HEEL.sample(t);
  out.toes = STANCE_TOES.sample(t);
};

export const swingFoot = (t: number, brisk: number, out: Swing): void => {
  out.fore = SWING_FORE.sample(t);
  out.rise = SWING_RISE.sample(t) * lerp(0.36, 1, brisk);
  out.heel = lerp(STANCE_HEEL.sample(1 - t), SWING_HEEL.sample(t), 0.3 + 0.7 * brisk);
  out.toes = SWING_TOES.sample(t);
};

export const swingHand = (t: number, brisk: number, pose: Pose): void => {
  for (let k = 0; k < 3; k++) {
    pose[Ch.HandR + k] = lerp(CREEP_PATH[k].sample(t), HAND_PATH[k].sample(t), brisk);
    pose[Ch.ElbowR + k] = lerp(ELBOW_PATH[k].sample(t < 0.5 ? t * 0.2 : 1 - (1 - t) * 0.2), ELBOW_PATH[k].sample(t), brisk);
    pose[Ch.PalmR + k] = lerp(PALM_PATH[k].sample(1), PALM_PATH[k].sample(t), brisk);
  }

  pose[Ch.Wrist] = lerp(0.35 * (1 - t), WRIST.sample(t), brisk);
};

export const BEHIND = 0.36;

export const HEAD = { r: 0.02, u: 1.05, f: 0.34 };

const steady = (pose: Pose): void => {
  set3(pose, Ch.HeadR, HEAD.r, HEAD.u, HEAD.f);
  pose[Ch.HeadTilt] = 70 * DEGREE;
  pose[Ch.KneeOut] = 0.24;
  pose[Ch.PelvisF] -= BEHIND;
};

export const gallop = (phase: number, speed: number, held: number, pose: Pose): void => {
  const force = lerp(0.82, 1.08, smoothstep(8, 34, speed));

  for (const [channel, curve] of GALLOP.curves) {
    pose[channel] = curve.sample(phase);
  }

  const low = 0.82 - 0.05 * smoothstep(20, 40, speed);
  const middle = 62 * DEGREE;
  pose[Ch.PelvisU] = low + pose[Ch.PelvisU] * force;
  pose[Ch.ChestPitch] = middle + (pose[Ch.ChestPitch] - middle) * lerp(force, 0.42, held);
  pose[Ch.ChestTwist] *= 1 - 0.6 * held;
  pose[Ch.ShortOpen] = smoothstep(7, 15, speed);

  for (let k = 0; k < 3; k++) {
    pose[Ch.ShortR + k] = SHORT_PATH[k].sample(phase);
  }

  steady(pose);
};

export const creep = (phase: number, pose: Pose): void => {
  for (const [channel, curve] of WALK.curves) {
    pose[channel] = curve.sample(phase);
  }

  pose[Ch.PelvisU] += 0.76;
  steady(pose);
  pose[Ch.HeadU] -= 0.12;
  pose[Ch.HeadF] += 0.06;
  pose[Ch.KneeOut] = 0.4;
};

export const crouch = (clock: number, pose: Pose): void => {
  const breath = Math.sin(clock * 5.2) * (0.75 + 0.25 * Math.sin(clock * 0.83));
  pose[Ch.PelvisU] = 0.6 + breath * 0.008;
  pose[Ch.HipPitch] = 48 * DEGREE;
  pose[Ch.ChestPitch] = 74 * DEGREE - breath * 0.045;
  pose[Ch.ChestTwist] = 0.1;
  pose[Ch.ChestYaw] = 0.06;
  steady(pose);
  pose[Ch.HeadU] -= 0.2;
  pose[Ch.HeadF] += 0.08;
  pose[Ch.KneeOut] = 0.7;
};
