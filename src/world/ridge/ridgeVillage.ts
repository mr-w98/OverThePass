import { ObstacleKind } from '../../core/types';
import { hash2 } from '../../core/math';
import type { JobOutput, JobSpan } from '../../stream/jobs';
import type { Placement } from '../props/layout';
import type { ModelName } from '../props/models';
import { type PropChunkData, assembleProps } from '../props/propJobs';
import { RidgeCourse } from './RidgeCourse';
import { GATE, POLES, YARD } from './ridgePlan';
import { nearHeight } from './ridgeSample';

export interface RidgePropParams extends JobSpan {
  height: Float32Array;
}

interface House {
  model: ModelName;
  east: number;
  north: number;
  turn?: number;
  radius: number;
}

const HOUSES: readonly House[] = [
  { model: 'houseb', east: -520, north: 3148, radius: 8.5 },
  { model: 'barn', east: -551, north: 3102, radius: 13 },
  { model: 'shed', east: -499, north: 3145, radius: 4.5 },
  { model: 'housea', east: -568, north: 3153, radius: 9 },
  { model: 'housec', east: -616, north: 3132, radius: 10 },
  { model: 'houseb', east: -631, north: 3190, radius: 8.5, turn: 2.35 },
  { model: 'housea', east: -685, north: 3153, radius: 9, turn: 0.05 },
  { model: 'church', east: -692, north: 3234, radius: 10, turn: 0.85 },
  { model: 'housec', east: -744, north: 3202, radius: 10, turn: 1.75 },
  { model: 'shed', east: -581, north: 3183, radius: 4.5, turn: 2.25 },
  { model: 'barn', east: -685, north: 3106, radius: 13, turn: -0.15 },
];

const THINGS: readonly [ModelName, number, number, number][] = [
  ['haystack', -507, 3084, 0],
  ['haystack', -502, 3077, 0],
  ['haystack', -530, 3076, 0],
  ['cart', -512, 3132, 0.35],
  ['woodstack', -519, 3131, 1.95],
  ['trough', -487, 3120, 0.75],
  ['haybale', -360, 3064, 0.05],
  ['haybale', -330, 3072, 1.25],
  ['haybale', -376, 3097, 0.55],
  ['haybale', -316, 3033, 1.85],
];

export const YARDS: readonly { east: number; north: number; radius: number }[] = [
  { east: YARD.east, north: YARD.north, radius: 15 },
  ...HOUSES.map(({ east, north, radius }) => ({ east, north, radius })),
  ...THINGS.map(([, east, north]) => ({ east, north, radius: 1.8 })),
];

const put = (model: ModelName, east: number, north: number, turn: number, change: Partial<Placement> = {}): Placement => ({
  model,
  s: north,
  d: -east,
  turn,
  span: 0,
  endD: -east,
  reverse: false,
  aim: NaN,
  lift: 0,
  tiltForward: 0,
  tiltSide: 0,
  shade: 1,
  paint: null,
  code: 0,
  level: false,
  kind: ObstacleKind.Solid,
  strength: 0,
  linkS: NaN,
  linkD: NaN,
  ...change,
});

const facing = (east: number, north: number, toEast: number, toNorth: number): number => Math.atan2(toEast - east, north - toNorth);

const fence = (east: number, north: number, toEast: number, toNorth: number, skip = 0): Placement[] => {
  const length = Math.hypot(toEast - east, toNorth - north);
  const steps = Math.max(1, Math.round(length / 3));
  const list: Placement[] = [];

  for (let i = 0; i < steps; i++) {
    const broken = hash2(Math.round(east), i, 71);
    if (broken < skip) continue;

    const a = [east + ((toEast - east) * i) / steps, north + ((toNorth - north) * i) / steps];
    const b = [east + ((toEast - east) * (i + 1)) / steps, north + ((toNorth - north) * (i + 1)) / steps];
    const [from, to] = a[1] <= b[1] ? [a, b] : [b, a];
    const model = (['fenceplank0', 'fenceplank1', 'fenceplank2'] as const)[Math.floor(hash2(i, Math.round(north), 73) * 3)];
    list.push(put(model, from[0], from[1], 0, { span: Math.max(0.004, to[1] - from[1]), endD: -to[0], reverse: broken > 0.5, shade: 1.4 + hash2(i, Math.round(east), 79) * 0.4, kind: ObstacleKind.Breakable, strength: 230 }));
  }

  return list;
};

const settle = (): Placement[] => {
  const list: Placement[] = [];

  for (const { model, east, north, turn } of HOUSES) {
    list.push(put(model, east, north, turn ?? facing(east, north, YARD.east, YARD.north), { level: true }));
  }

  for (const [model, east, north, turn] of THINGS) {
    list.push(put(model, east, north, turn, { level: true }));
  }

  POLES.forEach(([east, north], i) => {
    const [a, b] = [POLES[Math.max(0, i - 1)], POLES[Math.min(POLES.length - 1, i + 1)]];
    const lean = (salt: number): number => (hash2(i, salt, 77) - 0.5) * 0.05;
    list.push(put('polewood', east, north, facing(a[0], a[1], b[0], b[1]) + Math.PI, { tiltForward: lean(1), tiltSide: lean(2) }));
  });

  const acrossEast = Math.cos(GATE.bearing);
  const acrossNorth = -Math.sin(GATE.bearing);
  const post = (reach: number): [number, number] => [GATE.east + acrossEast * reach, GATE.north + acrossNorth * reach];
  list.push(...fence(...post(3.1), ...post(66), 0.05), ...fence(...post(-3.1), ...post(-58), 0.07));
  const [endEast, endNorth] = post(66);
  list.push(...fence(endEast, endNorth, endEast - 103, endNorth + 61, 0.12));
  const [lowEast, lowNorth] = post(-58);
  list.push(...fence(lowEast, lowNorth, lowEast - 64, lowNorth + 30, 0.16));
  const [hingeEast, hingeNorth] = post(3.1);
  const swing = GATE.bearing + 0.16;
  const open = [hingeEast + Math.sin(swing) * 5, hingeNorth + Math.cos(swing) * 5];
  const [from, to] = hingeNorth <= open[1] ? [[hingeEast, hingeNorth], open] : [open, [hingeEast, hingeNorth]];
  list.push(put('gate', from[0], from[1], 0, { span: Math.max(0.004, to[1] - from[1]), endD: -to[0], kind: ObstacleKind.Solid }));

  return list.sort((a, b) => a.s - b.s);
};

export const PROP_BAND = 560;
export const PROP_BANDS = 7;

export const buildRidgeProps = ({ from, to, height }: RidgePropParams): JobOutput<PropChunkData> => {
  const course = new RidgeCourse();
  course.attach({
    height: (east, north) => nearHeight(height, east, north),
    sample: (_east, _north, out) => out,
  });
  const placements = settle();

  return assembleProps(course, [{ placements, cables: [], nets: [] }], from, to, 0);
};
