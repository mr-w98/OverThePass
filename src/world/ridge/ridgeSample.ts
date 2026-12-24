import { clamp, lerp, smoothstep } from '../../core/math';
import { NEAR } from './ridgePlan';

export const CEILING_STEP = 2;

export const CEILING = {
  columns: Math.floor((NEAR.columns - 1) / CEILING_STEP) + 1,
  rows: Math.floor((NEAR.rows - 1) / CEILING_STEP) + 1,
  cell: NEAR.cell * CEILING_STEP,
};

export const CRUST = {
  cell: NEAR.cell * 4,
  columns: (NEAR.columns - 1) / 4 + 1,
  rows: (NEAR.rows - 1) / 4 + 1,
};

export const WEAR = {
  cell: NEAR.cell * 2,
  columns: (NEAR.columns - 1) / 2 + 1,
  rows: (NEAR.rows - 1) / 2 + 1,
};

export const insideNear = (east: number, north: number): boolean => {
  return east >= NEAR.west && north >= NEAR.south && east <= NEAR.west + (NEAR.columns - 1) * NEAR.cell && north <= NEAR.south + (NEAR.rows - 1) * NEAR.cell;
};

export const hermiteAt = (data: Float32Array, columns: number, rows: number, u: number, v: number): number => {
  const i = clamp(Math.floor(u), 0, columns - 2);
  const j = clamp(Math.floor(v), 0, rows - 2);
  const x = clamp(u - i, 0, 1);
  const y = clamp(v - j, 0, 1);
  const k = (j * columns + i) * 4;
  const n = k + columns * 4;
  const x0 = (1 + 2 * x) * (1 - x) * (1 - x);
  const x1 = x * x * (3 - 2 * x);
  const xa = x * (1 - x) * (1 - x);
  const xb = x * x * (x - 1);
  const lower = x0 * data[k] + x1 * data[k + 4] + xa * data[k + 1] + xb * data[k + 5];
  const upper = x0 * data[n] + x1 * data[n + 4] + xa * data[n + 1] + xb * data[n + 5];
  const lowerRise = x0 * data[k + 2] + x1 * data[k + 6] + xa * data[k + 3] + xb * data[k + 7];
  const upperRise = x0 * data[n + 2] + x1 * data[n + 6] + xa * data[n + 3] + xb * data[n + 7];

  return (1 + 2 * y) * (1 - y) * (1 - y) * lower + y * y * (3 - 2 * y) * upper + y * (1 - y) * (1 - y) * lowerRise + y * y * (y - 1) * upperRise;
};

export const nearHeight = (data: Float32Array, east: number, north: number): number => {
  return hermiteAt(data, NEAR.columns, NEAR.rows, (east - NEAR.west) / NEAR.cell, (north - NEAR.south) / NEAR.cell);
};

export const softAt = (data: Uint8Array, east: number, north: number, channel: number): number => {
  const { columns, rows, cell, west, south } = NEAR;
  const u = clamp((east - west) / cell, 0, columns - 1.001);
  const v = clamp((north - south) / cell, 0, rows - 1.001);
  const i = Math.floor(u);
  const j = Math.floor(v);
  const k = (j * columns + i) * 4 + channel;
  const n = k + columns * 4;

  return lerp(lerp(data[k], data[k + 4], u - i), lerp(data[n], data[n + 4], u - i), v - j) / 255;
};

export const ceilingAt = (ceiling: Float32Array, east: number, north: number): number => {
  const { columns, rows, cell } = CEILING;
  const u = clamp((east - NEAR.west) / cell, 0, columns - 1.001);
  const v = clamp((north - NEAR.south) / cell, 0, rows - 1.001);
  const i = Math.floor(u);
  const j = Math.floor(v);
  const k = j * columns + i;

  return lerp(lerp(ceiling[k], ceiling[k + 1], u - i), lerp(ceiling[k + columns], ceiling[k + columns + 1], u - i), v - j);
};

export const shadeAt = (ceiling: Float32Array, east: number, north: number, height: number): number => {
  return smoothstep(-0.9, 1.5, height - ceilingAt(ceiling, east, north));
};
