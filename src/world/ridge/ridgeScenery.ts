import { Random, hash2, lerp, noise2, smoothstep } from '../../core/math';
import { type Obstacle, ObstacleKind } from '../../core/types';
import { Plant, SPECIES, TREE_COUNT } from '../vegetation/species';
import { PLACE_STRIDE, type Placed, ROCK_BLOCKS, ROCK_SHAPES, bedRock, treeObstacles } from '../vegetation/vegetationJobs';
import { CENTER, GATE, GUIDE, NEAR, OUTLOOK, START } from './ridgePlan';
import { insideNear, nearHeight, softAt } from './ridgeSample';
import { STROKES, TRAIL_REACH, farHeight, lakeAt, traceSpots } from './ridgeShape';
import { YARDS } from './ridgeVillage';

export interface RidgeStand {
  key: string;
  x: number;
  z: number;
  plants: Placed;
  rocks: Placed;
  obstacles: Obstacle[];
}

export interface RidgeWood {
  x: number;
  z: number;
  trees: Placed;
}

export interface RidgeScenery {
  stands: RidgeStand[];
  woods: RidgeWood[];
}

interface Item {
  kind: number;
  east: number;
  north: number;
  height: number;
  yaw: number;
  scale: number;
  leanX: number;
  leanZ: number;
  seed: number;
}

interface Cell {
  plants: Item[];
  rocks: Item[];
  obstacles: Obstacle[];
}

const CELL = 160;
const SHRUB_GRID = 12;
const ROCK_GRID = 6;
const GULLY_GRID = 6.5;
const PEBBLE = 0.12;
const BLOCK = 0.22;
const WOOD_CELL = 2400;
const BARE_FOOT = 2;
const FIELD_TURN = 0.42;

const pack = (items: readonly Item[], x: number, z: number): Placed => {
  const kinds = new Uint8Array(items.length);
  const data = new Float32Array(items.length * PLACE_STRIDE);

  items.forEach((item, i) => {
    kinds[i] = item.kind;
    data.set([item.east - x, item.height, CENTER - item.north - z, item.yaw, item.scale, item.leanX, item.leanZ, item.seed], i * PLACE_STRIDE);
  });

  return { kinds, data };
};

export const clearYards = (cover: Uint8Array): void => {
  const { cell, west, south, columns, rows } = NEAR;

  for (const { east, north, radius } of YARDS) {
    const reach = Math.ceil((radius + 3) / cell);
    const ci = Math.round((east - west) / cell);
    const cj = Math.round((north - south) / cell);

    for (let j = Math.max(0, cj - reach); j <= Math.min(rows - 1, cj + reach); j++) {
      for (let i = Math.max(0, ci - reach); i <= Math.min(columns - 1, ci + reach); i++) {
        const away = Math.hypot(west + i * cell - east, south + j * cell - north);
        const left = smoothstep(radius - 1.5, radius + 2.5, away);
        const k = (j * columns + i) * 4;
        cover[k] *= left;
        cover[k + 2] = Math.max(cover[k + 2], 190 * (1 - left));
      }
    }
  }
};

class Gardener {
  readonly cells = new Map<string, Cell>();
  readonly random = new Random(7331);
  private readonly guide = traceSpots(GUIDE, 6);

  constructor(
    private readonly height: Float32Array,
    private readonly cover: Uint8Array,
    private readonly trail: Uint8Array,
    private readonly flow: Uint8Array,
  ) {}

  flowAt(east: number, north: number): number {
    const i = Math.round((east - NEAR.west) / NEAR.cell);
    const j = Math.round((north - NEAR.south) / NEAR.cell);
    if (i < 0 || j < 0 || i >= NEAR.columns || j >= NEAR.rows) return 0;

    return this.flow[j * NEAR.columns + i] / 255;
  }

  coverAt(east: number, north: number, channel: number): number {
    return softAt(this.cover, east, north, channel);
  }

  heightAt(east: number, north: number): number {
    return nearHeight(this.height, east, north);
  }

  slopeAt(east: number, north: number): number {
    return Math.hypot(nearHeight(this.height, east + 1.5, north) - nearHeight(this.height, east - 1.5, north), nearHeight(this.height, east, north + 1.5) - nearHeight(this.height, east, north - 1.5)) / 3;
  }

  private cell(east: number, north: number): Cell {
    const key = Math.floor(east / CELL) + ':' + Math.floor(north / CELL);
    let cell = this.cells.get(key);

    if (!cell) {
      cell = { plants: [], rocks: [], obstacles: [] };
      this.cells.set(key, cell);
    }

    return cell;
  }

  open(east: number, north: number, room: number): boolean {
    if (!insideNear(east, north)) return false;

    const offset = Math.abs(softAt(this.trail, east, north, 0) - 0.5) * TRAIL_REACH * 2;
    const strength = Math.abs(softAt(this.trail, east, north, 1) * 255 - 128) / 127;
    if (strength > 0.05 && offset < 1.5 + room) return false;
    if (Math.hypot(east - START.east, north - START.north) < 9 + room || Math.hypot(east - GATE.east, north - GATE.north) < 6 + room) return false;
    if (Math.hypot(east - OUTLOOK.east, north - OUTLOOK.north) < 7 + room) return false;
    if (YARDS.some((yard) => Math.hypot(east - yard.east, north - yard.north) < yard.radius + room + 1)) return false;

    return true;
  }

  offGuide(east: number, north: number): number {
    let nearest = Infinity;

    for (const [x, y] of this.guide) {
      nearest = Math.min(nearest, Math.abs(east - x) + Math.abs(north - y));
    }

    return nearest;
  }

  plant(kind: Plant, east: number, north: number, scale: number, lean = 0.06): void {
    const { random } = this;
    const item: Item = { kind, east, north, height: nearHeight(this.height, east, north) - 0.1, yaw: random.range(0, Math.PI * 2), scale, leanX: random.range(-lean, lean), leanZ: random.range(-lean, lean), seed: random.next() };
    const cell = this.cell(east, north);
    const spec = SPECIES[kind];
    cell.plants.push(item);

    if (kind < TREE_COUNT) {
      treeObstacles(kind, north, -east, scale, cell.obstacles);
    } else if (spec.kind === 'shrub') {
      cell.obstacles.push({ s: north, d: -east, radius: spec.spread * 0.55 * scale, kind: ObstacleKind.Soft, height: spec.height * 0.85 * scale, strength: 5.5 });
    }
  }

  brush(east: number, north: number, scale: number): void {
    const { random } = this;
    const sink = scale * BARE_FOOT;
    const cell = this.cell(east, north);
    cell.plants.push({ kind: Plant.Snag, east, north, height: nearHeight(this.height, east, north) - sink, yaw: random.range(0, Math.PI * 2), scale, leanX: random.range(-0.2, 0.2), leanZ: random.range(-0.2, 0.2), seed: random.next() });
    cell.obstacles.push({ s: north, d: -east, radius: scale, kind: ObstacleKind.Soft, height: 1.3, strength: 5.5 });
  }

  rock(kind: number, east: number, north: number, scale: number, bury = 0.3): void {
    const { random } = this;
    const yaw = random.range(0, Math.PI * 2);
    const cell = this.cell(east, north);
    const ground = nearHeight(this.height, east, north);
    const rock: Item = { kind, east, north, height: ground, yaw, scale, leanX: random.range(-0.22, 0.22), leanZ: random.range(-0.22, 0.22), seed: random.next() };
    const sink = bedRock(kind, rock, scale * bury, (x, z) => nearHeight(this.height, east + x, north - z) - ground);
    rock.height -= sink;
    cell.rocks.push(rock);
    if (scale < BLOCK) return;

    const { x, z, halfX, halfZ, top } = ROCK_BLOCKS[kind];
    const alongS = Math.sin(yaw);
    const alongD = -Math.cos(yaw);
    const round = Math.min(halfX, halfZ) * 0.3 * scale;
    cell.obstacles.push({
      s: north + (x * alongS + z * alongD) * scale,
      d: -east + (x * alongD - z * alongS) * scale,
      radius: round,
      kind: ObstacleKind.Solid,
      box: { halfLength: halfX * 0.9 * scale - round, halfWidth: halfZ * 0.9 * scale - round, turn: Math.atan2(alongD, alongS) },
      height: top * 0.92 * scale - sink,
    });
  }
}

const lineThicket = (gardener: Gardener): void => {
  const { random } = gardener;
  const [{ points }] = STROKES;

  for (let i = 6; i < points.length - 4; i++) {
    const [east, north] = points[i];
    const [nextEast, nextNorth] = points[i + 1];
    const length = Math.hypot(nextEast - east, nextNorth - north) || 1;
    const sideEast = (nextNorth - north) / length;
    const sideNorth = -(nextEast - east) / length;
    const along = i / points.length;
    const thick = smoothstep(0.04, 0.16, along) * smoothstep(1, 0.88, along);
    const gap = Math.abs(along - 0.43) < 0.035 || Math.abs(along - 0.72) < 0.025;

    for (const side of [1, -1]) {
      for (let k = 0; k < 7; k++) {
        const reach = 2.5 + 25 * random.next() ** 2.1;
        if (random.next() > thick * (gap && reach < 14 ? 0.05 : lerp(1, 0.45, reach / 27))) continue;

        const x = east + sideEast * side * reach + random.range(-1.6, 1.6);
        const y = north + sideNorth * side * reach + random.range(-1.6, 1.6);
        if (!gardener.open(x, y, 0.7)) continue;

        if (random.next() < 0.5) {
          gardener.brush(x, y, random.range(0.24, 0.4));
          continue;
        }

        const pick = random.next();
        const kind = pick < 0.58 ? Plant.DryBush : pick < 0.8 ? Plant.Thorn : pick < 0.83 ? Plant.Hazel : Plant.Juniper;
        const scale = kind === Plant.DryBush ? random.range(1.05, 1.75) : kind === Plant.Hazel ? random.range(0.6, 0.85) : random.range(0.8, 1.3);
        gardener.plant(kind, x, y, scale * (reach < 5 ? 0.86 : 1));
      }

      if (random.next() < 0.5) gardener.rock(Math.floor(random.next() * ROCK_SHAPES) % ROCK_SHAPES, east + sideEast * side * random.range(1.9, 5), north + sideNorth * side * random.range(1.9, 5), random.range(0.05, PEBBLE));
    }
  }
};

const dotShrubs = (gardener: Gardener): void => {
  const { random } = gardener;
  const wide = (NEAR.columns - 1) * NEAR.cell;
  const tall = (NEAR.rows - 1) * NEAR.cell;

  for (let north = NEAR.south + 6; north < NEAR.south + tall; north += SHRUB_GRID) {
    for (let east = NEAR.west + 6; east < NEAR.west + wide; east += SHRUB_GRID) {
      const x = east + random.range(-5, 5);
      const y = north + random.range(-5, 5);
      const green = gardener.coverAt(x, y, 3);
      const growth = gardener.coverAt(x, y, 0);
      const cluster = noise2(x * 0.019, y * 0.019, 981) * 0.6 + noise2(x * 0.061, y * 0.061, 982) * 0.4;
      const low = smoothstep(60, 12, gardener.heightAt(x, y));
      const wet = smoothstep(0.42, 0.8, green) * (1 - low);
      const ravine = smoothstep(0.55, 0.85, green) * (1 - low);
      const chance = ravine * smoothstep(0.3, 0.5, cluster) * 0.35 + wet * smoothstep(0.36, 0.6, cluster) * 0.8 + (1 - low) * smoothstep(0.62, 0.8, cluster) * 0.34 + low * smoothstep(0.68, 0.84, cluster) * 0.2;
      if (random.next() > chance || growth < 0.05 || !gardener.open(x, y, 1.6)) continue;
      if (gardener.offGuide(x, y) < 3.4) continue;

      const slope = gardener.slopeAt(x, y);
      if (slope > 0.95) continue;

      const pick = random.next();
      const tree = wet > 0.5 && pick > 0.82 && slope < 0.6;
      const kind = tree ? (pick > 0.965 ? Plant.OakAutumn : pick > 0.93 ? Plant.Snag : Plant.Hazel) : pick < 0.42 ? Plant.DryBush : pick < 0.6 ? Plant.Thorn : pick < 0.79 ? Plant.Juniper : Plant.DryBush;
      gardener.plant(kind, x, y, tree ? random.range(0.5, 0.8) : random.range(0.55, 1.15) * lerp(0.8, 1.2, wet));
    }
  }
};

const fillGullies = (gardener: Gardener): void => {
  const { random } = gardener;
  const wide = (NEAR.columns - 1) * NEAR.cell;
  const tall = (NEAR.rows - 1) * NEAR.cell;

  for (let north = NEAR.south + 4; north < NEAR.south + tall; north += GULLY_GRID) {
    for (let east = NEAR.west + 4; east < NEAR.west + wide; east += GULLY_GRID) {
      const wash = gardener.flowAt(east, north);
      if (wash < 0.3) continue;

      const x = east + random.range(-2.8, 2.8);
      const y = north + random.range(-2.8, 2.8);
      const stand = noise2(x * 0.014, y * 0.014, 985) * 0.6 + noise2(x * 0.05, y * 0.05, 986) * 0.4;
      const chance = smoothstep(0.3, 0.62, gardener.flowAt(x, y)) * smoothstep(0.34, 0.56, stand) * 0.86;
      if (random.next() > chance || gardener.offGuide(x, y) < 14 || !gardener.open(x, y, 1.6)) continue;

      const pick = random.next();
      const kind = pick < 0.5 ? Plant.DryBush : pick < 0.74 ? Plant.Thorn : pick < 0.95 ? Plant.Juniper : Plant.Snag;
      gardener.plant(kind, x, y, kind === Plant.Snag ? random.range(0.3, 0.55) : random.range(0.85, 1.75));
    }
  }
};

const shapeOf = (random: Random, east: number, north: number): number => {
  const first = Math.floor(hash2(Math.floor(east / CELL), Math.floor(north / CELL), 987) * ROCK_SHAPES);

  return (first + Math.floor(random.next() * 2)) % ROCK_SHAPES;
};

const settleRock = (gardener: Gardener, east: number, north: number, size: number, bury: number): void => {
  const away = gardener.offGuide(east, north);
  const roomy = away > 6 + size * 12;
  const scale = size >= (PEBBLE + BLOCK) / 2 && roomy ? Math.max(BLOCK, size) : Math.min(size, away < 3 ? PEBBLE * 0.6 : PEBBLE);
  if (!gardener.open(east, north, scale)) return;

  gardener.rock(shapeOf(gardener.random, east, north), east, north, scale, bury);
};

const heapRocks = (gardener: Gardener, east: number, north: number, rich: number): void => {
  const { random } = gardener;
  const count = Math.round(random.range(4, 9) + rich * 7);
  const reach = random.range(1.1, 2.6) + rich * 1.6;
  const turn = random.range(0, Math.PI);
  const lead = random.next() > 0.72 ? random.range(0.34, 0.95) : random.range(0.16, 0.34);

  for (let i = 0; i < count; i++) {
    const away = i === 0 ? 0 : reach * random.next() ** 0.7;
    const angle = random.range(0, Math.PI * 2);
    const along = Math.cos(angle) * away * 1.7;
    const aside = Math.sin(angle) * away;
    const size = i === 0 ? lead : Math.max(0.055, lead * random.next() ** 2.2 * 0.75);
    settleRock(gardener, east + along * Math.cos(turn) - aside * Math.sin(turn), north + along * Math.sin(turn) + aside * Math.cos(turn), size, random.range(0.26, 0.62));
  }
};

const strewRocks = (gardener: Gardener): void => {
  const { random } = gardener;
  const wide = (NEAR.columns - 1) * NEAR.cell;
  const tall = (NEAR.rows - 1) * NEAR.cell;

  for (let north = NEAR.south + 3; north < NEAR.south + tall; north += ROCK_GRID) {
    for (let east = NEAR.west + 3; east < NEAR.west + wide; east += ROCK_GRID) {
      const x = east + random.range(-3.6, 3.6);
      const y = north + random.range(-3.6, 3.6);
      const stone = smoothstep(0.3, 0.9, gardener.coverAt(x, y, 1));
      const pick = random.next();

      if (pick < stone * 0.05) {
        heapRocks(gardener, x, y, stone);
      } else if (pick < stone * 0.17 + 0.003) {
        settleRock(gardener, x, y, random.next() > 0.93 ? random.range(0.24, 0.62) : random.range(0.06, 0.2), random.range(0.22, 0.5));
      }
    }
  }
};

const dressMound = (gardener: Gardener): void => {
  for (const [kind, east, north, scale] of [
    [Plant.Snag, 85, 1588, 0.4],
    [Plant.DryBush, 82, 1586, 1.3],
    [Plant.DryBush, 86, 1593, 0.9],
    [Plant.Thorn, 77, 1603, 1.1],
    [Plant.DryBush, 148, 1658, 0.9],
  ] as const) {
    gardener.plant(kind, east, north, scale, 0.14);
  }
};

const standTrees = (gardener: Gardener): void => {
  const { random } = gardener;
  const { points } = STROKES[2];

  for (const [at, side, kind, scale] of [
    [0.7, 24, Plant.HornbeamEdge, 0.74],
    [0.712, 29, Plant.Snag, 0.86],
    [0.64, -34, Plant.OakAutumn, 0.72],
    [0.83, 21, Plant.HornbeamEdge, 0.92],
    [0.838, 30, Plant.Snag, 0.72],
    [0.9, -24, Plant.HornbeamEdge, 0.78],
    [0.93, 21, Plant.HornbeamEdge, 0.88],
  ] as const) {
    const i = Math.floor(at * (points.length - 2));
    const [east, north] = points[i];
    const [nextEast, nextNorth] = points[i + 1];
    const length = Math.hypot(nextEast - east, nextNorth - north) || 1;
    gardener.plant(kind, east + ((nextNorth - north) / length) * side, north - ((nextEast - east) / length) * side, scale, 0.12);
  }

  for (let i = 0; i < 26; i++) {
    const row = i < 14;
    const along = random.range(-145, 145);
    const aside = random.range(-110, 110);
    const east = row ? -590 - i * 8.1 + random.range(-1, 1) : -625 + along * 0.94 + aside * 0.342;
    const north = row ? 3216 + i * 5.5 + random.range(-1, 1) : 3193 - along * 0.342 + aside * 0.94;
    if (!gardener.open(east, north, 3)) continue;

    gardener.plant(row ? Plant.Aspen : random.next() < 0.6 ? Plant.OakAutumn : Plant.HornbeamTall, east, north, random.range(0.72, 1.02));
  }
};

const lineFields = (): RidgeWood[] => {
  const random = new Random(5519);
  const cells = new Map<string, Item[]>();
  const cos = Math.cos(FIELD_TURN);
  const sin = Math.sin(FIELD_TURN);

  const put = (east: number, north: number, scale: number): void => {
    if (insideNear(east, north) || lakeAt(east, north) > 0.05) return;

    const height = farHeight(east, north);
    if (height > 130 || Math.abs(farHeight(east + 60, north) - height) > 14) return;

    const pick = random.next();
    const kind = pick < 0.4 ? Plant.OakAutumn : pick < 0.62 ? Plant.HornbeamTall : pick < 0.82 ? Plant.Aspen : Plant.HornbeamEdge;
    const key = Math.floor(east / WOOD_CELL) + ':' + Math.floor(north / WOOD_CELL);
    const list = cells.get(key) ?? [];
    list.push({ kind, east, north, height: height - 0.4, yaw: random.range(0, 6.28), scale, leanX: 0, leanZ: 0, seed: random.next() });
    cells.set(key, list);
  };

  for (let row = -14; row < 22; row++) {
    for (let column = -16; column < 18; column++) {
      if (hash2(column, row, 991) > 0.42) continue;

      const u = column * 420 + hash2(row, 3, 992) * 210;
      const v = row * 300 + 2600;
      const across = hash2(column, row, 993) < 0.5;
      const length = across ? 420 : 300;

      for (let t = 0; t < length; t += random.range(9, 34)) {
        if (noise2((u + t) * 0.013, v * 0.013, 994) < 0.42) continue;

        const a = u + (across ? t : 0) + random.range(-3, 3);
        const b = v + (across ? 0 : t) + random.range(-3, 3);
        put(a * cos - (b - 2600) * sin, a * sin + (b - 2600) * cos + 2600, random.range(0.6, 1.15));
      }
    }
  }

  for (let i = 0; i < 46; i++) {
    const east = random.range(-5200, 6200);
    const north = random.range(-1200, 9200);
    const reach = random.range(26, 90);

    for (let k = 0; k < reach * 0.42; k++) {
      const turn = random.range(0, 6.28);
      const away = reach * Math.sqrt(random.next());
      put(east + Math.cos(turn) * away * 1.7, north + Math.sin(turn) * away, random.range(0.7, 1.2));
    }
  }

  return [...cells].map(([key, items]) => {
    const [cx, cy] = key.split(':').map(Number);
    const x = (cx + 0.5) * WOOD_CELL;
    const z = CENTER - (cy + 0.5) * WOOD_CELL;

    return { x, z, trees: pack(items, x, z) };
  });
};

export const plantRidge = (height: Float32Array, cover: Uint8Array, trail: Uint8Array, flow: Uint8Array): RidgeScenery => {
  const gardener = new Gardener(height, cover, trail, flow);
  lineThicket(gardener);
  dotShrubs(gardener);
  fillGullies(gardener);
  dressMound(gardener);
  strewRocks(gardener);
  standTrees(gardener);

  const stands = [...gardener.cells].map(([key, cell]): RidgeStand => {
    const [cx, cy] = key.split(':').map(Number);
    const x = (cx + 0.5) * CELL;
    const z = CENTER - (cy + 0.5) * CELL;

    return { key, x, z, plants: pack(cell.plants, x, z), rocks: pack(cell.rocks, x, z), obstacles: cell.obstacles };
  });

  return { stands, woods: lineFields() };
};
