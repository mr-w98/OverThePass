import { clamp, damp, saturate, smoothstep } from '../core/math';
import { Attack, type HuntState, Phase, Reel } from './hunt/types';

export interface Dread {
  level: number;
  near: number;
  chase: number;
  hush: number;
  unseen: number;
  relief: number;
}

export interface Lungs {
  serial: number;
  strength: number;
}

export const dread: Dread = {
  level: 0,
  near: 0,
  chase: 0,
  hush: 0,
  unseen: 0,
  relief: 0,
};

export const lungs: Lungs = {
  serial: 0,
  strength: 0,
};

const FAR = 34;
const CLOSE = 2.5;
const RISE = 2.6;
const FALL = 0.3;
const EASED = 0.9;
const TELL_REACH = 22;

export const exhale = (strength: number): void => {
  lungs.serial++;
  lungs.strength = saturate(strength);
};

export const calm = (): void => {
  dread.level = 0;
  dread.near = 0;
  dread.chase = 0;
  dread.hush = 0;
  dread.unseen = 0;
  dread.relief = 0;
};

export const sense = (hunt: Readonly<HuntState>, seen: number, dt: number): void => {
  const { phase, attack, range, closing, reel, rush, climb, leer, pull } = hunt;
  const awake = phase !== Phase.Dormant;
  const poised = (phase === Phase.Winding || phase === Phase.Striking) && (attack !== Attack.Throw || range < TELL_REACH);
  const seized = phase === Phase.Gripping || phase === Phase.Captured;
  const near = awake ? smoothstep(FAR, CLOSE, range) : 0;
  const chase = awake ? saturate(rush * 0.75 + clamp(closing, 0, 12) / 16) : 0;
  const eased = reel === Reel.Tumble ? 1 : reel === Reel.Stumble ? 0.45 : 0;
  const goal = saturate(near * near * 0.58 + chase * 0.32 + (poised ? 0.3 : 0) + (seized ? 0.55 + 0.4 * climb + 0.15 * pull : 0) + leer * 0.4) * (1 - 0.78 * eased);
  dread.level = damp(dread.level, goal, goal > dread.level ? RISE : eased > 0.5 ? EASED : FALL, dt);
  dread.near = damp(dread.near, near, 5, dt);
  dread.chase = damp(dread.chase, chase, 3, dt);
  dread.hush = damp(dread.hush, poised ? 1 : 0, poised ? 7 : 4, dt);
  dread.unseen = damp(dread.unseen, awake && range < 20 ? 1 - saturate(seen * 6) : 0, 2.5, dt);
  dread.relief = damp(dread.relief, eased, eased > dread.relief ? 3 : 0.4, dt);
};
