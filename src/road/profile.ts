import { clamp, fbm2, noise2, saturate, smoothstep } from '../core/math';
import { ROAD } from './course';
import type { CoursePlan } from './coursePlan';

const BANKING = 3.4;
const STEEPEST = 0.066;

export const bankOf = (kappa: number): number => clamp(kappa * BANKING, -STEEPEST, STEEPEST);

export const pavementHeight = (bank: number, d: number): number => {
  const curved = saturate(Math.abs(bank) / 0.03);
  const crown = -0.018 * (Math.sqrt(d * d + 0.09) - 0.3);

  return crown * (1 - curved) - bank * d;
};

export const sideHeight = (slope: number, rise: number, reach: number): number => {
  const magnitude = Math.max(0.5, Math.abs(rise));
  const eased = (reach * reach) / (reach + 2.5);
  const height = Math.sign(rise) * magnitude * (1 - Math.exp((-Math.abs(slope) * eased) / magnitude));
  const drop = saturate(-rise / 24);
  const berm = drop * 0.75 * smoothstep(0, 2.6, reach) * (1 - smoothstep(3.4, 9, reach));

  return height + berm;
};

export const landHeight = (y: number, bank: number, s: number, d: number, paved: number, plan: CoursePlan, side: number): number => {
  const a = Math.abs(d);
  const inner = pavementHeight(bank, Math.min(a, paved) * side);
  const bay = paved - ROAD.halfPaved;
  const shoulderEnd = ROAD.shoulderEnd + bay;
  const ditchEnd = ROAD.ditchEnd + bay;
  const shoulder = -0.018 - 0.05 * (Math.min(a, shoulderEnd) - paved);

  if (a <= shoulderEnd) return y + inner + shoulder * smoothstep(0, 0.12, a - paved);

  const across = saturate((a - shoulderEnd) / (ditchEnd - shoulderEnd));
  const depth = 0.3 * saturate(1 - bay) * (0.65 + 0.35 * noise2(s * 0.05, side * 9, 71));
  const ditch = -depth * Math.sin(Math.PI * across) ** 2;
  const reach = Math.max(0, a - ditchEnd);
  const verge = across * 0.12 + ditch;
  const rough = (fbm2(s * 0.13, d * 0.17, 3, 41) - 0.5) * 0.7 * smoothstep(0.4, 7, reach);
  const slope = (side > 0 ? plan.slopeLeft : plan.slopeRight).sample(s);
  const rise = (side > 0 ? plan.riseLeft : plan.riseRight).sample(s);

  return y + inner + shoulder + verge + rough + sideHeight(slope, rise, reach);
};
