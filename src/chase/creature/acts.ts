import type { Vector3 } from 'three';
import { clamp, lerp, saturate, smoothstep } from '../../core/math';
import { type Key, Track } from './cycle';
import { Ch, createPose, mix, type Pose, set3 } from './pose';

const DEGREE = Math.PI / 180;

const track = (...keys: Key[]): Track => new Track(keys);
const bend = (...keys: Key[]): Track => new Track(keys, DEGREE);

const act = createPose();

export const swipeWind = (pose: Pose, wind: number, hold: number, side: number, clock: number): void => {
  const coil = hold * (0.7 + 0.3 * smoothstep(0.7, 1, wind));
  const shiver = Math.sin(clock * 47) * Math.sin(clock * 13.7) * 0.022 * smoothstep(0.55, 1, wind);

  pose[Ch.ChestYaw] -= (side < 0 ? 0.44 : 0.62) * coil;
  pose[Ch.ChestTwist] -= 0.4 * coil;
  pose[Ch.ChestPitch] -= 0.2 * coil;
  pose[Ch.ChestRoll] += 0.1 * coil * side;
  pose[Ch.HipYaw] -= 0.22 * coil;
  pose[Ch.PelvisU] -= 0.05 * coil;
  pose[Ch.Jaw] += 0.25 * coil;
  pose[Ch.Snarl] += 0.6 * coil;
  pose[Ch.Tense] = Math.max(pose[Ch.Tense], coil);

  act.set(pose);
  set3(act, Ch.HandR, 0.42 + shiver, 0.52 + shiver, -0.6 - 0.18 * smoothstep(0.6, 1, wind));
  set3(act, Ch.ElbowR, 0.75, 0.65, 0.1);
  set3(act, Ch.PalmR, -0.35, -0.1, 1);
  act[Ch.Wrist] = -0.25;
  act[Ch.HandFree] = 1;
  act[Ch.Grip] = 1;
  mix(pose, act, hold);
};

const LASH = track([0, -0.3], [0.35, 0.55], [0.7, 0.9], [1, 0.55]);

export const swipeStrike = (pose: Pose, strike: number, over: number, side: number, target: Readonly<Vector3>, chest: Readonly<Vector3>): void => {
  const dx = target.x - chest.x;
  const dz = target.z - chest.z;
  const bearing = Math.atan2(-dx, -Math.min(dz, -0.05));
  const aim = clamp((bearing + 0.75) * 0.62, -0.5, 1.25);
  const lead = LASH.sample(strike) * (side < 0 ? 0.6 : 0.42) + over * 0.5;
  const drive = smoothstep(0, 0.5, strike);

  pose[Ch.ChestYaw] = lerp(pose[Ch.ChestYaw] - 0.6, aim + lead * 0.6, drive);
  pose[Ch.ChestTwist] = lerp(-0.45, 0.45, drive);
  pose[Ch.ChestPitch] += lerp(-0.2, 0.18, drive);
  pose[Ch.ChestRoll] -= 0.2 * side * drive;
  pose[Ch.HipYaw] += 0.32 * lead + 0.25 * aim * drive;
  pose[Ch.PelvisR] += clamp(dx, -1, 1) * 0.16 * drive;
  pose[Ch.Jaw] = Math.max(pose[Ch.Jaw], 0.75 * drive);
  pose[Ch.Snarl] = 1;
  pose[Ch.Tense] = 1;
  pose[Ch.HandFree] = 1;
  pose[Ch.Grip] = 1;
  set3(pose, Ch.ElbowR, lerp(0.75, 0.55, drive), lerp(0.65, 0.35, drive), lerp(0.1, -0.35, drive));
  set3(pose, Ch.PalmR, lerp(-0.35, -1, drive), -0.15, lerp(1, 0.35, drive));
  pose[Ch.Wrist] = lerp(-0.55, 0.45, smoothstep(0.45, 1, strike));
};

const TRIP = track([0, 0], [0.1, 0.9], [0.24, 1], [0.5, 0.5], [0.8, 0.12], [1, 0]);
const SWIRL = track([0, 0.5], [0.16, 0.85], [0.4, 0.1], [0.62, -0.18], [1, 0]);

export const tripAt = (fall: number): number => TRIP.sample(fall);

export const stumble = (pose: Pose, fall: number, side: number, share = 1): void => {
  const trip = TRIP.sample(fall) * share;
  const swirl = SWIRL.sample(fall) * share;

  pose[Ch.PelvisU] -= 0.24 * trip;
  pose[Ch.PelvisR] += 0.14 * side * trip;
  pose[Ch.HipRoll] += 0.34 * side * trip;
  pose[Ch.HipPitch] += 0.16 * trip;
  pose[Ch.HipYaw] += 0.4 * swirl;
  pose[Ch.ChestPitch] += 0.3 * trip;
  pose[Ch.ChestYaw] += 0.7 * swirl;
  pose[Ch.ChestTwist] += 0.4 * trip;
  pose[Ch.HeadU] -= 0.2 * trip;
  pose[Ch.HeadR] += 0.08 * side * trip;
  pose[Ch.HeadTilt] -= 0.7 * trip;
  pose[Ch.HeadNod] -= 0.25 * trip;
  pose[Ch.KneeOut] += 0.4 * trip;
  pose[Ch.Jaw] = Math.max(pose[Ch.Jaw], 0.6 * trip);
};

export const gather = (pose: Pose, wind: number, hold: number, clock: number): void => {
  const low = hold * smoothstep(0, 0.55, wind);
  const coil = smoothstep(0.72, 1, wind);
  const beat = Math.sin(clock * 21) * 0.03 * coil;

  pose[Ch.PelvisU] -= 0.17 * low + 0.1 * coil;
  pose[Ch.HipPitch] = lerp(pose[Ch.HipPitch], 46 * DEGREE, low * (0.4 + 0.6 * coil));
  pose[Ch.ChestPitch] = lerp(pose[Ch.ChestPitch], (88 + 10 * coil) * DEGREE, low * 0.8);
  pose[Ch.ChestYaw] *= 1 - 0.5 * low;
  pose[Ch.HeadU] -= 0.24 * low + 0.06 * coil;
  pose[Ch.HeadF] += 0.06 * low;
  pose[Ch.KneeOut] += 0.45 * low;
  pose[Ch.Jaw] = Math.max(pose[Ch.Jaw], 0.35 * low);
  pose[Ch.Snarl] = Math.max(pose[Ch.Snarl], low);
  pose[Ch.Tense] = Math.max(pose[Ch.Tense], low);
  pose[Ch.ShortOpen] = 0.45 * low;

  act.set(pose);
  set3(act, Ch.HandR, 0.34, -0.28 + beat, lerp(-0.45, -0.72, coil));
  set3(act, Ch.ElbowR, 0.7, 0.75, -0.1);
  set3(act, Ch.PalmR, -0.2, -0.75, -0.5);
  act[Ch.Wrist] = 0.2;
  act[Ch.HandFree] = 1;
  mix(pose, act, hold);
};

export const grope = (pose: Pose, wind: number, hold: number, clock: number): void => {
  const out = hold * smoothstep(0.05, 0.75, wind);
  const greed = Math.sin(clock * 27) * 0.02 * smoothstep(0.5, 1, wind);

  pose[Ch.PelvisU] -= 0.08 * out;
  pose[Ch.PelvisF] += 0.06 * out;
  pose[Ch.ChestPitch] = lerp(pose[Ch.ChestPitch], 78 * DEGREE, out * 0.7);
  pose[Ch.ChestYaw] = lerp(pose[Ch.ChestYaw], 0.5, out * 0.8);
  pose[Ch.ChestTwist] = lerp(pose[Ch.ChestTwist], 0.34, out * 0.8);
  pose[Ch.HipYaw] += 0.16 * out;
  pose[Ch.Jaw] = Math.max(pose[Ch.Jaw], 0.45 * out);
  pose[Ch.Snarl] = Math.max(pose[Ch.Snarl], out);
  pose[Ch.Tense] = Math.max(pose[Ch.Tense], out);

  act.set(pose);
  set3(act, Ch.HandR, 0.1 + greed, -0.06 - greed, 0.86);
  set3(act, Ch.ElbowR, 0.8, 0.2, -0.2);
  set3(act, Ch.PalmR, -0.2, -0.9, 0.35);
  act[Ch.Wrist] = -0.3;
  act[Ch.HandFree] = 1;
  act[Ch.Grip] = 0.6;
  mix(pose, act, hold);
};

const LEAP_HIP = bend([0, 56], [0.12, 66], [0.4, 82], [0.75, 66], [1, 38]);
const LEAP_CHEST = bend([0, 80], [0.12, 50], [0.42, 60], [0.75, 74], [1, 62]);
const LEAP_LEG = [
  track([0, 0.02], [0.4, 0.1], [0.8, 0.16], [1, 0.12]),
  track([0, -1.02], [0.16, -0.92], [0.42, -0.42], [0.75, -0.46], [1, -0.62]),
  track([0, -0.42], [0.16, -0.78], [0.42, -0.82], [0.75, 0.05], [1, 0.42]),
] as const;
const LEAP_ARM = [
  track([0, 0.34], [0.22, 0.6], [0.55, 0.7], [0.85, 0.42], [1, 0.16]),
  track([0, -0.3], [0.2, 0.3], [0.55, 0.42], [0.85, 0.18], [1, -0.12]),
  track([0, -0.6], [0.2, 0.42], [0.55, 0.58], [0.85, 0.9], [1, 0.98]),
] as const;

export const leap = (pose: Pose, strike: number, over: number, lift: number, bearing: number, clock: number): void => {
  const u = strike;
  const open = Math.min(smoothstep(0.04, 0.28, u), 1 - smoothstep(0.82, 1, u));
  const drop = smoothstep(0.5, 1, over);
  const passing = smoothstep(0.7, 0.92, u) * (1 - drop);
  const toward = clamp(bearing, -1.9, 1.9) * passing;
  const paddle = Math.sin(clock * 17) * 0.07 * (1 - drop * 0.5);

  pose[Ch.PelvisR] = 0;
  pose[Ch.PelvisU] = lerp(0.62, 0.84, smoothstep(0, 0.2, u)) + lift - 0.3 * drop;
  pose[Ch.PelvisF] = lerp(-0.36, -0.42, u);
  pose[Ch.HipYaw] = 0.1 * open + 0.16 * toward;
  pose[Ch.HipRoll] = 0.1 * toward;
  pose[Ch.HipPitch] = lerp(LEAP_HIP.sample(u) + 0.35 * smoothstep(0, 0.4, over), 106 * DEGREE, drop);
  pose[Ch.HipTwist] = 0;
  pose[Ch.ChestYaw] = 0.42 * toward - 0.12 * open;
  pose[Ch.ChestRoll] = 0.16 * toward;
  pose[Ch.ChestPitch] = lerp(LEAP_CHEST.sample(u) - 0.2 * passing, 128 * DEGREE, drop);
  pose[Ch.ChestTwist] = 0.12 * open + 0.3 * toward + 0.45 * drop;
  set3(pose, Ch.HeadR, -0.02 - 0.11 * toward, 1.16 + lift + 0.1 * passing - 0.46 * drop, 0.36 - 0.08 * passing + 0.14 * drop);
  pose[Ch.Crane] = passing;
  pose[Ch.HeadTilt] = lerp(70, 58, smoothstep(0.5, 1, u)) * DEGREE;
  pose[Ch.HeadNod] = -0.1 * open;
  pose[Ch.Jaw] = Math.max(smoothstep(0, 0.12, u), 0.2);
  pose[Ch.Snarl] = 1;
  pose[Ch.Lid] = 1;
  pose[Ch.Strain] = 0.7;
  pose[Ch.Tense] = 1;
  pose[Ch.Grip] = 1;

  for (let k = 0; k < 3; k++) {
    pose[Ch.LeftR + k] = LEAP_LEG[k].sample(u) * (k === 0 ? -1 : 1);
    pose[Ch.RightR + k] = LEAP_LEG[k].sample(Math.max(0, u - 0.07));
    pose[Ch.HandR + k] = LEAP_ARM[k].sample(u);
    pose[Ch.ShortR + k] = LEAP_ARM[k].sample(u) * (k === 0 ? -0.58 : 0.56);
  }

  const trail = smoothstep(0.05, 0.6, over);
  pose[Ch.LeftU] += paddle + 0.12 * trail;
  pose[Ch.LeftF] -= 0.95 * trail;
  pose[Ch.RightU] -= paddle + 0.04 * trail;
  pose[Ch.RightF] -= 1.15 * trail;
  pose[Ch.LeftFree] = 1;
  pose[Ch.RightFree] = 1;
  pose[Ch.HandFree] = 1;
  pose[Ch.ShortOpen] = 1;
  pose[Ch.KneeOut] = 0.3;
  set3(pose, Ch.ElbowR, 0.8, lerp(0.3, 0.05, u), -0.4);
  set3(pose, Ch.PalmR, lerp(-0.1, -0.75, u), lerp(-0.4, -0.7, u), lerp(1, 0.3, u));
  pose[Ch.Wrist] = 0.3 * smoothstep(0.8, 1, u) - 0.35 * open;
  if (drop <= 0) return;

  act.set(pose);
  set3(act, Ch.HandR, 0.1, -0.78, 0.62);
  set3(act, Ch.ElbowR, 0.8, 0.5, -0.3);
  set3(act, Ch.PalmR, 0, -1, 0.1);
  act[Ch.Wrist] = -0.7;
  set3(act, Ch.ShortR, -0.2, -0.3, 0.42);
  mix(pose, act, drop);
};

const ROLL_SPIN = track([0, 0.2], [0.045, 0.5], [0.1, 1.05], [0.155, 2.2], [0.21, Math.PI], [0.3, Math.PI]);
const ROLL_WHEEL = track([0.16, 0], [0.22, 0.75], [0.3, 2.15], [0.37, 2.95], [0.42, Math.PI]);
const ROLL_LOG = track([0, 0.3], [0.05, 0.55], [0.12, 0.7], [0.19, 0.6], [0.27, 1.3], [0.35, 2.5], [0.42, 3.7], [0.5, 6.4], [0.58, Math.PI * 3]);
const SETTLED = 0.58;
const ROLL_CURL = track([0, 0.15], [0.05, -0.5], [0.1, -0.75], [0.155, 0.35], [0.22, 0.45], [0.32, -0.3], [0.42, 0.15], [0.5, 0.35], [0.62, -0.15], [0.8, 0.5]);
const ROLL_HOP = track([0, 0.04], [0.03, 0], [0.1, 0], [0.155, 0.16], [0.205, 0.08], [0.24, 0], [0.31, 0.09], [0.37, 0], [0.45, 0.12], [0.5, 0], [0.55, 0.04], [0.6, 0], [1, 0]);
const ROLL_LEG = track([0, 0.96], [0.12, 0.98], [0.18, 0.78], [0.25, 0.92], [0.36, 0.98], [0.46, 0.74], [0.56, 0.9], [0.7, 0.5], [0.8, 0.44]);
const ROLL_WIDE = track([0, 0.12], [0.14, 0.26], [0.22, 0.5], [0.32, 0.62], [0.42, 0.4], [0.5, 0.22], [0.58, 0.42], [0.7, 0.3], [0.8, 0.2]);
const ROLL_KICK = track([0, -0.75], [0.06, -0.62], [0.12, -0.3], [0.19, 0.4], [0.28, 0.12], [0.38, -0.16], [0.48, -0.34], [0.58, 0.05], [0.7, 0.5], [0.8, 0.6]);
const ROLL_BRACE = track([0, 0.72], [0.05, 0.56], [0.1, 0.12], [0.14, -0.1]);
const ROLL_CLAW = track([0.5, 0.95], [0.6, 0.98], [0.78, 0.28], [0.86, 0.1]);

export interface Sprawl {
  hop: number;
  clamp: number;
  claw: number;
  clawF: number;
}

export const tumble = (pose: Pose, fall: number, clock: number, out: Sprawl): void => {
  const f = fall;
  const over = f >= SETTLED;
  const log = over ? 0 : ROLL_LOG.sample(f);
  const spin = over ? 0 : ROLL_SPIN.sample(f);
  const wheel = over ? 0 : ROLL_WHEEL.sample(f);
  const curl = ROLL_CURL.sample(f);
  const up = smoothstep(0.6, 0.86, f);
  const spinning = 1 - smoothstep(0.5, 0.58, f);
  const sprawled = smoothstep(0.52, 0.66, f) * (1 - up);
  const flail = Math.sin(clock * 19) * 0.12 * spinning;
  const away = ROLL_LEG.sample(f);
  const wide = ROLL_WIDE.sample(f);
  const kick = ROLL_KICK.sample(f);
  act.set(pose);

  act[Ch.HipYaw] = wheel;
  act[Ch.HipRoll] = 0;
  act[Ch.HipPitch] = lerp(90, 62, up) * DEGREE + spin;
  act[Ch.HipTwist] = log;
  act[Ch.ChestYaw] = act[Ch.HipYaw] + 0.3 * sprawled;
  act[Ch.ChestRoll] = 0;
  act[Ch.ChestPitch] = lerp(90, 78, up) * DEGREE + spin;
  act[Ch.Curl] = curl;
  act[Ch.ChestTwist] = log + 0.32 * Math.sin(Math.min(1, f / SETTLED) * Math.PI) + 0.3 * sprawled;
  act[Ch.PelvisR] = 0;
  act[Ch.PelvisU] = lerp(0.16, 0.6, up);
  act[Ch.PelvisF] = -0.36;
  set3(act, Ch.HeadR, -0.05, lerp(0.34, 0.9, up), 0.42);
  act[Ch.HeadBound] = 1 - smoothstep(0.5, 0.62, f);
  act[Ch.HeadTilt] = lerp(25, 70, up) * DEGREE;
  act[Ch.HeadNod] = 0;
  act[Ch.Press] = smoothstep(0.01, 0.04, f) * (1 - smoothstep(0.1, 0.15, f));
  act[Ch.Jaw] = 0.45 * (1 - smoothstep(0.08, 0.2, f)) + 0.5 * smoothstep(0.56, 0.66, f);
  act[Ch.Snarl] = 1;
  act[Ch.Strain] = 1 - up;
  act[Ch.Lid] = 0.6;

  set3(act, Ch.LeftR, -wide - flail * 0.4, -away + flail, kick + flail);
  set3(act, Ch.RightR, wide * 1.2 - flail * 0.4, -away * 0.94 - flail, kick * 0.6 - 0.18 - flail);
  act[Ch.LeftFree] = 1 - smoothstep(0.72, 0.86, f);
  act[Ch.RightFree] = 1 - smoothstep(0.72, 0.84, f);
  act[Ch.Bound] = 1 - smoothstep(0.56, 0.7, f);
  act[Ch.KneeOut] = 0.6;
  set3(act, Ch.HandR, 0.82 + flail, 0.42 + flail * 2 + 0.4 * Math.sin(f * 15) * spinning, 0.1 - 0.35 * Math.cos(f * 13) * spinning);
  set3(act, Ch.ElbowR, 0.8, 0.2, -0.5);
  set3(act, Ch.PalmR, -0.4, -0.6, 0.6);
  act[Ch.Wrist] = 0.1 - flail * 3;
  act[Ch.HandFree] = 1 - smoothstep(0.84, 0.95, f);
  act[Ch.ShortOpen] = 0.7 * (1 - up);
  set3(act, Ch.ShortR, -0.34 - flail, 0.12, 0.2 + flail);
  act[Ch.Tense] = up;
  act[Ch.Grip] = 1;
  mix(pose, act, 1 - smoothstep(0.86, 0.98, f));

  out.hop = ROLL_HOP.sample(f);
  out.clamp = 1 - smoothstep(0.6, 0.74, f);
  out.claw = f < 0.3 ? 1 - smoothstep(0.07, 0.13, f) : smoothstep(0.5, 0.58, f) * (1 - smoothstep(0.84, 0.92, f));
  out.clawF = f < 0.3 ? ROLL_BRACE.sample(f) : ROLL_CLAW.sample(f);
};

export const fetch = (pose: Pose, wind: number, hold: number, side: number): void => {
  const reach = smoothstep(0.02, 0.3, wind);
  pose[Ch.ChestRoll] += 0.22 * side * reach;
  pose[Ch.PelvisR] -= 0.1 * side * reach;
  pose[Ch.ChestYaw] += (side > 0 ? 0.6 : 0.15) * reach;
  pose[Ch.ChestPitch] += 0.1 * reach;
  pose[Ch.HandFree] = Math.max(pose[Ch.HandFree], reach * hold);
};

export const drag = (pose: Pose, wind: number, jolt: number): void => {
  pose[Ch.ChestYaw] -= 0.38 + 0.5 * jolt;
  pose[Ch.ChestTwist] -= 0.12 + 0.2 * jolt;
  pose[Ch.ChestRoll] -= 0.16;
  pose[Ch.ChestPitch] -= 0.08 + 0.3 * jolt;
  pose[Ch.PelvisU] -= 0.04 + 0.08 * jolt;
  pose[Ch.HipYaw] -= 0.12;
  pose[Ch.Snarl] = 0.8;
  pose[Ch.Jaw] = Math.max(pose[Ch.Jaw], 0.3 + 0.4 * jolt + 0.3 * smoothstep(0.7, 0.9, wind));
  pose[Ch.HandFree] = 1;
  pose[Ch.Grip] = 1;
  set3(pose, Ch.ElbowR, 0.6, 0.55, -0.35);
};

export const hurl = (pose: Pose, swing: number): void => {
  const whip = smoothstep(0.25, 1, swing);
  pose[Ch.ChestYaw] = lerp(-0.85, 0.75, whip);
  pose[Ch.ChestTwist] = lerp(-0.5, 0.5, whip);
  pose[Ch.ChestPitch] = lerp(40, 74, whip) * DEGREE;
  pose[Ch.HipYaw] = lerp(-0.4, 0.3, smoothstep(0.1, 0.8, swing));
  pose[Ch.PelvisU] += lerp(-0.06, 0.1, whip);
  pose[Ch.PelvisF] += 0.12 * whip;
  pose[Ch.Jaw] = 0.9;
  pose[Ch.Snarl] = 1;
  pose[Ch.Tense] = 1;
  pose[Ch.HandFree] = 1;
  pose[Ch.Grip] = 1;
  set3(pose, Ch.ElbowR, 0.75, lerp(0.4, 0.15, whip), lerp(-0.2, 0.45, whip));
};

export const follow = (pose: Pose, late: number): void => {
  const swept = smoothstep(0, 0.35, late);
  const spent = 1 - smoothstep(0.45, 1, late);
  act.set(pose);
  act[Ch.ChestYaw] = lerp(0.75, 0.95, swept);
  act[Ch.ChestTwist] = 0.55;
  act[Ch.ChestPitch] = lerp(74, 98, swept) * DEGREE;
  act[Ch.HipYaw] = 0.35;
  act[Ch.Jaw] = 0.7;
  set3(act, Ch.HandR, lerp(0.05, -0.42, swept), lerp(0.55, -0.82, swept), lerp(0.8, 0.12, swept));
  set3(act, Ch.ElbowR, 0.8, 0.45, -0.2);
  set3(act, Ch.PalmR, -0.4, -0.8, -0.3);
  act[Ch.Wrist] = 0.7;
  act[Ch.HandFree] = 1;
  mix(pose, act, spent);
};

export const sprint = (pose: Pose, share: number, clock: number): void => {
  const pant = 0.5 + 0.5 * Math.sin(clock * 19);

  pose[Ch.PelvisU] -= 0.05 * share;
  pose[Ch.ChestPitch] += 9 * DEGREE * share;
  pose[Ch.HeadU] -= 0.09 * share;
  pose[Ch.HeadF] += 0.05 * share;
  pose[Ch.Jaw] = Math.max(pose[Ch.Jaw], (0.55 + 0.25 * pant) * share);
  pose[Ch.Snarl] = Math.max(pose[Ch.Snarl], share);
  pose[Ch.Strain] = Math.max(pose[Ch.Strain], 0.8 * share);
  pose[Ch.Tense] = Math.max(pose[Ch.Tense], share);
};

export const loom = (pose: Pose, share: number, leer: number, side: number, clock: number): void => {
  const middle = 62 * DEGREE;
  const mutter = Math.max(0, Math.sin(clock * 9.3) * Math.sin(clock * 3.7));
  const lean = leer * share;

  pose[Ch.ChestPitch] = lerp(pose[Ch.ChestPitch], middle + (pose[Ch.ChestPitch] - middle) * lerp(0.7, 0.42, leer) - 2 * DEGREE * leer, share);
  pose[Ch.ChestYaw] = pose[Ch.ChestYaw] * (1 - 0.35 * share) - 0.24 * side * lean;
  pose[Ch.ChestRoll] -= (side > 0 ? 0.36 : 0.2) * side * lean;
  pose[Ch.HipRoll] -= 0.14 * side * lean;
  pose[Ch.HeadTilt] = lerp(pose[Ch.HeadTilt], lerp(8, 34, leer) * DEGREE * side, share);
  pose[Ch.Jaw] = lerp(pose[Ch.Jaw], 0.06 + 0.26 * leer + 0.1 * mutter * leer, share);
  pose[Ch.Snarl] = lerp(pose[Ch.Snarl], 0.8 * leer, share);
  pose[Ch.Lid] = Math.max(pose[Ch.Lid], lean);
  pose[Ch.Tense] = Math.max(pose[Ch.Tense], 0.5 * share);
};

const CLIMB_UP = track([0, 0.62], [0.1, 0.62], [0.45, 0.72], [0.74, 0.86], [1, 0.92]);
const CLIMB_FORE = track([0, -0.4], [0.1, -0.24], [0.45, -0.24], [0.74, -0.24], [1, -0.24]);
const CLIMB_HIP = bend([0, 84], [0.26, 82], [0.5, 74], [0.76, 58], [1, 44]);
const CLIMB_CHEST = bend([0, 80], [0.1, 76], [0.45, 62], [0.74, 55], [1, 58]);
const CLIMB_LEFT = [
  track([0.26, -0.14], [0.5, -0.2], [0.74, -0.32], [1, -0.33]),
  track([0.26, -0.5], [0.46, -0.62], [0.64, -0.42], [0.8, -0.36], [1, -0.46]),
  track([0.26, -0.72], [0.46, -0.66], [0.64, -0.1], [0.8, 0.24], [1, 0.12]),
] as const;
const CLIMB_RIGHT = [
  track([0.26, 0.14], [0.6, 0.18], [0.86, 0.3], [1, 0.32]),
  track([0.26, -0.54], [0.6, -0.68], [0.82, -0.56], [1, -0.52]),
  track([0.26, -0.66], [0.6, -0.6], [0.82, -0.3], [1, 0.04]),
] as const;

export interface Clamber {
  climb: number;
  pull: number;
  loose: number;
  bearing: number;
  side: number;
  flung: number;
}

export const clamber = (pose: Pose, { climb, pull, loose, bearing, side, flung }: Readonly<Clamber>, clock: number): void => {
  const aloft = smoothstep(0.22, 0.34, climb);
  const tug = saturate((pull - 0.34) / 0.66);
  const shiver = Math.sin(clock * 23) * 0.018 + Math.sin(clock * 9.1) * 0.022;
  const flail = Math.sin(clock * 19) * (0.05 + 0.16 * flung);
  const other = Math.sin(clock * 19 + 2.3) * (0.05 + 0.16 * flung);
  act.set(pose);

  act[Ch.PelvisR] = shiver;
  act[Ch.PelvisU] = CLIMB_UP.sample(climb) + shiver * 0.6 + 0.05 * tug;
  act[Ch.PelvisF] = CLIMB_FORE.sample(climb) + 0.13 * tug;
  act[Ch.HipYaw] = bearing * 1.15 + 0.3 * flung * side;
  act[Ch.HipRoll] = shiver - 0.35 * flung * side;
  act[Ch.HipPitch] = CLIMB_HIP.sample(climb);
  act[Ch.HipTwist] = -0.3 * flung * side;
  act[Ch.ChestYaw] = bearing * 0.8 + shiver;
  act[Ch.ChestRoll] = -0.05 * side - 0.3 * flung * side;
  act[Ch.ChestPitch] = CLIMB_CHEST.sample(climb) - 0.16 * tug + 0.1 * loose;
  act[Ch.ChestTwist] = 0.1 * tug - 0.2 * flung * side;
  set3(act, Ch.HeadR, -0.24 * side * smoothstep(0.55, 0.95, climb), act[Ch.PelvisU] + 0.36 + 0.12 * climb, 0.4);
  act[Ch.HeadTilt] = lerp(66, 40, climb) * DEGREE;
  act[Ch.HeadNod] = 0.18 * tug;
  act[Ch.Jaw] = 0.35 + 0.45 * Math.max(tug, flung) + 0.08 * Math.sin(clock * 6);
  act[Ch.Snarl] = 1;
  act[Ch.Strain] = 0.5 + 0.5 * tug;
  act[Ch.Lid] = 1;
  act[Ch.Tense] = 1;
  act[Ch.Grip] = 1;
  act[Ch.KneeOut] = 0.4;
  mix(pose, act, 0.55 + 0.45 * aloft);

  for (let k = 0; k < 3; k++) {
    pose[Ch.LeftR + k] = CLIMB_LEFT[k].sample(climb) + (k === 0 ? -other * 0.6 : flail);
    pose[Ch.RightR + k] = CLIMB_RIGHT[k].sample(climb) + (k === 0 ? flail * 0.6 : other);
  }

  pose[Ch.LeftFree] = aloft;
  pose[Ch.RightFree] = smoothstep(0.26, 0.38, climb);
  pose[Ch.HandFree] = 1;
  pose[Ch.ShortOpen] = 1;
  set3(pose, Ch.ElbowR, 0.95, lerp(-0.25, 0.8, smoothstep(0.3, 0.7, climb)), -0.15);
};

export const toss = (pose: Pose, lift: number, since: number, side: number, clock: number): void => {
  const spin = since * 5.2;
  const flail = Math.sin(clock * 27);

  pose[Ch.PelvisR] = 0;
  pose[Ch.PelvisU] = 0.5 + lift;
  pose[Ch.PelvisF] = -0.3;
  pose[Ch.HipYaw] = -side * (0.5 + spin * 0.55);
  pose[Ch.HipRoll] = -side * 0.3;
  pose[Ch.HipPitch] = 92 * DEGREE;
  pose[Ch.HipTwist] = -side * spin * 0.7;
  pose[Ch.ChestYaw] = -side * (0.2 + spin * 0.4);
  pose[Ch.ChestRoll] = -side * 0.2;
  pose[Ch.ChestPitch] = 84 * DEGREE;
  pose[Ch.ChestTwist] = -side * spin * 0.45;
  set3(pose, Ch.HeadR, 0, 0.75 + lift, 0.42);
  pose[Ch.HeadTilt] = 60 * DEGREE;
  pose[Ch.Jaw] = 1;
  pose[Ch.Snarl] = 1;
  pose[Ch.Strain] = 1;
  pose[Ch.Lid] = 1;
  pose[Ch.Tense] = 1;
  pose[Ch.Grip] = 1;
  set3(pose, Ch.LeftR, -0.42, 0.1 + 0.2 * flail, -0.7);
  set3(pose, Ch.RightR, 0.5, 0.24 - 0.2 * flail, -0.55);
  set3(pose, Ch.HandR, 0.3, 0.3, 0.95);
  set3(pose, Ch.ElbowR, 0.8, 0.3, -0.3);
  set3(pose, Ch.PalmR, -0.2, -0.8, 0.5);
  set3(pose, Ch.ShortR, -0.4, 0.3, 0.4 + 0.1 * flail);
  pose[Ch.LeftFree] = 1;
  pose[Ch.RightFree] = 1;
  pose[Ch.HandFree] = 1;
  pose[Ch.ShortOpen] = 1;
  pose[Ch.KneeOut] = 0.6;
};

export const cling = (pose: Pose, clock: number, grip: number): void => {
  const jerk = Math.sin(clock * 23) * 0.03 + Math.sin(clock * 9.1) * 0.05;
  const slip = 1 - saturate(grip);
  pose[Ch.PelvisR] = jerk;
  pose[Ch.PelvisU] = 0.72 + jerk * 0.6;
  pose[Ch.HipYaw] = 0.2 * jerk;
  pose[Ch.HipRoll] = jerk;
  pose[Ch.HipPitch] = 78 * DEGREE;
  pose[Ch.HipTwist] = 0;
  pose[Ch.ChestYaw] = 0.06 + jerk;
  pose[Ch.ChestRoll] = -0.06;
  pose[Ch.ChestPitch] = (66 + 8 * slip) * DEGREE;
  pose[Ch.ChestTwist] = 0.05;
  pose[Ch.HeadTilt] = 62 * DEGREE;
  pose[Ch.Jaw] = 0.7 + 0.2 * Math.sin(clock * 6);
  pose[Ch.Snarl] = 1;
  pose[Ch.Strain] = 1;
  pose[Ch.Lid] = 1;
  pose[Ch.Tense] = 1;
  pose[Ch.Grip] = 1;
  set3(pose, Ch.LeftR, -0.16, -0.62 + 0.06 * Math.sin(clock * 15), -0.78 + 0.2 * Math.sin(clock * 11));
  set3(pose, Ch.RightR, 0.18, -0.64 + 0.06 * Math.sin(clock * 15 + 2.4), -0.7 + 0.24 * Math.sin(clock * 11 + 2.6));
  pose[Ch.LeftFree] = 1;
  pose[Ch.RightFree] = 1;
  pose[Ch.HandFree] = 1;
  pose[Ch.ShortOpen] = 1;
  pose[Ch.KneeOut] = 0.35;
  set3(pose, Ch.ElbowR, 0.85, 0.1, -0.4);
};
