import { clamp, fbm2, lerp, noise2, saturate, smoothstep } from '../../core/math';
import type { JobOutput, JobSpan } from '../../stream/jobs';
import { CRESTS, FAR, NEAR, OUTLOOK, START, SUN } from './ridgePlan';
import { CEILING, CEILING_STEP, CRUST, WEAR, hermiteAt, shadeAt } from './ridgeSample';
import { cubicAt, weather } from './ridgeErosion';
import { type Macro, STROKES, TRAIL_REACH, type TrailPoint, detailAt, farHeight, lakeAt, ledgeAt, macroAt, offGuide, strokeAt, swellAt } from './ridgeShape';
import type { PropChunkData } from '../props/propJobs';
import { type RidgePropParams, buildRidgeProps } from './ridgeVillage';
import { type RidgeScenery, clearYards, plantRidge } from './ridgeScenery';

export interface RidgeCrust {
  height: Float32Array;
  raised: Float32Array;
  away: Float32Array;
}

export interface RidgeWear {
  cut: Float32Array;
  flow: Float32Array;
}

export interface RidgeBand {
  heights: Float32Array;
  raised: Uint8Array;
  flow: Uint8Array;
}

export interface RidgeFarData {
  height: Float32Array;
  relief: Uint8Array;
}

export interface RidgeSkinParams extends JobSpan {
  heights: Float32Array;
  raised: Uint8Array;
  flow: Uint8Array;
}

export interface RidgeSkin {
  height: Float32Array;
  cover: Uint8Array;
  relief: Uint8Array;
  trail: Uint8Array;
  ceiling: Float32Array;
  scenery: RidgeScenery;
}

const SEAM = 130;
const MASSIF = 2600;

const ridgeCrust = (_seed: number, { from, to }: JobSpan): JobOutput<RidgeCrust> => {
  const { cell, columns } = CRUST;
  const count = (to - from) * columns;
  const [height, raised, away] = [0, 1, 2].map(() => new Float32Array(count));
  const out: Macro = { height: 0, crest: 0, raised: 0 };

  for (let k = 0; k < count; k++) {
    const east = NEAR.west + (k % columns) * cell;
    const north = NEAR.south + (from + Math.floor(k / columns)) * cell;
    macroAt(east, north, farHeight(east, north), out);
    height[k] = out.height + swellAt(east, north, out.crest, out.raised);
    raised[k] = out.raised;
    away[k] = offGuide(east, north);
  }

  return { result: { height, raised, away }, transfer: [height.buffer, raised.buffer, away.buffer] };
};

export interface RidgeWearParams extends JobSpan {
  crust: RidgeCrust;
}

const ridgeWear = (_seed: number, { crust }: RidgeWearParams): JobOutput<RidgeWear> => {
  const loosen = (raised: number, away: number): number => raised * lerp(0.1, 1, smoothstep(9, 44, away));
  const rough = crust.height.slice();
  weather({ height: rough, soft: crust.raised.map((raised, k) => loosen(raised, crust.away[k])), columns: CRUST.columns, rows: CRUST.rows, cell: CRUST.cell }, { passes: 12, cut: 0.06, creep: 0.26 });

  const { cell, columns, rows } = WEAR;
  const count = columns * rows;
  const before = new Float32Array(count);
  const height = new Float32Array(count);
  const soft = new Float32Array(count);

  for (let k = 0; k < count; k++) {
    const u = (k % columns) / 2;
    const v = Math.floor(k / columns) / 2;
    before[k] = cubicAt(crust.height, CRUST.columns, CRUST.rows, u, v);
    soft[k] = loosen(cubicAt(crust.raised, CRUST.columns, CRUST.rows, u, v), cubicAt(crust.away, CRUST.columns, CRUST.rows, u, v));
    height[k] = cubicAt(rough, CRUST.columns, CRUST.rows, u, v) + ((noise2(u * 0.9, v * 0.9, 968) - 0.5) * 1.6 + (noise2(u * 0.37, v * 0.37, 967) - 0.5) * 2.4) * soft[k];
  }

  const flow = weather({ height, soft, columns, rows, cell }, { passes: 4, cut: 0.055, creep: 0.55 });
  const cut = height;

  for (let k = 0; k < count; k++) {
    cut[k] -= before[k];
    flow[k] = smoothstep(6.2, 10.6, Math.log(flow[k])) * smoothstep(0.05, 0.4, soft[k]);
  }

  return { result: { cut, flow }, transfer: [cut.buffer, flow.buffer] };
};

export interface RidgeBandParams extends JobSpan {
  far: Float32Array;
  crust: RidgeCrust;
  wear: RidgeWear;
}

const ridgeBand = (_seed: number, { from, to, far, crust, wear }: RidgeBandParams): JobOutput<RidgeBand> => {
  const { cell, west, south, columns } = NEAR;
  const heights = new Float32Array((to - from) * columns);
  const raised = new Uint8Array((to - from) * columns);
  const flow = new Uint8Array((to - from) * columns);
  const base = (u: number, v: number): number => cubicAt(crust.height, CRUST.columns, CRUST.rows, u, v);

  for (let row = from; row < to; row++) {
    for (let column = 0; column < columns; column++) {
      const k = (row - from) * columns + column;
      const [u, v] = [column / 4, row / 4];
      const east = west + column * cell;
      const north = south + row * cell;
      const lift = saturate(cubicAt(crust.raised, CRUST.columns, CRUST.rows, u, v));
      const away = cubicAt(crust.away, CRUST.columns, CRUST.rows, u, v);
      const drift = 7 * lift * smoothstep(20, 80, away);
      const wu = column / 2 + ((noise2(east * 0.023, north * 0.023, 969) - 0.5) * drift) / WEAR.cell;
      const wv = row / 2 + ((noise2(east * 0.023, north * 0.023, 970) - 0.5) * drift) / WEAR.cell;
      const worn = base(u, v) + cubicAt(wear.cut, WEAR.columns, WEAR.rows, wu, wv);
      const slope = Math.hypot(base(u + 0.5, v) - base(u - 0.5, v), base(u, v + 0.5) - base(u, v - 0.5)) / CRUST.cell;
      const height = worn + ledgeAt(east, north, worn, slope, away) + detailAt(east, north, lift, away);
      const edge = Math.min(column, columns - 1 - column, row, NEAR.rows - 1 - row) * cell;
      const distant = edge < SEAM ? hermiteAt(far, FAR.size, FAR.size, (east - FAR.west) / FAR.cell, (north - FAR.south) / FAR.cell) : 0;
      heights[k] = lerp(distant, height, smoothstep(0, SEAM, edge));
      raised[k] = lift * 255;
      flow[k] = saturate(cubicAt(wear.flow, WEAR.columns, WEAR.rows, wu, wv)) * 255;
    }
  }

  return { result: { heights, raised, flow }, transfer: [heights.buffer, raised.buffer, flow.buffer] };
};

const ridgeFar = (): JobOutput<RidgeFarData> => {
  const { cell, west, south, size } = FAR;
  const raw = new Float32Array(size * size);
  const height = new Float32Array(size * size * 4);
  const relief = new Uint8Array(size * size * 4);
  const out: Macro = { height: 0, crest: 0, raised: 0 };

  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const east = west + i * cell;
      const north = south + j * cell;
      const ground = farHeight(east, north);
      const close = Math.abs(east) < MASSIF && north > -MASSIF && north < MASSIF + 1500;
      raw[j * size + i] = close ? macroAt(east, north, ground, out).height : ground;
    }
  }

  slopesInto(raw, size, size, height);

  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const k = (j * size + i) * 4;
      const east = west + i * cell;
      const north = south + j * cell;
      const [dx, dy] = [height[k + 1] / cell, height[k + 2] / cell];
      const length = Math.hypot(dx, dy, 1);
      relief[k] = (0.5 - (0.5 * dx) / length) * 255;
      relief[k + 1] = (0.5 - (0.5 * dy) / length) * 255;
      relief[k + 2] = lakeAt(east, north) * 255;
      relief[k + 3] = saturate(fbm2(east * 0.0011, north * 0.0011, 4, 961) * 1.6 - 0.3) * 255;
    }
  }

  return { result: { height, relief }, transfer: [height.buffer, relief.buffer] };
};

const slopesInto = (raw: Float32Array, columns: number, rows: number, out: Float32Array): void => {
  const at = (i: number, j: number): number => raw[clamp(j, 0, rows - 1) * columns + clamp(i, 0, columns - 1)];

  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < columns; i++) {
      const k = (j * columns + i) * 4;
      out[k] = raw[j * columns + i];
      out[k + 1] = (at(i + 1, j) - at(i - 1, j)) / 2;
      out[k + 2] = (at(i, j + 1) - at(i, j - 1)) / 2;
      out[k + 3] = (at(i + 1, j + 1) - at(i - 1, j + 1) - at(i + 1, j - 1) + at(i - 1, j - 1)) / 4;
    }
  }
};

const castShade = (raw: Float32Array): Float32Array => {
  const { columns, rows, cell } = CEILING;
  const ceiling = new Float32Array(columns * rows);
  const fall = Math.tan(SUN.height);
  const toEast = Math.sin(SUN.bearing);
  const toNorth = Math.cos(SUN.bearing);
  const shift = toEast / toNorth;
  const drop = (cell / toNorth) * fall;
  const ground = (i: number, j: number): number => raw[j * CEILING_STEP * NEAR.columns + i * CEILING_STEP];

  for (let j = rows - 1; j >= 0; j--) {
    for (let i = 0; i < columns; i++) {
      if (j === rows - 1) {
        ceiling[j * columns + i] = ground(i, j) - 20;
        continue;
      }

      const from = clamp(i + shift, 0, columns - 1.001);
      const k = Math.floor(from);
      const t = from - k;
      const above = (j + 1) * columns + k;
      const shade = lerp(ceiling[above], ceiling[above + 1], t);
      const land = lerp(ground(k, j + 1), ground(k + 1, j + 1), t);
      ceiling[j * columns + i] = Math.max(shade, land) - drop;
    }
  }

  return ceiling;
};

const markTrails = (trail: Uint8Array): Float32Array => {
  const { cell, west, south, columns, rows } = NEAR;
  const nearest = new Float32Array(columns * rows).fill(Infinity);
  const stony = new Float32Array(columns * rows);
  const point: TrailPoint = { offset: 0, strength: 0, stony: 0, favour: 0, girth: 0 };
  const reach = TRAIL_REACH + cell * 2;

  for (let k = 0; k < columns * rows; k++) {
    trail[k * 4] = 255;
    trail[k * 4 + 1] = 128;
    trail[k * 4 + 2] = 128;
    trail[k * 4 + 3] = 128;
  }

  for (const stroke of STROKES) {
    for (let i = 0; i < stroke.points.length - 1; i++) {
      const [ax, ay] = stroke.points[i];
      const [bx, by] = stroke.points[i + 1];
      const c0 = Math.max(0, Math.floor((Math.min(ax, bx) - reach - west) / cell));
      const c1 = Math.min(columns - 1, Math.ceil((Math.max(ax, bx) + reach - west) / cell));
      const r0 = Math.max(0, Math.floor((Math.min(ay, by) - reach - south) / cell));
      const r1 = Math.min(rows - 1, Math.ceil((Math.max(ay, by) + reach - south) / cell));

      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const k = r * columns + c;
          const range = strokeAt(stroke, i, west + c * cell, south + r * cell, point);
          if (range > reach || range >= nearest[k]) continue;

          nearest[k] = range;
          stony[k] = point.stony * smoothstep(TRAIL_REACH, 1.2, range) * Math.abs(point.strength);
          trail[k * 4] = saturate(point.offset / (TRAIL_REACH * 2) + 0.5) * 255;
          trail[k * 4 + 1] = Math.round(128 + point.strength * 127);
          trail[k * 4 + 2] = Math.round(128 + point.favour * 127);
          trail[k * 4 + 3] = saturate(point.girth) * 255;
        }
      }
    }
  }

  return stony;
};

const crestEast = (north: number): number => {
  const [crest] = CRESTS;
  let i = 0;

  while (i < crest.length - 2 && north > crest[i + 1][1]) {
    i++;
  }

  const [from, to] = [crest[i], crest[i + 1]];

  return lerp(from[0], to[0], saturate((north - from[1]) / (to[1] - from[1])));
};

const scrubAt = (east: number, north: number, upland: number, crest: number): number => {
  const left = smoothstep(crest - 42, crest - 95, east) * smoothstep(620, 860, north) * smoothstep(2300, 1950, north);
  if (left <= 0) return 0;

  const strips = noise2(east * 0.013, north * 0.021, 977) * 0.6 + noise2(east * 0.037, north * 0.052, 978) * 0.4;

  return left * smoothstep(0.1, 0.5, upland) * smoothstep(0.46, 0.6, strips);
};

const ridgeSkin = (_seed: number, { heights, raised, flow }: RidgeSkinParams): JobOutput<RidgeSkin> => {
  const { cell, west, south, columns, rows } = NEAR;
  const count = columns * rows;
  const height = new Float32Array(count * 4);
  const cover = new Uint8Array(count * 4);
  const relief = new Uint8Array(count * 4);
  const trail = new Uint8Array(count * 4);
  slopesInto(heights, columns, rows, height);
  const ceiling = castShade(heights);
  const stony = markTrails(trail);
  const at = (i: number, j: number): number => heights[clamp(j, 0, rows - 1) * columns + clamp(i, 0, columns - 1)];

  for (let j = 0; j < rows; j++) {
    const north = south + j * cell;
    const crest = crestEast(north);

    for (let i = 0; i < columns; i++) {
      const k = j * columns + i;
      const east = west + i * cell;
      const dx = height[k * 4 + 1] / cell;
      const dy = height[k * 4 + 2] / cell;
      const slope = Math.hypot(dx, dy);
      const length = Math.hypot(dx, dy, 1);
      const upland = raised[k] / 255;
      const bowl = (at(i + 8, j) + at(i - 8, j) + at(i, j + 8) + at(i, j - 8)) / 4 - heights[k];
      const dip = (at(i + 2, j) + at(i - 2, j) + at(i, j + 2) + at(i, j - 2)) / 4 - heights[k];
      const wash = flow[k] / 255;
      const moist = saturate(bowl * 0.12 + dip * 0.4 + wash * 0.75) * lerp(0.6, 1, upland);
      const exposed = saturate(-bowl * 0.34 - dip * 0.5) * upland * (1 - wash);
      const patch = noise2(east * 0.034, north * 0.034, 971) * 0.6 + noise2(east * 0.093, north * 0.093, 972) * 0.4;
      const bare = noise2(east * 0.061, north * 0.061, 984) * 0.55 + noise2(east * 0.16, north * 0.16, 974) * 0.45 + exposed * 0.07;
      const scree = smoothstep(0.42, 0.78, slope);
      const stones = smoothstep(0.62, 0.8, patch + exposed * 0.06) * lerp(0.08, 0.56, upland) + scree * 0.5 + smoothstep(0.35, 0.8, wash) * smoothstep(0.5, 0.7, patch) * 0.4;
      const rest = Math.min(Math.hypot(east - START.east, north - START.north), Math.hypot(east - OUTLOOK.east, north - OUTLOOK.north - 25));
      const soil = smoothstep(0.62, 0.82, bare) * lerp(0.3, 0.62, upland) * lerp(0.4, 1, smoothstep(15, 75, rest)) + scree * 0.5;
      const stone = saturate(Math.max(stones - moist * 0.35, stony[k]));
      const swell = noise2(east * 0.017, north * 0.017, 975);
      const thick = smoothstep(0.42, 0.66, noise2(east * 0.026, north * 0.026, 979) * 0.62 + noise2(east * 0.071, north * 0.071, 980) * 0.38);
      const growth = lerp(lerp(0.62, 0.95, swell), lerp(0.4, 0.86, thick) * lerp(1, 0.74, exposed), upland) * (1 - stone * 0.42) * (1 - saturate(soil) * 0.62) + moist * 0.3;
      const green = saturate(lerp(0.62, 0.08, upland) + moist * 0.85 + (noise2(east * 0.0071, north * 0.0071, 976) - 0.5) * 0.5 + scrubAt(east, north, upland, crest) * 0.8);
      cover[k * 4] = saturate(growth) * 255;
      cover[k * 4 + 1] = stone * 255;
      cover[k * 4 + 2] = saturate(soil) * 255;
      cover[k * 4 + 3] = green * 255;
      relief[k * 4] = (0.5 - (0.5 * dx) / length) * 255;
      relief[k * 4 + 1] = (0.5 - (0.5 * dy) / length) * 255;
      relief[k * 4 + 2] = saturate(1 - Math.max(0, bowl) * 0.055 - Math.max(0, dip) * 0.22) * 255;
      relief[k * 4 + 3] = shadeAt(ceiling, east, north, heights[k]) * 255;
    }
  }

  clearYards(cover);
  const scenery = plantRidge(height, cover, trail, flow);

  const buffers = [height, cover, relief, trail, ceiling].map((array) => array.buffer as ArrayBuffer);
  const placed = [...scenery.stands.flatMap(({ plants, rocks }) => [plants, rocks]), ...scenery.woods.map(({ trees }) => trees)];

  return {
    result: { height, cover, relief, trail, ceiling, scenery },
    transfer: [...buffers, ...placed.flatMap(({ kinds, data }) => [kinds.buffer as ArrayBuffer, data.buffer as ArrayBuffer])],
  };
};

const ridgeProps = (_seed: number, params: RidgePropParams): JobOutput<PropChunkData> => buildRidgeProps(params);

export const ridgeJobs = { ridgeCrust, ridgeWear, ridgeBand, ridgeFar, ridgeSkin, ridgeProps };
