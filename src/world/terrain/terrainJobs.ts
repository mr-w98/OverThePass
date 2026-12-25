import { clamp, lerp, noise2, saturate, smoothstep } from '../../core/math';
import { BIOMES, Biome } from '../../road/coursePlan';
import type { DetourPath } from '../../road/events/DetourPath';
import { type Course, createFrame } from '../../road/course';
import type { Job, JobSpan } from '../../stream/jobs';
import { propFootprints } from '../props/footprints';
import { FAR_CHUNK, FAR_REACH, type FieldInfo, Land, SIDE_CELL, SIDE_CHUNK, SIDE_REACH, STRIP_CHUNK, STRIP_COLUMNS, type Survey, fieldAt, fieldGrowth, openness, rillAt, stripColumns, sunkBelow, vergeGrowth } from './landShape';

export interface ChunkParams extends JobSpan {
  index: number;
}

export interface LandMesh {
  originX: number;
  originZ: number;
  positions: Float32Array;
  normals: Int8Array;
  edges: Float32Array;
  mix: Uint8Array;
  zone: Uint8Array;
  grow: Uint8Array;
  index: Uint16Array | Uint32Array | null;
  centerX: number;
  centerY: number;
  centerZ: number;
  radius: number;
}

export interface WaterMesh {
  positions: Float32Array;
  flow: Float32Array;
  index: Uint16Array;
}

export interface StripData extends LandMesh {
  water: WaterMesh | null;
  discs: Float32Array;
}

const measure = (mesh: LandMesh): void => {
  const { positions } = mesh;
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];

  for (let i = 0; i < positions.length; i++) {
    const k = i % 3;
    if (positions[i] < low[k]) low[k] = positions[i];
    if (positions[i] > high[k]) high[k] = positions[i];
  }

  mesh.centerX = (low[0] + high[0]) / 2;
  mesh.centerY = (low[1] + high[1]) / 2;
  mesh.centerZ = (low[2] + high[2]) / 2;
  mesh.radius = Math.hypot(high[0] - low[0], high[1] - low[1], high[2] - low[2]) / 2;
};

const transferOf = (mesh: LandMesh): Transferable[] => {
  const list = [mesh.positions.buffer, mesh.normals.buffer, mesh.edges.buffer, mesh.mix.buffer, mesh.zone.buffer, mesh.grow.buffer];
  if (mesh.index) list.push(mesh.index.buffer);

  return list as Transferable[];
};

const FLOW_STEP = 0.28;
const FLOW_ACROSS = 6;

const pourWater = (course: Course, index: number, heights: Float32Array, middleX: number, middleZ: number): WaterMesh | null => {
  const rill = rillAt(course, index);
  if (!rill) return null;

  const across = STRIP_COLUMNS.length;
  const start = index * STRIP_CHUNK;
  const half = rill.side > 0 ? 0 : 1;
  const frame = createFrame();

  const surface = (s: number, d: number): number => {
    const paved = half === 0 ? course.pavedLeft() : course.pavedRight(s);
    const beyond = clamp(d - paved, 0, 25.5);
    let c = 0;

    while (c < across - 2 && STRIP_COLUMNS[c + 1] < beyond) {
      c++;
    }

    const t = (beyond - STRIP_COLUMNS[c]) / (STRIP_COLUMNS[c + 1] - STRIP_COLUMNS[c]);
    const row = clamp(s - start, 0, STRIP_CHUNK - 0.001);
    const r = Math.floor(row);
    const at = (line: number): number => {
      const base = ((line + 1) * 2 + half) * across + c;

      return lerp(heights[base], heights[base + 1], t);
    };

    return lerp(at(r), at(r + 1), row - r);
  };

  const from = 24.6;
  const to = 5.5;
  const steps = Math.floor((from - to) / FLOW_STEP);
  const side = FLOW_ACROSS + 1;
  const positions = new Float32Array((steps + 1) * side * 3);
  const flow = new Float32Array((steps + 1) * side * 4);
  const order = new Uint16Array(steps * FLOW_ACROSS * 6);
  let travelled = 0;
  let previous = surface(rill.path(from), from);

  for (let i = 0; i <= steps; i++) {
    const d = from - i * FLOW_STEP;
    const center = rill.path(d);
    const height = surface(center, d);
    const drop = previous - height;
    travelled += Math.hypot(FLOW_STEP, drop);
    previous = height;
    const steep = smoothstep(0.12, 0.62, drop / FLOW_STEP);
    const width = rill.width * lerp(1, 1.5, noise2(d * 0.8, index * 3.7, 713)) * lerp(1.1, 0.85, steep) * smoothstep(0, 5, from - d + 0.6);

    for (let k = 0; k < side; k++) {
      const u = (k / FLOW_ACROSS) * 2 - 1;
      const s = clamp(center + (u * width) / 2, start, start + STRIP_CHUNK - 0.01);
      course.frameAt(s, frame);
      const lateral = d * rill.side;
      const v = i * side + k;
      positions[v * 3] = frame.x - Math.cos(frame.yaw) * lateral - middleX;
      positions[v * 3 + 1] = surface(s, d) + 0.035 + 0.05 * (1 - u * u);
      positions[v * 3 + 2] = frame.z + Math.sin(frame.yaw) * lateral - middleZ;
      flow[v * 4] = u;
      flow[v * 4 + 1] = travelled;
      flow[v * 4 + 2] = steep;
      flow[v * 4 + 3] = smoothstep(0, 2.5, from - d) * smoothstep(to - 0.1, to + 0.7, d);
    }
  }

  let at = 0;

  for (let i = 0; i < steps; i++) {
    for (let k = 0; k < FLOW_ACROSS; k++) {
      const a = i * side + k;
      order.set([a, a + 1, a + side, a + side, a + 1, a + side + 1], at);
      at += 6;
    }
  }

  return { positions, flow, index: order };
};

const clearings = (course: Course, index: number, middleX: number, middleZ: number): Float32Array => {
  const start = index * STRIP_CHUNK;
  const list: number[] = [];

  for (const disc of propFootprints(course, start, start + STRIP_CHUNK)) {
    list.push(disc.x - course.origin.x - middleX, disc.z - course.origin.z - middleZ, Math.max(0.05, disc.radius - 0.12));
  }

  const rill = rillAt(course, index);

  if (rill) {
    const frame = createFrame();

    for (let d = 5; d < 26; d += 0.45) {
      course.frameAt(rill.path(d), frame);
      const lateral = d * rill.side;
      list.push(frame.x - Math.cos(frame.yaw) * lateral - middleX, frame.z + Math.sin(frame.yaw) * lateral - middleZ, rill.width * 0.72 + 0.2);
    }
  }

  return new Float32Array(list);
};

const TRODDEN = 0.62;

const wearGround = (course: Course, detour: DetourPath | null, mesh: LandMesh, v: number, s: number, d: number): void => {
  const bare = course.reserved(s, d, 0.4) ? 0 : course.reserved(s, d, 1.1) ? 0.4 : 1;
  mesh.grow[v * 4] *= bare;
  if (!detour) return;

  const shaped = detour.shapedAt(s, d);
  if (shaped <= 0) return;

  const a = d * detour.side;
  const away = Math.max(0, a - detour.outerAt(s), detour.innerAt(s) - a);
  const inside = detour.sunkAt(s, d);
  mesh.edges[v] = lerp(mesh.edges[v], Math.min(mesh.edges[v], TRODDEN + away * 0.9), Math.max(inside, shaped));
  mesh.zone[v * 4] *= 1 - shaped;
  mesh.grow[v * 4 + 1] *= 1 - shaped;
  mesh.mix[v * 4 + 1] *= 1 - inside;
  mesh.mix[v * 4 + 2] *= 1 - inside;
  mesh.mix[v * 4 + 3] = lerp(mesh.mix[v * 4 + 3], 255, inside * 0.7);
};

export const terrainStrip: Job<ChunkParams, StripData> = ({ course }, { index }) => {
  const start = index * STRIP_CHUNK;
  const rows = STRIP_CHUNK + 1;
  const across = STRIP_COLUMNS.length;
  const count = rows * across * 2;
  const middle = course.frameAt(start + STRIP_CHUNK / 2);
  const mesh: StripData = {
    originX: middle.x + course.origin.x,
    originZ: middle.z + course.origin.z,
    positions: new Float32Array(count * 3),
    normals: new Int8Array(count * 4),
    edges: new Float32Array(count),
    mix: new Uint8Array(count * 4),
    zone: new Uint8Array(count * 4),
    grow: new Uint8Array(count * 4),
    index: null,
    centerX: 0,
    centerY: 0,
    centerZ: 0,
    radius: 0,
    water: null,
    discs: clearings(course, index, middle.x, middle.z),
  };
  const heights = new Float32Array((rows + 2) * across * 2);
  const frame = createFrame();
  const weights = new Float32Array(BIOMES);
  const columns = new Float64Array(across);
  const spread = new Float64Array(heights.length);

  for (let row = -1; row <= rows; row++) {
    const s = Math.max(0, start + row);
    course.frameAt(s, frame);

    for (let half = 0; half < 2; half++) {
      const side = half === 0 ? 1 : -1;
      const paved = side > 0 ? course.pavedLeft() : course.pavedRight(s);
      const detour = course.detourAt(s);
      stripColumns(course, s, side, columns);
      spread.set(columns, ((row + 1) * 2 + half) * across);

      for (let c = 0; c < across; c++) {
        const d = (paved + columns[c]) * side;
        let y = Math.abs(d) <= 13 ? course.crossHeight(s, d, frame) : course.groundHeight(frame.x - Math.cos(frame.yaw) * d, frame.z + Math.sin(frame.yaw) * d, s);

        if (c === 0) y -= 0.05;
        if (c === 1) y -= 0.014;
        if (c === across - 1) y -= 0.6;
        if (detour) y -= sunkBelow(course, s, d);
        heights[((row + 1) * 2 + half) * across + c] = y;
      }
    }
  }

  const watched = course.events.some(({ views }) => views.some((view) => view.to > start && view.from < start + STRIP_CHUNK));

  for (let row = 0; row < rows; row++) {
    const s = start + row;
    course.frameAt(s, frame);
    const forest = course.canopyAt(s);
    const open = openness(course, s, weights);
    const ridge = saturate(weights[Biome.Ridge] + weights[Biome.Gorge]);
    const gorge = weights[Biome.Gorge];

    for (let half = 0; half < 2; half++) {
      const side = half === 0 ? 1 : -1;
      const paved = side > 0 ? course.pavedLeft() : course.pavedRight(s);
      const base = ((row + 1) * 2 + half) * across;
      const detour = course.detourAt(s);
      const event = course.eventAt(s);
      columns.set(spread.subarray(base, base + across));

      for (let c = 0; c < across; c++) {
        const v = (row * 2 + half) * across + c;
        const beyond = columns[c];
        const d = (paved + beyond) * side;
        mesh.positions[v * 3] = frame.x - Math.cos(frame.yaw) * d - middle.x;
        mesh.positions[v * 3 + 1] = heights[base + c];
        mesh.positions[v * 3 + 2] = frame.z + Math.sin(frame.yaw) * d - middle.z;

        const inner = Math.max(0, c - 1);
        const outer = Math.min(across - 1, c + 1);
        const far = c >= across - 2 ? across - 2 : outer;
        const near = c >= across - 2 ? across - 3 : inner;
        const lateral = ((heights[base + far] - heights[base + near]) / Math.max(0.05, columns[far] - columns[near])) * side;
        let forward = (heights[base + across * 2 + c] - heights[base - across * 2 + c]) / 2;
        if (detour) forward -= (lateral * side * (spread[base + across * 2 + c] - spread[base - across * 2 + c])) / 2;

        const nx = Math.cos(frame.yaw) * lateral + Math.sin(frame.yaw) * forward;
        const nz = -Math.sin(frame.yaw) * lateral + Math.cos(frame.yaw) * forward;
        const length = Math.hypot(nx, 1, nz);
        mesh.normals[v * 4] = (nx / length) * 127;
        mesh.normals[v * 4 + 1] = 127 / length;
        mesh.normals[v * 4 + 2] = (nz / length) * 127;

        const slope = Math.hypot(lateral, forward);
        const deep = forest * smoothstep(1.6, 4, beyond);
        const ditch = Math.exp(-(((beyond - 1.95) / 0.42) ** 2));
        mesh.edges[v] = beyond;
        mesh.mix[v * 4 + 1] = deep * 255;
        mesh.mix[v * 4 + 2] = smoothstep(0.42, 0.82, slope) * lerp(0.25, 1, ridge) * smoothstep(3, 5, beyond) * 255;
        mesh.mix[v * 4 + 3] = lerp(1, 0.56, forest * smoothstep(0.5, 6, beyond)) * lerp(1, 0.78, ditch) * 255;
        mesh.zone[v * 4] = ditch * 255;
        mesh.zone[v * 4 + 1] = open * 255;
        mesh.zone[v * 4 + 3] = gorge * smoothstep(0.24, 0.42, slope) * (1 - smoothstep(0.62, 0.9, slope)) * smoothstep(2.6, 5, beyond) * 255;

        const outside = smoothstep(11, 19, beyond);
        let growth = outside < 1 ? vergeGrowth(course, s, side, beyond, forest, open, frame) : 0;
        if (outside > 0) growth = lerp(growth, fieldGrowth(course, mesh.positions[v * 3] + middle.x, mesh.positions[v * 3 + 2] + middle.z, forest, open), outside);
        mesh.grow[v * 4] = growth * (1 - smoothstep(0.7, 1, slope)) * 255;
        mesh.grow[v * 4 + 1] = ditch * 255;
        if (event) wearGround(course, detour, mesh, v, s, d);
        if (watched) mesh.grow[v * 4] *= clamp((course.viewGap(s, d, 0.6) - 0.12) / 0.9, 0.08, 1);
      }
    }
  }

  measure(mesh);
  mesh.water = pourWater(course, index, heights, middle.x, middle.z);
  const flows = mesh.water ? [mesh.water.positions.buffer, mesh.water.flow.buffer, mesh.water.index.buffer] : [];

  return { result: mesh, transfer: [...transferOf(mesh), ...(flows as ArrayBuffer[]), mesh.discs.buffer as ArrayBuffer] };
};

interface Lattice {
  cell: number;
  tile: number;
  chunk: number;
  reach: number;
  minimum: number;
}

const buildLattice = (
  land: Land,
  start: number,
  shape: Lattice,
  settle: (height: number, at: Survey) => number,
  paint: (mesh: LandMesh, v: number, x: number, z: number, height: number, at: Survey, slope: number) => void,
): LandMesh => {
  const { course } = land;
  const { cell, tile, chunk, reach, minimum } = shape;
  const end = start + chunk;
  const size = cell * tile;
  const middle = course.frameAt(start + chunk / 2);
  const ox = course.origin.x;
  const oz = course.origin.z;
  const x0 = Math.floor((middle.x + ox - reach - chunk) / size);
  const x1 = Math.ceil((middle.x + ox + reach + chunk) / size);
  const z0 = Math.floor((middle.z + oz - reach - chunk) / size);
  const z1 = Math.ceil((middle.z + oz + reach + chunk) / size);
  const wide = (x1 - x0) * tile + 3;
  const deep = (z1 - z0) * tile + 3;
  const heights = new Float32Array(wide * deep).fill(NaN);
  const at: Survey = { s: 0, d: 0, distance: 0 };
  const owned: number[] = [];

  for (let tz = z0; tz < z1; tz++) {
    for (let tx = x0; tx < x1; tx++) {
      land.locate((tx + 0.5) * size - ox, (tz + 0.5) * size - oz, at);
      const first = start === 0 && at.s <= 0;
      if (at.distance > reach || (!first && (at.s < start || at.s >= end))) continue;
      if (at.distance + size * 0.71 < minimum) continue;

      owned.push(tx, tz);
    }
  }

  const heightAt = (gx: number, gz: number): number => {
    const k = (gz + 1) * wide + gx + 1;

    if (Number.isNaN(heights[k])) {
      const x = x0 * size + gx * cell - ox;
      const z = z0 * size + gz * cell - oz;
      land.survey(x, z, at);
      heights[k] = settle(land.height(x, z, at), at);
    }

    return heights[k];
  };

  const side = tile + 1;
  const tiles = owned.length / 2;
  const count = tiles * side * side;
  const mesh: LandMesh = {
    originX: middle.x + ox,
    originZ: middle.z + oz,
    positions: new Float32Array(count * 3),
    normals: new Int8Array(count * 4),
    edges: new Float32Array(count).fill(-10),
    mix: new Uint8Array(count * 4),
    zone: new Uint8Array(count * 4),
    grow: new Uint8Array(count * 4),
    index: null,
    centerX: 0,
    centerY: 0,
    centerZ: 0,
    radius: 0,
  };
  const away = new Float32Array(count);
  const index: number[] = [];

  for (let t = 0; t < tiles; t++) {
    const bx = (owned[t * 2] - x0) * tile;
    const bz = (owned[t * 2 + 1] - z0) * tile;
    const base = t * side * side;

    for (let j = 0; j < side; j++) {
      for (let i = 0; i < side; i++) {
        const v = base + j * side + i;
        const gx = bx + i;
        const gz = bz + j;
        const x = x0 * size + gx * cell - ox;
        const z = z0 * size + gz * cell - oz;
        const height = heightAt(gx, gz);
        const dx = (heightAt(gx + 1, gz) - heightAt(gx - 1, gz)) / (2 * cell);
        const dz = (heightAt(gx, gz + 1) - heightAt(gx, gz - 1)) / (2 * cell);
        const length = Math.hypot(dx, 1, dz);
        mesh.positions[v * 3] = x - middle.x;
        mesh.positions[v * 3 + 1] = height;
        mesh.positions[v * 3 + 2] = z - middle.z;
        mesh.normals[v * 4] = (-dx / length) * 127;
        mesh.normals[v * 4 + 1] = 127 / length;
        mesh.normals[v * 4 + 2] = (-dz / length) * 127;
        land.survey(x, z, at);
        away[v] = at.distance;
        paint(mesh, v, x, z, height, at, Math.hypot(dx, dz));
      }
    }

    for (let j = 0; j < tile; j++) {
      for (let i = 0; i < tile; i++) {
        const a = base + j * side + i;
        const flip = (i + j) % 2 === 1;
        const quad = flip ? [a, a + side, a + 1, a + 1, a + side, a + side + 1] : [a, a + side, a + side + 1, a, a + side + 1, a + 1];

        for (const k of [0, 3]) {
          const [p, q, r] = [quad[k], quad[k + 1], quad[k + 2]];
          if (Math.max(away[p], away[q], away[r]) > minimum) index.push(p, q, r);
        }
      }
    }
  }

  mesh.index = count > 65535 ? new Uint32Array(index) : new Uint16Array(index);
  if (count > 0) measure(mesh);

  return mesh;
};

const LOWERED = 0.8;
const REACHES = [-9, -4.5, 0, 4.5, 9];

const underSideRoad = (course: Course, at: Survey, height: number): number => {
  const detour = course.detourAt(at.s);
  if (!detour) return 0;

  let rim = 0;

  for (const ahead of REACHES) {
    rim = Math.max(rim, detour.levelAt(at.s + ahead));
  }

  const bank = Math.max(0, height - course.crossHeight(at.s, detour.outerAt(at.s) * detour.side));

  return (LOWERED + bank) * detour.openAt(at.s) * (1 - smoothstep(2.2, 4.5, at.d * detour.side - rim)) * smoothstep(0, 4, at.d * detour.side);
};

export const terrainSide: Job<ChunkParams, LandMesh> = ({ course }, { index }) => {
  const start = index * SIDE_CHUNK;
  const land = new Land(course, start - 620, start + SIDE_CHUNK + 620);
  const weights = new Float32Array(BIOMES);
  const field: FieldInfo = { plough: 0, crop: 0 };
  const mesh = buildLattice(
    land,
    start,
    { cell: SIDE_CELL, tile: 8, chunk: SIDE_CHUNK, reach: SIDE_REACH, minimum: 20 },
    (height, at) => {
      const paved = at.d > 0 ? course.pavedLeft() : course.pavedRight(at.s);

      return height - Math.max(0.8 * (1 - smoothstep(16, 19.5, at.distance - paved)), underSideRoad(course, at, height));
    },
    (out, v, x, z, height, at, slope) => {
      const cover = land.cover(x, z, at, height);
      const open = openness(course, at.s, weights) * (1 - cover);
      const ridge = saturate(weights[Biome.Ridge] + weights[Biome.Gorge]);
      const steep = smoothstep(0.42, 0.86, slope) * lerp(0.3, 1, ridge);
      fieldAt(course, x, z, at, slope, field);
      out.mix[v * 4] = field.plough * (1 - cover) * 255;
      out.mix[v * 4 + 1] = cover * 255;
      out.mix[v * 4 + 2] = steep * 255;
      out.mix[v * 4 + 3] = lerp(1, 0.6, cover) * 255;
      out.zone[v * 4 + 1] = open * 255;
      out.zone[v * 4 + 2] = field.crop * (1 - cover) * 255;
      out.grow[v * 4] = fieldGrowth(course, x, z, cover, open) * (1 - field.plough) * lerp(1, 0.4, field.crop) * (1 - smoothstep(0.75, 1.05, slope)) * 255;
      out.zone[v * 4 + 3] = weights[Biome.Gorge] * smoothstep(0.26, 0.44, slope) * (1 - smoothstep(0.6, 0.9, slope)) * 255;
    },
  );

  return { result: mesh, transfer: transferOf(mesh) };
};

export const terrainFar: Job<ChunkParams, LandMesh> = ({ course }, { index }) => {
  const start = index * FAR_CHUNK;
  const land = new Land(course, start - 1500, start + FAR_CHUNK + 1500);
  const weights = new Float32Array(BIOMES);
  const mesh = buildLattice(
    land,
    start,
    { cell: 20, tile: 4, chunk: FAR_CHUNK, reach: FAR_REACH, minimum: 204 },
    (height, at) => height - 5 * (1 - smoothstep(214, 246, at.distance)),
    (out, v, x, z, height, at, slope) => {
      const cover = land.cover(x, z, at, height);
      const open = openness(course, at.s, weights);
      out.mix[v * 4 + 1] = cover * 255;
      out.mix[v * 4 + 2] = smoothstep(0.55, 1.05, slope) * (1 - cover * 0.6) * 255;
      out.mix[v * 4 + 3] = lerp(1, 0.62, cover) * 255;
      out.zone[v * 4 + 1] = clamp(open + smoothstep(90, 190, height - 40), 0, 1) * 255;
    },
  );

  return { result: mesh, transfer: transferOf(mesh) };
};

export const terrainJobs = { terrainStrip, terrainSide, terrainFar };
