import { Beat } from '../../hunt/types';

export interface Moment {
  readonly at: number;
  readonly beat: Beat;
  readonly strength: number;
}

const moment = (at: number, beat: Beat, strength = 1): Moment => ({ at, beat, strength });

export const RIDE = {
  mount: 0,
  knocked: 0.07,
  clamp: 1.2,
  twist: 2.15,
  snap: 2.8,
  rip: 3.4,
  strands: [3.7, 3.96, 4.16, 4.32],
  sever: 4.5,
  surge: 4.95,
  loom: 6.4,
  stare: 7.4,
  unhinge: [8.8, 9.2, 9.6],
  breath: 9.85,
  engulf: 10.3,
  scrape: 10.8,
  cracks: [11.65, 12.1, 12.55, 13.2],
  swallow: 12.85,
  burst: 13.75,
  crush: 14.0,
  black: 14.4,
  runaway: 14.45,
  wreck: 15.9,
  buckle: 17.0,
  over: 17.4,
} as const;

export const EASY = {
  loom: 1.7,
  stare: 2.9,
  black: 4.1,
  over: 5.1,
} as const;

const CALM = [[0, 0], [0.55, 0.55], [0.85, 4.72], [EASY.loom, RIDE.loom], [EASY.stare, RIDE.stare], [EASY.black, 8.6], [EASY.over, 8.7]] as const;

export const calm = (time: number): number => {
  for (let i = 1; i < CALM.length; i++) {
    const [from, start] = CALM[i - 1];
    const [to, end] = CALM[i];
    if (time < to) return start + ((end - start) * (time - from)) / (to - from);
  }

  return CALM[CALM.length - 1][1];
};

const inOrder = (moments: readonly Moment[]): readonly Moment[] => [...moments].sort((a, b) => a.at - b.at);

export const SCRIPT = inOrder([
  moment(RIDE.mount, Beat.Mount),
  moment(RIDE.knocked, Beat.Knocked),
  moment(RIDE.clamp, Beat.Clamp),
  moment(RIDE.twist, Beat.Twist),
  moment(RIDE.snap, Beat.Snap),
  moment(RIDE.rip, Beat.Rip),
  ...RIDE.strands.map((at, i) => moment(at, Beat.Rip, 0.45 + 0.12 * i)),
  moment(RIDE.sever, Beat.Sever),
  moment(RIDE.surge, Beat.Surge),
  moment(RIDE.loom, Beat.Loom),
  moment(RIDE.stare, Beat.Stare),
  ...RIDE.unhinge.map((at, i) => moment(at, Beat.Unhinge, 0.6 + 0.2 * i)),
  moment(RIDE.breath, Beat.Breath),
  moment(RIDE.engulf, Beat.Engulf),
  moment(RIDE.scrape, Beat.Scrape),
  ...RIDE.cracks.map((at, i) => moment(at, Beat.Crack, 0.4 + 0.2 * i)),
  moment(RIDE.swallow, Beat.Swallow),
  moment(RIDE.burst, Beat.Burst),
  moment(RIDE.crush, Beat.Crush),
  moment(RIDE.black, Beat.Black),
  moment(RIDE.runaway, Beat.Runaway),
  moment(RIDE.wreck, Beat.Wreck),
  moment(RIDE.buckle, Beat.Buckle),
]);

export const EASY_SCRIPT = inOrder([
  moment(RIDE.mount, Beat.Mount),
  moment(RIDE.knocked, Beat.Knocked),
  moment(EASY.loom, Beat.Loom),
  moment(EASY.stare, Beat.Stare),
  moment(EASY.black, Beat.Black),
]);
