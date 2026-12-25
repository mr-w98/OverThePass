import { Beat } from '../../hunt/types';
import { Track } from '../track';

export interface Moment {
  at: number;
  beat: Beat;
  strength: number;
}

const moment = (at: number, beat: Beat, strength = 1): Moment => ({ at, beat, strength });

const LINGER = 0.28;
const LINGER_AT = 4.41;

export const realAt = (acted: number): number => (acted > LINGER_AT ? acted + LINGER : acted);

export const actedAt = (real: number): number => {
  if (real <= LINGER_AT) return real;
  if (real < LINGER_AT + LINGER) return LINGER_AT + 0.0001;

  return real - LINGER;
};

export const ACT = {
  opening: 0.3,
  waking: 0.38,
  awake: 0.46,
  shove: 0.7,
  steps: [1.08, 1.52, 1.96, 2.4, 2.84],
  lit: 1.35,
  halt: 2.9,
  rise: 3.05,
  cricks: [3.16, 3.33, 3.48, 3.62, 3.74, 3.86],
  crane: 4.02,
  ankle: 4.75,
  drag: 5.1,
  claws: [5.62, 5.86, 6.1, 6.34, 6.56],
  hoist: 6.9,
  seam: 8.15,
  ribs: [8.62, 8.8, 8.96, 9.11, 9.25, 9.38, 9.5, 9.62],
  inside: 9.8,
  grope: 10.45,
  folds: [11.2, 11.62],
  stuffs: [12, 12.38, 12.74],
  skewers: [13.05, 13.22, 13.42],
  close: 13.75,
  seals: [14.1, 14.45, 14.8],
  leave: 15.05,
  trudges: [15.6, 16.15, 16.7, 17.25],
  vanish: 17,
  later: 20.2,
  glimmer: 21.3,
  gather: 23,
  strike: 24.1,
  black: 24.45,
  over: 25.4,
} as const;

type Times<T> = { readonly [K in keyof T]: T[K] extends readonly number[] ? readonly number[] : number };

export const FALL = Object.fromEntries(Object.entries(ACT).map(([name, at]) => [name, typeof at === 'number' ? realAt(at) : at.map(realAt)])) as unknown as Times<typeof ACT>;

const all = (times: readonly number[], beat: Beat, from: number, to: number): Moment[] => {
  return times.map((at, i) => moment(at, beat, from + ((to - from) * i) / Math.max(1, times.length - 1)));
};

const FOUND: readonly Moment[] = [
  moment(FALL.shove, Beat.Shove),
  ...all(FALL.steps, Beat.Walk, 1, 1.5),
  moment(FALL.halt, Beat.Halt),
  moment(FALL.rise, Beat.Rise),
  ...all(FALL.cricks, Beat.Crick, 0.45, 0.85),
  moment(FALL.crane, Beat.Crick),
  moment(FALL.ankle, Beat.Ankle),
  moment(FALL.drag, Beat.Drag),
];

export const SCRIPT: readonly Moment[] = [
  ...FOUND,
  ...all(FALL.claws, Beat.Claw, 0.7, 1),
  moment(FALL.hoist, Beat.Hoist),
  moment(FALL.seam, Beat.Seam),
  ...all(FALL.ribs, Beat.Rib, 0.5, 1),
  moment(FALL.inside, Beat.Inside),
  moment(FALL.grope, Beat.Grope),
  moment(FALL.folds[0], Beat.Fold, 0.8),
  moment(FALL.folds[1], Beat.Fold),
  ...all(FALL.stuffs, Beat.Stuff, 0.7, 1),
  ...all(FALL.skewers, Beat.Skewer, 0.7, 1),
  moment(FALL.close, Beat.Close),
  ...all(FALL.seals, Beat.Seal, 0.6, 1),
  ...all(FALL.trudges, Beat.Stride, 1, 0.55),
  moment(FALL.vanish, Beat.Vanish),
  moment(FALL.later, Beat.Later),
  moment(FALL.glimmer, Beat.Glimpse),
  moment(FALL.gather, Beat.Gather),
  moment(FALL.strike, Beat.Strike),
  moment(FALL.black, Beat.Black),
].sort((a, b) => a.at - b.at);

export const GENTLE = { black: 4.55, over: 6, leaving: [4.95, 5.27, 5.66] } as const;

const EASED = new Track([[0, 0], [0.25, 0.27], [2.75, ACT.halt], [2.88, ACT.rise], [3.55, ACT.crane], [3.72, 4.4], [3.92, ACT.ankle], [4.14, ACT.drag], [GENTLE.over, 7]]);

export const easedAt = (time: number): number => EASED.at(time);

const realOf = (acted: number): number => {
  let low = 0;
  let high: number = GENTLE.over;

  for (let i = 0; i < 24; i++) {
    const middle = (low + high) / 2;
    if (easedAt(middle) < acted) low = middle;
    else high = middle;
  }

  return high;
};

export const GENTLE_SCRIPT: readonly Moment[] = [
  ...FOUND.map(({ at, beat, strength }) => moment(realOf(actedAt(at)), beat, strength)),
  moment(GENTLE.black, Beat.Black),
  ...GENTLE.leaving.map((at, i) => moment(at, Beat.Walk, 0.5 - 0.12 * i)),
];
