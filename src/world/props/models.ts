import type { Vector3Tuple } from 'three';

export enum ShadeKind {
  None = 0,
  Post = 1,
  Block = 2,
  Strip = 3,
}

export enum Fit {
  Level = 0,
  Slope = 1,
}

export interface Solid {
  x: number;
  z: number;
  halfX: number;
  halfZ: number;
  height: number;
  radius: number;
}

export interface ModelTraits {
  half?: [along: number, across: number];
  center?: [along: number, across: number];
  shade?: ShadeKind;
  spread?: number;
  clear?: number;
  length?: number;
  fit?: Fit;
  solids?: Solid[];
  feet?: [along: number, across: number][];
  height?: number;
  profile?: number[];
  settle?: number;
  drop?: number;
}

const box = (fromX: number, toX: number, fromZ: number, toZ: number, height: number): Solid => ({
  x: (fromX + toX) / 2,
  z: (fromZ + toZ) / 2,
  halfX: (toX - fromX) / 2,
  halfZ: (toZ - fromZ) / 2,
  height,
  radius: 0,
});

const drum = (x: number, z: number, radius: number, height: number): Solid => ({ x, z, halfX: 0, halfZ: 0, height, radius });

const standing = (spread: number, height: number, clear = 0): ModelTraits => ({ shade: ShadeKind.Post, spread, height, clear });
const strip = (spread: number, length: number, height: number, clear = 0.8): ModelTraits => ({ shade: ShadeKind.Strip, spread, clear, length, height });

const block = (fit: Fit, solids: Solid[], clear = 1.2, feet?: [number, number][]): ModelTraits => {
  const low = [Infinity, Infinity];
  const high = [-Infinity, -Infinity];

  for (const { x, z, halfX, halfZ, radius } of solids) {
    low[0] = Math.min(low[0], x - halfX - radius);
    low[1] = Math.min(low[1], z - halfZ - radius);
    high[0] = Math.max(high[0], x + halfX + radius);
    high[1] = Math.max(high[1], z + halfZ + radius);
  }

  return {
    half: [(high[0] - low[0]) / 2, (high[1] - low[1]) / 2],
    center: [(high[0] + low[0]) / 2, (high[1] + low[1]) / 2],
    shade: ShadeKind.Block,
    clear,
    fit,
    solids,
    feet,
  };
};

const shelterSolids: Solid[] = [
  box(-6.8, 6.8, -6.45, -1.62, 4.2),
  box(6.8, 12.1, -3.62, -2.8, 1.3),
  box(-10.75, -8.45, -3.15, -0.95, 0.8),
  box(-5.3, -1.3, -1.62, -0.92, 0.9),
  box(3.8, 6.3, -1.62, -0.68, 0.9),
  ...[-12, -8, -4, 0, 4, 8, 12].map((x) => box(x - 0.18, x + 0.18, -0.43, -0.07, 3.2)),
  ...[-12, -8, 8, 12].map((x) => box(x - 0.17, x + 0.17, -3.92, -3.58, 3.2)),
];

const fourWheels = (front: number, rear: number, side: number): [number, number][] => [[rear, -side], [rear, side], [front, -side], [front, side]];

export const MODELS = {
  barn: { ...block(Fit.Level, [box(-11.2, 11.2, -4.4, 3.5, 4.4), box(-11.2, 5, 3.5, 4.6, 3.4), box(8.9, 11.2, 3.5, 4.6, 3.4)]), drop: 1.7 },
  housea: block(Fit.Level, [box(-5.2, 5.25, -4, 3.95, 7), box(-6.4, -5.2, 2.85, 5.1, 1.7)]),
  houseb: block(Fit.Level, [box(-4.75, 4.75, -3.62, 3.62, 4.4), box(-0.45, 1.25, 3.62, 4.4, 0.36), box(-0.61, -0.49, 4.49, 4.61, 2.4), box(1.29, 1.41, 4.49, 4.61, 2.4)]),
  housec: block(Fit.Level, [box(-6.2, 6.2, -3.95, 3.95, 4.4), box(-6, -0.95, 3.95, 5.1, 3.2), box(-0.75, 1.1, 3.95, 4.75, 0.55)]),
  shed: { ...block(Fit.Level, [box(-2.3, 2.3, -1.72, 1.72, 2.6)]), drop: 0.8 },
  church: { ...block(Fit.Level, [box(-3.95, 3.95, -6.25, 6.25, 6.5), box(-4.35, 4.35, -2.35, 2.35, 7)], 3), drop: 1.7 },
  tower: block(Fit.Level, [box(-2.48, 2.48, -2.48, 2.48, 13), box(-0.5, 0.5, 2.48, 3.6, 1.8)], 2),
  station: block(
    Fit.Level,
    [box(2.35, 7.45, -3.65, 0.15, 3.4), box(2.4, 6.4, 0.15, 1.25, 0.95), box(-2.75, -2.05, 0.9, 1.5, 2), box(-0.35, 0.35, 0.9, 1.5, 2), box(-3.72, -3.28, 0.98, 1.42, 4), box(0.88, 1.32, 0.98, 1.42, 4), box(-7.5, -7.3, 1.9, 2.1, 4.6)],
    2,
  ),
  shelter: { clear: 0, solids: shelterSolids } as ModelTraits,
  shelterb: { clear: 0, solids: shelterSolids } as ModelTraits,
  busstop: block(Fit.Level, [box(-2.55, 2.55, -1.4, -0.52, 2.8), box(-2.55, -2.28, -1.4, 0.72, 2.8), box(2.28, 2.55, -1.4, 0.72, 2.8)]),
  sedan: block(Fit.Slope, [box(-2.16, 2.12, -0.84, 0.84, 1.4)], 0.9, fourWheels(1.22, -1.2, 0.7)),
  van: block(Fit.Slope, [box(-2.33, 2.33, -0.98, 0.98, 2.2)], 0.9, fourWheels(1.14, -1.16, 0.77)),
  coveredcar: block(Fit.Slope, [box(-2.18, 2.2, -0.88, 0.8, 1.38)], 0.9, fourWheels(1.4, -1.3, 0.72)),
  cart: block(Fit.Slope, [box(-1.5, 1.5, -0.86, 0.86, 1.7)], 0.8, fourWheels(0.85, -0.85, 0.74)),
  woodstack: block(Fit.Slope, [box(-1.7, 1.7, -0.36, 0.36, 1.62)], 0.8),
  logpile: block(Fit.Slope, [box(-2.6, 2.6, -1.5, 1.5, 1.2)], 1),
  yard: block(Fit.Slope, [box(-0.31, 1, -0.4, 0.32, 0.9), box(1.28, 2.52, -0.5, 0.5, 0.96)], 0.8),
  well: block(Fit.Level, [box(-0.85, 0.85, -0.78, 0.78, 2.4)], 1),
  haystack: { ...block(Fit.Level, [drum(0, 0, 1.5, 2.8)], 1.2), settle: 0.3 },
  haybale: block(Fit.Slope, [box(-0.6, 0.6, -0.62, 0.62, 1.28)], 0.9, [[-0.5, -0.2], [0.5, -0.2], [0.5, 0.2], [-0.5, 0.2]]),
  trough: block(Fit.Level, [box(-1.25, 1.25, -0.6, -0.12, 1.6), box(-1.22, 1.22, -0.12, 0.62, 0.58)], 0.8),
  shrine: block(Fit.Level, [box(-0.66, 0.66, -0.54, 0.54, 2.4)], 1.4),
  bench: block(Fit.Slope, [box(-0.95, 0.95, -0.21, 0.21, 0.49)], 0.6),
  culvert: { ...block(Fit.Level, [box(-1.3, 1.3, -0.2, 0.2, 0.8), box(-1.5, -1.25, 0, 0.65, 0.45), box(1.25, 1.5, 0, 0.65, 0.45)], 0.8), shade: ShadeKind.None },
  parapet: strip(0.23, 2.8, 0.77),
  gabion: strip(0.52, 2, 1.05, 1),
  netpost: standing(0.45, 3.8),
  fenceplank0: strip(0.06, 3, 1.35),
  fenceplank1: strip(0.06, 3, 1.35),
  fenceplank2: strip(0.06, 3, 1.35),
  fencesheet: strip(0.05, 2.5, 1.72),
  gate: strip(0.12, 5, 2.1),
  gaspipe: { clear: 0.6, length: 4, spread: 0.06, height: 1.17 } as ModelTraits,
  gaspipegate: { clear: 0.6, length: 6, spread: 0.06, height: 3.6, solids: [box(0.34, 0.5, -0.16, 0.06, 3.5), box(5.5, 5.66, -0.16, 0.06, 3.5)] } as ModelTraits,
  gaspipeend: { clear: 0.6, length: 0.6, spread: 0.06, height: 1.17, solids: [box(0.22, 0.38, -0.08, 0.08, 1.17)] } as ModelTraits,
  cattlepost: standing(0.28, 1.28),
  poleconcrete: standing(0.6, 8.6, 0.8),
  polelamp: standing(0.6, 8.6, 0.8),
  polewood: { ...standing(0.65, 8, 0.8), solids: [drum(0, 0, 0.14, 8), box(0.1, 0.3, -0.1, 0.1, 1.7)] },
  delineator: standing(0.26, 1.02, 0.6),
  barrier: strip(0.2, 1.9, 0.62),
  railpost: standing(0.34, 0.83, 0.7),
  kmstone: standing(0.42, 0.72, 1.3),
  drywall0: strip(0.28, 3, 1.15),
  drywall1: strip(0.28, 3, 1.13),
  drywall2: strip(0.28, 3, 1.15),
  drywall3: { ...strip(0.28, 3, 1.1), profile: [1.1, 0.5, 0.95] },
  drywall4: { ...strip(0.28, 3, 0.8), profile: [0.7, 0.42, 0.8] },
  chevronleft: standing(0.3, 1.86, 1.8),
  chevronleftdouble: standing(0.32, 2.6, 1.8),
  chevronright: standing(0.3, 1.86, 1.8),
  chevronrightdouble: standing(0.32, 2.6, 1.8),
  warnleft: standing(0.3, 2.7, 1.6),
  warnright: standing(0.3, 2.7, 1.6),
  warnbendleft: standing(0.3, 2.7, 1.6),
  warnbendright: standing(0.3, 2.7, 1.6),
  warnrocks: standing(0.3, 2.7, 1.6),
  warncattle: standing(0.3, 2.7, 1.6),
  warnslip: standing(0.3, 2.7, 1.6),
  limit50: standing(0.3, 2.6, 1.6),
  restsign: standing(0.32, 2.7, 1.6),
  restsignarrow: standing(0.32, 2.6, 1.6),
  townsign: { ...standing(0.4, 2.12, 1.8), solids: [drum(-0.55, 0, 0.05, 2.1), drum(0.55, 0, 0.05, 2.1)] },
  townend: { ...standing(0.4, 2.12, 1.8), solids: [drum(-0.55, 0, 0.05, 2.1), drum(0.55, 0, 0.05, 2.1)] },
  splinter: { clear: 0 } as ModelTraits,
  shard: { clear: 0 } as ModelTraits,
} satisfies Record<string, ModelTraits>;

export type ModelName = keyof typeof MODELS;

export const MODEL_NAMES = Object.keys(MODELS) as ModelName[];

export const MODEL_INDEX = Object.fromEntries(MODEL_NAMES.map((name, i) => [name, i])) as Record<ModelName, number>;

export const traitsOf = (name: ModelName): ModelTraits => MODELS[name];

export const WIRE_ANCHORS: Partial<Record<ModelName, Vector3Tuple[]>> = {
  poleconcrete: [[-0.68, 8.65, 0.12], [-0.3, 8.65, 0.12], [0.3, 8.65, 0.12], [0.68, 8.65, 0.12]],
  polelamp: [[-0.68, 8.65, 0.12], [-0.3, 8.65, 0.12], [0.3, 8.65, 0.12], [0.68, 8.65, 0.12]],
  polewood: [[-0.66, 7.97, 0.13], [-0.3, 7.97, 0.13], [0.3, 7.97, 0.13], [0.66, 7.97, 0.13]],
};

export const CABLE_ANCHORS: Partial<Record<ModelName, Vector3Tuple[]>> = {
  railpost: [[0, 0.4, 0.105], [0, 0.68, 0.105]],
  cattlepost: [[0, 0.32, 0.06], [0, 0.6, 0.06], [0, 0.88, 0.06], [0, 1.16, 0.06]],
};

export const DROP_ANCHORS: Partial<Record<ModelName, Vector3Tuple>> = {
  housea: [2.5, 5.3, 5.8],
  houseb: [2.5, 2.8, 3.98],
  housec: [2.6, 2.85, 5.34],
};

export const TOWNS = 6;

export const SHELTER_LAMPS: Vector3Tuple[] = [
  [10.2, 3.12, 4.36],
  [5.1, 3.12, 4.36],
  [0, 3.12, 4.36],
  [-5.1, 3.12, 4.36],
  [-10.2, 3.12, 4.36],
];

export const SHELTER_INNER_LAMPS: Vector3Tuple[] = [
  [0.6, 2.69, -1.42],
  [-9.6, 2.72, -1.85],
];

export const SHELTER_WINDOWS: Vector3Tuple[] = [
  [-3, 1.75, -1.7],
  [3.9, 1.75, -1.7],
];

export const SHELTER_EAVE: [Vector3Tuple, Vector3Tuple] = [
  [12.4, 3.49, 4.8],
  [-12.4, 3.49, 4.8],
];

export const STATION_LAMPS: Vector3Tuple[] = [
  [-4, 3.82, 1.1],
  [-1.2, 3.82, 1.1],
  [1.6, 3.82, 1.1],
];
