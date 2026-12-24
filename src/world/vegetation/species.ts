import { type PlantSpec, Spray } from './treeBuilder';

export enum Plant {
  HornbeamEdge = 0,
  HornbeamTall = 1,
  OakAutumn = 2,
  Aspen = 3,
  FirTall = 4,
  FirYoung = 5,
  PineRidge = 6,
  Snag = 7,
  Hazel = 8,
  Thorn = 9,
  DryBush = 10,
  Juniper = 11,
  Sapling = 12,
  Log = 13,
  Stump = 14,
}

export const TREE_COUNT = 8;
export const IMPOSTOR_COUNT = 13;
export const IMPOSTOR_VIEWS = 8;
export const IMPOSTOR_COLUMNS = 16;
export const IMPOSTOR_ROWS = 7;
export const IMPOSTOR_LEVEL = 2;

const GREEN = [Spray.HornbeamA, Spray.HornbeamC, Spray.HornbeamA, Spray.HornbeamB];
const TURNING = [Spray.HornbeamB, Spray.HornbeamD, Spray.HornbeamA, Spray.HornbeamB];

export const SPECIES: PlantSpec[] = [
  { kind: 'broadleaf', seed: 1201, height: 11.5, clear: 2, spread: 3.8, trunk: 0.19, limbs: 28, reach: 1.9, sprays: TURNING, size: 1.4, density: 1.05, wander: 0.8, rise: 0.9, droop: 0.42, roots: 6 },
  { kind: 'broadleaf', seed: 1202, height: 14, clear: 4, spread: 3.5, trunk: 0.2, limbs: 29, reach: 0.4, sprays: GREEN, size: 1.45, density: 1, wander: 0.7, rise: 1.1, droop: 0.3, roots: 6 },
  { kind: 'broadleaf', seed: 1203, height: 9.8, clear: 2, spread: 4.4, trunk: 0.24, limbs: 28, reach: 0.6, sprays: [Spray.AutumnA, Spray.AutumnA, Spray.HornbeamD, Spray.AutumnA], size: 1.36, density: 0.95, wander: 1.1, rise: 0.75, droop: 0.32, roots: 7 },
  { kind: 'broadleaf', seed: 1204, height: 15, clear: 4.4, spread: 2.4, trunk: 0.15, limbs: 38, reach: 0, sprays: [Spray.AutumnB, Spray.AutumnB, Spray.HornbeamB], size: 1.02, density: 1.35, wander: 0.55, rise: 1.5, droop: 0.24, roots: 4 },
  { kind: 'conifer', seed: 1205, height: 18.5, clear: 1.5, spread: 3.6, trunk: 0.24, whorl: 0.42, perWhorl: 7, droop: 0.75, sparse: 0.05 },
  { kind: 'conifer', seed: 1206, height: 11, clear: 0.5, spread: 2.6, trunk: 0.14, whorl: 0.32, perWhorl: 7, droop: 0.5, sparse: 0.03 },
  { kind: 'broadleaf', seed: 1207, height: 6.4, clear: 2, spread: 2.6, trunk: 0.16, limbs: 19, reach: 1.7, sprays: [Spray.Pine], size: 0.9, density: 1.5, wander: 1.3, rise: 0.5, droop: 0.05, roots: 5 },
  { kind: 'broadleaf', seed: 1208, height: 8.8, clear: 2.4, spread: 2.6, trunk: 0.15, limbs: 13, reach: 0.4, sprays: [Spray.Bare], size: 1.35, density: 0.8, wander: 1.1, rise: 1.1, droop: 0.12, roots: 5 },
  { kind: 'shrub', seed: 1209, height: 2.9, spread: 1.75, stems: 9, cards: 130, size: 1.02, sprays: [Spray.HornbeamA, Spray.HornbeamB, Spray.HornbeamC], low: 0.05 },
  { kind: 'shrub', seed: 1210, height: 1.9, spread: 1.4, stems: 7, cards: 112, size: 0.76, sprays: [Spray.ThornA, Spray.ThornB], low: 0.04 },
  { kind: 'shrub', seed: 1211, height: 1.45, spread: 1.05, stems: 8, cards: 64, size: 0.8, sprays: [Spray.Bare, Spray.AutumnA, Spray.ThornB], low: 0.06 },
  { kind: 'shrub', seed: 1212, height: 0.95, spread: 1.6, stems: 5, cards: 110, size: 0.7, sprays: [Spray.FirA, Spray.FirC], low: 0.04 },
  { kind: 'broadleaf', seed: 1213, height: 3.7, clear: 0.7, spread: 0.95, trunk: 0.028, limbs: 24, reach: 0.1, sprays: [Spray.HornbeamB, Spray.HornbeamA, Spray.HornbeamB], size: 0.6, density: 1.3, wander: 0.5, rise: 1.2, droop: 0.2, roots: 0 },
  { kind: 'timber', seed: 1214, length: 6.6, girth: 0.21, stump: false },
  { kind: 'timber', seed: 1215, length: 0.62, girth: 0.25, stump: true },
];

export interface Look {
  low: [number, number, number];
  high: [number, number, number];
  supple: number;
}

export const LOOKS: Look[] = [
  { low: [0.82, 0.92, 0.72], high: [1.3, 1.02, 0.66], supple: 1 },
  { low: [0.74, 0.88, 0.72], high: [1.16, 1.02, 0.7], supple: 1 },
  { low: [0.92, 0.78, 0.66], high: [1.34, 0.92, 0.66], supple: 1 },
  { low: [1, 0.96, 0.66], high: [1.36, 1.12, 0.62], supple: 1 },
  { low: [0.76, 0.86, 0.8], high: [1.02, 1.04, 0.86], supple: 0.6 },
  { low: [0.86, 0.94, 0.82], high: [1.16, 1.12, 0.84], supple: 0.75 },
  { low: [0.84, 0.92, 0.8], high: [1.08, 1.04, 0.82], supple: 0.7 },
  { low: [0.86, 0.88, 0.88], high: [1.12, 1.06, 1], supple: 0.45 },
  { low: [0.78, 0.86, 0.62], high: [1.24, 0.98, 0.6], supple: 0.7 },
  { low: [0.74, 0.8, 0.66], high: [1.16, 0.9, 0.66], supple: 0.5 },
  { low: [0.86, 0.78, 0.7], high: [1.2, 0.9, 0.72], supple: 0.55 },
  { low: [0.8, 0.92, 0.84], high: [1.08, 1.06, 0.84], supple: 0.35 },
  { low: [0.86, 0.92, 0.66], high: [1.32, 1.02, 0.6], supple: 1 },
  { low: [0.8, 0.86, 0.8], high: [1.1, 1.04, 0.94], supple: 0 },
  { low: [0.8, 0.86, 0.8], high: [1.1, 1.04, 0.94], supple: 0 },
];

export const SPREADS: readonly (readonly number[])[] = [
  [1, 1.01, 1.14],
  [1, 1.01, 1.13],
  [1, 1.01, 1.16],
  [1, 1.01, 1.19],
  [1, 1.03, 1.08],
  [1, 1.02, 1.06],
  [1, 1.01, 1.15],
  [1, 1.04, 1.27],
  [1, 1.05, 1.24],
  [1, 1.09, 1.29],
  [1, 1.12, 1.29],
  [1, 1.05, 1.16],
  [1, 1.01, 1.18],
  [1, 1, 1],
  [1, 1, 1],
];

export const isConifer = (kind: number): boolean => kind === Plant.FirTall || kind === Plant.FirYoung || kind === Plant.PineRidge;
