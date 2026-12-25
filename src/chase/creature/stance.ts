import { clamp, lerp } from '../../core/math';
import { Limb } from '../hunt/types';

interface Footing {
  touch: number;
  width: number;
  travel: number;
  aside: number;
  ahead: number;
}

export const FOOTING: Record<Limb, Footing> = {
  [Limb.FootLeft]: { touch: 0, width: 0.15, travel: 1.75, aside: 0.12, ahead: -0.46 },
  [Limb.FootRight]: { touch: 0.2, width: 0.15, travel: 1.75, aside: -0.12, ahead: -0.46 },
  [Limb.Hand]: { touch: 0.5, width: 0.14, travel: 1.36, aside: -0.3, ahead: 0.42 },
};

const BRIEF = 0.8;

const SLOW = [
  [3, 0.42],
  [6, 0.26],
  [8, 0.17],
] as const;

export const widthAt = (limb: Limb, speed: number, cadence: number): number => {
  const { width, travel } = FOOTING[limb];
  const [[creep, long], [walk, middle], [run, short]] = SLOW;
  const slow = limb === Limb.Hand ? BRIEF : 1;
  if (speed <= creep) return long * slow;
  if (speed <= walk) return lerp(long * slow, middle, (speed - creep) / (walk - creep));
  if (speed <= run) return lerp(middle, short, (speed - walk) / (run - walk));

  return clamp((travel * cadence) / speed, 0.06, lerp(short, width, clamp((speed - run) / 2, 0, 1)));
};

export const landingAt = (limb: Limb, speed: number, cadence: number): number => {
  const travel = cadence > 0 ? (speed / cadence) * widthAt(limb, speed, cadence) : 0;

  return FOOTING[limb].ahead + travel / 2;
};
