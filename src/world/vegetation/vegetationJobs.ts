import { Vector3 } from 'three';
import { Random, clamp, fbm2, lerp, noise2, smoothstep } from '../../core/math';
import { type Obstacle, ObstacleKind } from '../../core/types';
import { BIOMES, Biome } from '../../road/coursePlan';
import type { Course } from '../../road/course';
import type { Job, JobSpan } from '../../stream/jobs';
import { propFootprints } from '../props/footprints';
import { type Disc, type FieldInfo, Land, STRIP_CHUNK, type Survey, drawnHeight, fieldAt, inBay, insideDisc, rillAt } from '../terrain/landShape';
import type { ChunkParams } from '../terrain/terrainJobs';
import { type CliffMesh, buildCliff } from './cliffBuilder';
import { Plant, SPECIES, TREE_COUNT } from './species';
import { type FoliageMesh, buildPlant } from './treeBuilder';

export const PLANT_CHUNK = 80;
export const WOOD_CHUNK = 160;
export const WOOD_START = 58;
export const WOOD_REACH = 900;
export const PLACE_STRIDE = 8;
export const ROCK_SHAPES = 7;
export const CLIFF_SHAPES = 3;

export interface PlantParams extends ChunkParams {
  density: number;
}

export interface Placed {
  kinds: Uint8Array;
  data: Float32Array;
}

export interface PlantData {
  originX: number;
  originZ: number;
  plants: Placed;
  rocks: Placed;
  obstacles: Obstacle[];
}

export interface WoodData {
  originX: number;
  originZ: number;
  trees: Placed;
  obstacles: Obstacle[];
}

interface Block {
  x: number;
  z: number;
  halfX: number;
  halfZ: number;
  top: number;
}

export const ROCK_BLOCKS: readonly Block[] = [
  { x: 0, z: 0.01, halfX: 1.12, halfZ: 1.68, top: 1.47 },
  { x: 0, z: 0, halfX: 1.07, halfZ: 0.98, top: 1.77 },
  { x: 0.01, z: 0.01, halfX: 1.06, halfZ: 1.38, top: 1.26 },
  { x: 0, z: 0, halfX: 0.85, halfZ: 0.61, top: 0.75 },
  { x: -0.01, z: -0.01, halfX: 1.1, halfZ: 0.77, top: 0.77 },
  { x: 0, z: 0, halfX: 0.99, halfZ: 0.77, top: 1.28 },
  { x: 0, z: 0.01, halfX: 1.05, halfZ: 0.57, top: 1.26 },
  { x: -4.8, z: 0, halfX: 4.8, halfZ: 3.9, top: 4.24 },
  { x: -4.67, z: 0, halfX: 4.9, halfZ: 3.5, top: 5.8 },
  { x: -4.66, z: 0, halfX: 4.9, halfZ: 3.4, top: 5.33 },
];

const RIM = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [0.72, 0.72],
  [0.72, -0.72],
  [-0.72, 0.72],
  [-0.72, -0.72],
];
const BED_FOLLOW = 0.6;
const BED_STEEP = 1.1;
const BED_LIMIT = 0.7;

export const bedRock = (kind: number, rock: { yaw: number; scale: number; leanX: number; leanZ: number }, sink: number, rise: (x: number, z: number) => number): number => {
  const { halfX, halfZ, top } = ROCK_BLOCKS[kind];
  const c = Math.cos(rock.yaw);
  const s = Math.sin(rock.yaw);
  const wide = halfX * rock.scale;
  const long = halfZ * rock.scale;
  const rim = RIM.map(([across, along]) => {
    const x = across * wide * c + along * long * s;
    const z = along * long * c - across * wide * s;

    return { x, z, rise: rise(x, z) };
  });

  const slopeAcross = clamp((rim[0].rise - rim[1].rise) / (2 * wide), -BED_STEEP, BED_STEEP) * BED_FOLLOW;
  const slopeAlong = clamp((rim[2].rise - rim[3].rise) / (2 * long), -BED_STEEP, BED_STEEP) * BED_FOLLOW;
  rock.leanX += slopeAcross * c + slopeAlong * s;
  rock.leanZ += slopeAlong * c - slopeAcross * s;

  const gap = Math.max(...rim.map((point) => point.x * rock.leanX + point.z * rock.leanZ - point.rise));

  return Math.max(sink, Math.min(gap + 0.04 * rock.scale, top * BED_LIMIT * rock.scale));
};

const TOUCH_REACH = 64;
const WOOD_TOUCH = 80;
const DETAIL_TOUCH = 24;

export const treeObstacles = (kind: number, s: number, d: number, scale: number, out: Obstacle[]): void => {
  const spec = SPECIES[kind];
  if (spec.kind !== 'broadleaf' && spec.kind !== 'conifer') return;

  out.push({ s, d, radius: spec.trunk * 1.12 * scale, kind: ObstacleKind.Solid, height: 5 * scale });
  if (Math.abs(d) > DETAIL_TOUCH) return;

  if (spec.kind === 'conifer' || spec.roots > 0) out.push({ s, d, radius: spec.trunk * 1.75 * scale, kind: ObstacleKind.Solid, height: spec.trunk * 1.5 * scale });
  if (spec.kind === 'conifer') out.push({ s, d, radius: spec.spread * 0.55 * scale, kind: ObstacleKind.Soft, height: 3 * scale });
};

interface Item {
  kind: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  leanX: number;
  leanZ: number;
  seed: number;
}

interface Options {
  room?: number;
  wide?: number;
  tall?: number;
  yaw?: number;
  sink?: number;
  lean?: number;
}

const pack = (items: Item[], originX: number, originZ: number): Placed => {
  const kinds = new Uint8Array(items.length);
  const data = new Float32Array(items.length * PLACE_STRIDE);

  items.forEach((item, i) => {
    kinds[i] = item.kind;
    data.set([item.x - originX, item.y, item.z - originZ, item.yaw, item.scale, item.leanX, item.leanZ, item.seed], i * PLACE_STRIDE);
  });

  return { kinds, data };
};

const CLIFF_ROOM = 9;
const ROCK_ROOM = 1.6;

const CLIFF_WIDE = 5.4;
const ROCK_WIDE = 1.7;
const OVERHEAD = 2.4;

const screenOf = (kind: Plant, scale: number): Pick<Options, 'wide' | 'tall'> => {
  const spec = SPECIES[kind];
  if (spec.kind === 'timber') return { wide: 0.5 * scale, tall: 0.7 * scale };
  if (spec.kind === 'shrub') return { wide: spec.spread * scale, tall: spec.height * scale };

  const bare = spec.kind === 'broadleaf' && spec.clear * scale > OVERHEAD;

  return { wide: bare ? spec.trunk * 2 * scale : spec.spread * 0.7 * scale, tall: spec.height * scale };
};

const roomOf = (kind: Plant): number => {
  const spec = SPECIES[kind];
  if (spec.kind === 'timber') return spec.length * 0.55;

  return spec.kind === 'shrub' ? spec.spread : spec.spread * 0.85;
};

class Planter {
  readonly plants: Item[] = [];
  readonly rocks: Item[] = [];
  readonly obstacles: Obstacle[] = [];
  readonly random: Random;
  readonly weights = new Float32Array(BIOMES);

  private readonly discs: Disc[];
  private readonly place = new Vector3();
  private readonly point = { s: 0, d: 0 };
  private readonly field: FieldInfo = { plough: 0, crop: 0 };
  private readonly at: Survey = { s: 0, d: 0, distance: 0 };

  constructor(
    readonly course: Course,
    readonly start: number,
    readonly end: number,
  ) {
    this.random = new Random((Math.imul(course.seed ^ 0x51ab, 48271) ^ Math.imul(start + 17, 69621)) >>> 0);
    this.discs = propFootprints(course, Math.max(0, start - 12), end + 12).map((disc) => ({ x: disc.x - course.origin.x, z: disc.z - course.origin.z, radius: disc.radius }));
  }

  clearance(s: number, side: number, solid: boolean): number {
    let clearance = 0;

    for (const curve of this.course.curves) {
      if (curve.side !== side || curve.radius > 175) continue;
      if (s < curve.start - 14 || s > curve.end + 10) continue;

      const tight = 1 - smoothstep(55, 175, curve.radius);
      clearance = Math.max(clearance, solid ? lerp(9.5, 15.5, tight) : lerp(8, 12.5, tight));
    }

    return clearance;
  }

  private settle(list: Item[], kind: number, s: number, d: number, scale: number, margin: number, options: Options): boolean {
    const { course, random, place } = this;
    const lean = options.lean ?? 0.05;
    const yaw = options.yaw ?? random.range(0, Math.PI * 2);
    const leanX = random.range(-lean, lean);
    const leanZ = random.range(-lean, lean);
    const seed = random.next();
    if (s < 3 || inBay(course, s, d, margin) || course.reserved(s, d, Math.max(margin, options.room ?? 0) + 0.4)) return false;
    if (options.tall !== undefined && course.viewGap(s, d, options.wide ?? 0.4) < options.tall) return false;

    course.toWorld(s, d, place);
    if (insideDisc(this.discs, place.x, place.z, margin)) return false;

    let height = 0;

    if (Math.abs(d) > 13) {
      const nearest = course.project(place.x, place.z, s, this.point);
      if (Math.abs(nearest.d) < Math.abs(d) - 3) return false;

      this.at.s = s;
      this.at.d = d;
      this.at.distance = Math.abs(d);
      fieldAt(course, place.x, place.z, this.at, 0, this.field);
      if (this.field.plough + this.field.crop > 0.15) return false;

      height = drawnHeight(course, place.x, place.z, nearest.s, nearest.d);
    } else {
      this.point.s = s;
      this.point.d = d;
      height = drawnHeight(course, place.x, place.z, s, d);
    }

    list.push({ kind, x: place.x, y: height - (options.sink ?? 0.08), z: place.z, yaw, scale, leanX, leanZ, seed });

    return true;
  }

  plant(kind: Plant, s: number, d: number, scale: number, options: Options = {}): void {
    const tree = kind < TREE_COUNT;
    const low = kind === Plant.Juniper || kind === Plant.DryBush || kind === Plant.Stump;
    const clearance = this.clearance(s, Math.sign(d), tree);
    if (Math.abs(d) < (low ? clearance * 0.72 : clearance)) return;

    const stands = this.settle(this.plants, kind, s, d, scale, tree ? 1.7 : 0.7, { ...options, room: roomOf(kind) * scale, ...screenOf(kind, scale) });
    if (!stands || Math.abs(d) > TOUCH_REACH) return;

    const spec = SPECIES[kind];

    if (tree) {
      treeObstacles(kind, s, d, scale, this.obstacles);
    } else if (spec.kind === 'timber' && spec.stump) {
      this.obstacles.push({ s, d, radius: spec.girth * 1.08 * scale, kind: ObstacleKind.Solid, height: spec.length * scale });
      this.obstacles.push({ s, d, radius: spec.girth * 1.8 * scale, kind: ObstacleKind.Solid, height: spec.girth * 0.8 * scale });
    } else if (spec.kind === 'timber') {
      const { alongS, alongD } = this.axes(this.plants[this.plants.length - 1].yaw, s);
      const half = (spec.length / 2 - 0.1) * scale;
      this.obstacles.push({ s: s - alongS * half, d: d - alongD * half, endS: s + alongS * half, endD: d + alongD * half, radius: spec.girth * 0.82 * scale, kind: ObstacleKind.Solid, height: spec.girth * 1.5 * scale });
    } else {
      const spread = spec.kind === 'shrub' ? spec.spread : 0.6;
      this.obstacles.push({ s, d, radius: spread * 0.6 * scale, kind: ObstacleKind.Soft, height: spec.height * 0.85 * scale });
    }
  }

  private axes(yaw: number, s: number): { alongS: number; alongD: number } {
    const turn = yaw - this.course.frameAt(s).yaw;

    return { alongS: Math.sin(turn), alongD: -Math.cos(turn) };
  }

  rock(kind: number, s: number, d: number, scale: number, options: Options = {}): void {
    if (Math.abs(d) < this.clearance(s, Math.sign(d), false) * 0.75) return;

    if (!this.settle(this.rocks, kind, s, d, scale, 0.4, { ...options, room: scale * (kind >= ROCK_SHAPES ? CLIFF_ROOM : ROCK_ROOM), wide: scale * (kind >= ROCK_SHAPES ? CLIFF_WIDE : ROCK_WIDE), tall: scale * ROCK_BLOCKS[kind].top })) return;

    const rock = this.rocks[this.rocks.length - 1];
    const sink = this.bed(rock, options.sink ?? 0.08);
    if (Math.abs(d) > TOUCH_REACH || scale < 0.2) return;

    const { x, z, halfX, halfZ, top } = ROCK_BLOCKS[kind];
    const { alongS, alongD } = this.axes(rock.yaw, s);
    const round = Math.min(halfX, halfZ) * 0.3 * scale;

    this.obstacles.push({
      s: s + (x * alongS + z * alongD) * scale,
      d: d + (x * alongD - z * alongS) * scale,
      radius: round,
      kind: ObstacleKind.Solid,
      box: { halfLength: halfX * 0.9 * scale - round, halfWidth: halfZ * 0.9 * scale - round, turn: Math.atan2(alongD, alongS) },
      height: top * 0.92 * scale - sink,
    });
  }

  private bed(rock: Item, sink: number): number {
    if (rock.kind >= ROCK_SHAPES) return sink;

    const { course } = this;
    const { s, d } = this.point;
    const turn = course.frameAt(s).yaw;
    const forward = Math.cos(turn);
    const aside = Math.sin(turn);
    const ground = rock.y + sink;
    const depth = bedRock(rock.kind, rock, sink, (x, z) => drawnHeight(course, rock.x + x, rock.z + z, s - x * aside - z * forward, d - x * forward + z * aside) - ground);
    rock.y = ground - depth;

    return depth;
  }

  facing(s: number, side: number, wild = 0.55): number {
    return this.course.frameAt(s).yaw + (side > 0 ? 0 : Math.PI) + this.random.range(-wild, wild);
  }

  scatter(perMetre: number, visit: (s: number, weights: Float32Array) => void): void {
    const wanted = perMetre * (this.end - this.start);
    const count = Math.floor(wanted) + (this.random.next() < wanted % 1 ? 1 : 0);

    for (let i = 0; i < count; i++) {
      const s = this.random.range(this.start, this.end);
      visit(s, this.course.biomeAt(s, this.weights));
    }
  }
}

const plantForest = (planter: Planter, side: number, density: number, drift: number): void => {
  const { random, course } = planter;
  const conifersAt = (s: number): number => noise2(s * 0.0085, side * 3.3 + drift, 502) + (side < 0 ? 0.07 : 0);
  let s = planter.start + random.range(0, 3);

  while (s < planter.end) {
    const forest = course.biomeAt(s, planter.weights)[Biome.Forest];
    const thick = noise2(s * 0.021, side * 7.1 + drift, 501);
    const conifers = conifersAt(s);

    if (random.next() < forest * lerp(0.62, 1, thick)) {
      const d = side * (random.range(7.5, 9.6) + (1 - thick) * 1.6);
      const pick = random.next();

      if (conifers > 0.56 && pick < 0.6) {
        planter.plant(pick < 0.32 ? Plant.FirTall : Plant.FirYoung, s, d + side * 1.2, random.range(0.72, 1.12));
      } else if (pick < 0.62) {
        planter.plant(Plant.HornbeamEdge, s, d, random.range(0.8, 1.22), { yaw: planter.facing(s, side), lean: 0.08 });
      } else if (pick < 0.84) {
        planter.plant(Plant.OakAutumn, s, d + side * 0.8, random.range(0.8, 1.15), { yaw: planter.facing(s, side) });
      } else {
        planter.plant(Plant.HornbeamTall, s, d + side, random.range(0.8, 1.1));
      }
    }

    s += random.range(2.7, 5.1) / lerp(0.75, 1, density);
  }

  planter.scatter(0.34, (at, weights) => {
    if (random.next() > weights[Biome.Forest]) return;

    const pick = random.next();
    planter.plant(pick < 0.38 ? Plant.Hazel : pick < 0.62 ? Plant.Thorn : Plant.Sapling, at, side * random.range(6.7, 10.5), random.range(0.6, 1.2));
  });

  planter.scatter(0.62 * density, (at, weights) => {
    if (random.next() > weights[Biome.Forest]) return;

    const pick = random.next();
    planter.plant(pick < 0.36 ? Plant.Hazel : pick < 0.52 ? Plant.Thorn : pick < 0.86 ? Plant.Sapling : Plant.DryBush, at, side * random.range(9.5, 26), random.range(0.7, 1.4));
  });

  planter.scatter(0.075, (at, weights) => {
    if (random.next() > weights[Biome.Forest]) return;

    const log = random.next() < 0.58;
    planter.plant(log ? Plant.Log : Plant.Stump, at, side * random.range(log ? 11.5 : 8.6, 24), random.range(0.75, 1.3), { sink: log ? 0.06 : 0, lean: 0.03 });
  });

  planter.scatter(1.25 * density, (at, weights) => {
    if (random.next() > weights[Biome.Forest]) return;

    const d = side * (10.5 + 50 * Math.pow(random.next(), 1.2));
    const stand = conifersAt(at) + (fbm2(at * 0.04, d * 0.05 + drift, 2, 503) - 0.5) * 0.4;
    const pick = random.next();
    let kind = Plant.Snag;

    if (stand > 0.53) {
      kind = pick < 0.6 ? Plant.FirTall : pick < 0.86 ? Plant.FirYoung : Plant.HornbeamTall;
    } else if (pick < 0.4) {
      kind = Plant.HornbeamTall;
    } else if (pick < 0.6) {
      kind = Plant.OakAutumn;
    } else if (pick < 0.78) {
      kind = Plant.Aspen;
    } else if (pick < 0.96) {
      kind = Plant.HornbeamEdge;
    }

    planter.plant(kind, at, d, random.range(0.78, 1.25));
  });

  planter.scatter(0.2, (at, weights) => {
    if (random.next() > weights[Biome.Forest]) return;

    planter.rock(3 + Math.floor(random.next() * 4), at, side * random.range(6.8, 26), random.range(0.14, 0.7), { sink: 0.1, lean: 0.2 });
  });
};

const plantVillage = (planter: Planter, side: number, drift: number): void => {
  const { random } = planter;

  planter.scatter(0.42, (at, weights) => {
    if (random.next() > weights[Biome.Village]) return;

    const nearRoad = random.next() < 0.3;
    const cluster = noise2(at * 0.045, side * 5.7 + drift, 505);
    if (cluster < (nearRoad ? 0.58 : 0.4)) return;

    const pick = random.next();
    planter.plant(pick < 0.4 ? Plant.Hazel : pick < 0.74 ? Plant.Thorn : pick < 0.86 ? Plant.Sapling : Plant.DryBush, at, side * (nearRoad ? random.range(8.4, 10.8) : random.range(13, 60)), random.range(0.65, 1.25));
  });

  planter.scatter(0.24, (at, weights) => {
    if (random.next() > weights[Biome.Village]) return;

    const d = side * random.range(14, 60);
    if (noise2(at * 0.03, d * 0.03 + drift, 504) < 0.46) return;

    const pick = random.next();
    planter.plant(pick < 0.42 ? Plant.OakAutumn : pick < 0.64 ? Plant.Aspen : pick < 0.88 ? Plant.HornbeamTall : Plant.FirTall, at, d, random.range(0.55, 1));
  });
};

const plantMeadow = (planter: Planter, side: number, drift: number): void => {
  const { random } = planter;

  planter.scatter(0.62, (at, weights) => {
    if (random.next() > weights[Biome.Meadow]) return;

    const d = side * (8 + 52 * Math.pow(random.next(), 1.3));
    if (noise2(at * 0.03, d * 0.025 + drift, 506) < 0.46) return;

    const pick = random.next();

    if (Math.abs(d) < 11.5) {
      planter.plant(pick < 0.46 ? Plant.Thorn : pick < 0.72 ? Plant.Hazel : pick < 0.84 ? Plant.Sapling : Plant.DryBush, at, d, random.range(0.6, 1.1));

      return;
    }

    const kind = pick < 0.2 ? Plant.Thorn : pick < 0.36 ? Plant.Hazel : pick < 0.44 ? Plant.DryBush : pick < 0.62 ? Plant.OakAutumn : pick < 0.72 ? Plant.Aspen : pick < 0.84 ? Plant.FirYoung : pick < 0.95 ? Plant.HornbeamTall : Plant.Snag;
    planter.plant(kind, at, d, random.range(0.65, 1.15));
  });
};

const plantHeights = (planter: Planter, side: number, drift: number): void => {
  const { random, course } = planter;

  planter.scatter(0.5, (at, weights) => {
    if (random.next() > weights[Biome.Ridge]) return;

    const d = side * (7.8 + 52 * Math.pow(random.next(), 1.35));
    if (fbm2(at * 0.022, d * 0.03 + drift, 2, 507) < 0.46) return;

    const pick = random.next();
    const kind = pick < 0.42 ? Plant.Juniper : pick < 0.68 ? Plant.DryBush : pick < 0.88 ? Plant.Thorn : Plant.PineRidge;
    planter.plant(kind, at, d, random.range(0.5, 1.05), { lean: kind === Plant.PineRidge ? 0.16 : 0.08 });
  });

  planter.scatter(0.78, (at, weights) => {
    if (random.next() > weights[Biome.Gorge]) return;

    const drop = course.sideRise(at, side) < -4;
    const d = side * (drop ? 7.6 + 34 * Math.pow(random.next(), 1.6) : 8.2 + 50 * Math.pow(random.next(), 1.3));
    if (fbm2(at * 0.031, d * 0.04 + drift, 2, 508) < (drop ? 0.5 : 0.45)) return;

    const pick = random.next();
    const high = Math.abs(d) > 17;
    const kind = pick < 0.3 ? Plant.Thorn : pick < 0.5 ? Plant.DryBush : pick < 0.64 ? Plant.Juniper : pick < 0.74 ? Plant.Hazel : high && pick < 0.86 ? Plant.FirYoung : high ? Plant.OakAutumn : pick < 0.88 ? Plant.Sapling : Plant.PineRidge;
    planter.plant(kind, at, d, random.range(0.55, 1.05));
  });

  planter.scatter(1.05, (at, weights) => {
    const rocky = weights[Biome.Ridge] * 0.72 + weights[Biome.Gorge] + weights[Biome.Meadow] * 0.12;
    if (random.next() > rocky) return;

    const d = side * (6.9 + 42 * Math.pow(random.next(), 1.5));
    if (fbm2(at * 0.03 + 9, d * 0.05 + drift, 2, 510) < 0.47) return;

    const big = random.next();
    const scale = big > 0.93 ? random.range(0.9, 1.5) : big > 0.6 ? random.range(0.35, 0.75) : random.range(0.12, 0.32);
    if (Math.abs(d) < 8.5 && scale > 0.6) return;

    planter.rock(Math.floor(random.next() * ROCK_SHAPES) % ROCK_SHAPES, at, d, scale, { sink: scale * 0.32, lean: 0.2 });
  });

  let s = planter.start + random.range(0, 6);

  while (s < planter.end) {
    const weights = course.biomeAt(s, planter.weights);
    const steep = weights[Biome.Gorge] + weights[Biome.Ridge] * 0.45;
    const rises = course.sideRise(s, side) > 5 && course.sideSlope(s, side) > 0.42;

    if (rises && random.next() < steep && noise2(s * 0.024, side * 2.2 + drift, 511) > 0.4) {
      const scale = random.range(0.75, 1.35);
      const kind = ROCK_SHAPES + (Math.floor(random.next() * CLIFF_SHAPES) % CLIFF_SHAPES);
      planter.rock(kind, s, side * random.range(12.2, 16.5), scale, { yaw: planter.facing(s, side, 0.22), sink: 0.5, lean: 0.03 });
      if (random.next() < 0.5) planter.rock(kind, s + random.range(-3, 3), side * random.range(19, 27), scale * random.range(0.9, 1.5), { yaw: planter.facing(s, side, 0.3), sink: 0.6, lean: 0.03 });
    }

    s += random.range(4, 9);
  }
};

const lineRills = (planter: Planter): void => {
  const { random, course } = planter;

  for (let index = planter.start / STRIP_CHUNK; index < planter.end / STRIP_CHUNK; index++) {
    const rill = rillAt(course, index);
    if (!rill) continue;

    for (let d = 6.9; d < 25; d += random.range(0.35, 0.9)) {
      const bank = random.next() < 0.5 ? 1 : -1;
      const scale = random.range(0.16, 0.44) * (d > 9 ? 1.3 : 0.8);
      const out = rill.width * 0.5 + scale * random.range(0.35, 1);
      planter.rock(Math.floor(random.next() * ROCK_SHAPES) % ROCK_SHAPES, rill.path(d) + bank * out, rill.side * d, scale, { sink: scale * 0.35, lean: 0.25 });
    }
  }
};

export const plantChunk: Job<PlantParams, PlantData> = ({ course }, { index, density }) => {
  const start = index * PLANT_CHUNK;
  const planter = new Planter(course, start, start + PLANT_CHUNK);
  const drift = (course.seed % 977) * 1.37;

  for (const side of [1, -1]) {
    plantForest(planter, side, density, drift);
    plantVillage(planter, side, drift);
    plantMeadow(planter, side, drift);
    plantHeights(planter, side, drift);
  }

  lineRills(planter);

  const middle = course.frameAt(start + PLANT_CHUNK / 2);
  const plants = pack(planter.plants, middle.x, middle.z);
  const rocks = pack(planter.rocks, middle.x, middle.z);

  return {
    result: { originX: middle.x + course.origin.x, originZ: middle.z + course.origin.z, plants, rocks, obstacles: planter.obstacles },
    transfer: [plants, rocks].flatMap((placed) => [placed.kinds.buffer as ArrayBuffer, placed.data.buffer as ArrayBuffer]),
  };
};

interface Ring {
  from: number;
  to: number;
  cell: number;
  scale: number;
}

const RINGS: readonly Ring[] = [
  { from: WOOD_START, to: 210, cell: 7.5, scale: 1 },
  { from: 210, to: 460, cell: 11, scale: 1.12 },
  { from: 460, to: WOOD_REACH, cell: 17, scale: 1.34 },
];

export const woodChunk: Job<PlantParams, WoodData> = ({ course }, { index, density }) => {
  const start = index * WOOD_CHUNK;
  const end = start + WOOD_CHUNK;
  const land = new Land(course, start - 1300, end + 1300);
  const middle = course.frameAt(start + WOOD_CHUNK / 2);
  const { x: ox, z: oz } = course.origin;
  const at: Survey = { s: 0, d: 0, distance: 0 };
  const field: FieldInfo = { plough: 0, crop: 0 };
  const items: Item[] = [];
  const obstacles: Obstacle[] = [];
  const discs = propFootprints(course, Math.max(0, start - 40), end + 40).map((disc) => ({ x: disc.x - ox, z: disc.z - oz, radius: disc.radius }));

  for (const ring of RINGS) {
    const cell = ring.cell / Math.sqrt(lerp(0.7, 1, density));
    const wide = ring.to + WOOD_CHUNK;
    const x0 = Math.floor((middle.x + ox - wide) / cell);
    const x1 = Math.ceil((middle.x + ox + wide) / cell);
    const z0 = Math.floor((middle.z + oz - wide) / cell);
    const z1 = Math.ceil((middle.z + oz + wide) / cell);

    for (let cz = z0; cz <= z1; cz++) {
      for (let cx = x0; cx <= x1; cx++) {
        const random = new Random((Math.imul(cx, 73856093) ^ Math.imul(cz, 19349663) ^ Math.imul(course.seed + ring.to, 83492791)) >>> 0);
        random.next();
        const x = (cx + random.range(0.08, 0.92)) * cell - ox;
        const z = (cz + random.range(0.08, 0.92)) * cell - oz;
        const dx = x - middle.x;
        const dz = z - middle.z;
        if (dx * dx + dz * dz > wide * wide) continue;

        land.locate(x, z, at);
        const first = start === 0 && at.s <= 0;
        if (at.distance < ring.from || at.distance >= ring.to || (!first && (at.s < start || at.s >= end))) continue;

        land.survey(x, z, at);
        if (at.distance < WOOD_START - 1) continue;

        const y = at.distance < 150 ? drawnHeight(course, x, z, at.s, at.d) + 0.17 : land.height(x, z, at);
        const cover = land.cover(x, z, at, y);
        if (random.next() > cover * 1.02 + 0.012) continue;
        if (insideDisc(discs, x, z, 2)) continue;

        fieldAt(course, x, z, at, 0, field);
        if (field.plough + field.crop > 0.1) continue;

        const stand = noise2((x + ox) * 0.0095, (z + oz) * 0.0095, 531) + (noise2((x + ox) * 0.05, (z + oz) * 0.05, 532) - 0.5) * 0.4;
        const pick = random.next();
        let kind = pick < 0.94 ? Plant.HornbeamEdge : Plant.Snag;

        if (stand > 0.52) {
          kind = pick < 0.66 ? Plant.FirTall : pick < 0.88 ? Plant.FirYoung : Plant.Aspen;
        } else if (pick < 0.34) {
          kind = Plant.HornbeamTall;
        } else if (pick < 0.58) {
          kind = Plant.OakAutumn;
        } else if (pick < 0.78) {
          kind = Plant.Aspen;
        }

        const yaw = random.range(0, 6.283);
        const scale = random.range(0.78, 1.28) * ring.scale;
        items.push({ kind, x, y: y - 0.25, z, yaw, scale, leanX: 0, leanZ: 0, seed: random.next() });
        if (at.distance < WOOD_TOUCH) treeObstacles(kind, at.s, at.d, scale, obstacles);
      }
    }
  }

  items.sort((a, b) => (b.x - middle.x) ** 2 + (b.z - middle.z) ** 2 - (a.x - middle.x) ** 2 - (a.z - middle.z) ** 2);
  const trees = pack(items, middle.x, middle.z);

  return {
    result: { originX: middle.x + ox, originZ: middle.z + oz, trees, obstacles },
    transfer: [trees.kinds.buffer as ArrayBuffer, trees.data.buffer as ArrayBuffer],
  };
};

export interface ModelParams extends JobSpan {
  part: number;
  parts: number;
}

export interface ModelData {
  plants: { kind: number; mesh: FoliageMesh }[];
  cliffs: CliffMesh[];
}

export const plantModels: Job<ModelParams, ModelData> = (_context, { part, parts }) => {
  const plants = SPECIES.map((spec, kind) => ({ spec, kind }))
    .filter(({ kind }) => kind % parts === part)
    .map(({ spec, kind }) => ({ kind, mesh: buildPlant(spec) }));
  const cliffs = part === 0 ? Array.from({ length: CLIFF_SHAPES }, (_, i) => buildCliff(i + 1)) : [];
  const transfer = [
    ...plants.flatMap(({ mesh }) => [mesh.position, mesh.pivot, mesh.normal, mesh.uv, mesh.data, mesh.index]),
    ...cliffs.flatMap((cliff) => [cliff.position, cliff.normal, cliff.uv, cliff.index]),
  ].map((array) => array.buffer as ArrayBuffer);

  return { result: { plants, cliffs }, transfer };
};

export const vegetationJobs = { plantChunk, woodChunk, plantModels };
