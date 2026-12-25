import { ClampToEdgeWrapping, DataArrayTexture, DataTexture, FloatType, LinearFilter, NearestFilter, RGBAFormat, UnsignedByteType } from 'three';
import { SurfaceKind, type SurfaceSample } from '../core/types';
import { Random, clamp, fbm2, hash2, lerp, noise2, saturate, smoothstep } from '../core/math';
import { type Course, type CourseFrame, ROAD } from './course';
import { BIOMES } from './coursePlan';

interface Patch {
  s: number;
  length: number;
  d: number;
  width: number;
  tone: number;
  sunk: number;
}

interface Skid {
  from: number;
  to: number;
  side: number;
  force: number;
}

export interface Seam {
  s: number;
  height: number;
}

export interface RoadLayer {
  data: Uint8Array;
  seams: Seam[];
  patches: Patch[];
}

export interface Trail {
  shift: number;
  width: number;
  polish: number;
}

export const ROAD_MAP = {
  width: 2048,
  cross: 96,
  height: 100,
  span: 500,
  margin: 6,
  texel: 0.25,
  halfWidth: 9,
  layers: 8,
  period: 16000,
};

export const TRACK = {
  gauge: 0.72,
  shift: 0.4,
  narrow: 0.1,
  wide: 0.3,
};

const SEAM_WIDTH = 4000;
const SEAM_ROWS = 4;
export const SEAM_PAGE = SEAM_ROWS;
const SEAM_TEXEL = 0.25;
const PATCH_REACH = 3;
const PATCH_LIP = 0.0035;
const MARK_SPACING = 1000;
const MARK_CLEAR = 16;

const RESURFACED = [1, 0.34, 0.42, 0.3, 0.5];
const LEAFY = [0.1, 1, 0.12, 0, 0.16];
const MUDDY = [0.24, 1, 0.5, 0.22, 0.72];
const COARSE = [0.08, 0.2, 0.36, 1, 0.66];
const CRUMBLED = [0.2, 0.42, 0.42, 1, 0.8];
const CRACKED = [0.42, 0.34, 0.46, 1, 0.74];
const DAMMED = [0.1, 0.3, 0.1, 0.34, 1];

const character = (weights: readonly number[], biome: Float32Array): number => {
  let sum = 0;
  let total = 0;

  for (let i = 0; i < BIOMES; i++) {
    sum += weights[i] * biome[i];
    total += biome[i];
  }

  return total > 0 ? sum / total : 0;
};

export const trailAt = (course: Course, s: number, side: number, frame?: CourseFrame): Trail => {
  const bend = (course.frameAt(Math.max(0, s - 9), frame).kappa + course.frameAt(Math.max(0, s), frame).kappa + course.frameAt(s + 9, frame).kappa) / 3;
  const lane = side > 0 ? 40 : 0;
  const wander = (noise2(s * 0.0125, 1.7 + lane, 211) - 0.5) * 0.24 + (noise2(s * 0.041, 5.1 + lane, 212) - 0.5) * 0.08;
  const width = 0.17 + (noise2(s * 0.0165, 2.9 + lane, 213) - 0.5) * 0.12 + saturate(Math.abs(bend) * 90) * 0.035;
  const polish = saturate(0.7 + (noise2(s * 0.0072, 7.3 + lane, 214) - 0.5) * 0.9 + (noise2(s * 0.027, 3.3 + lane, 215) - 0.5) * 0.35);

  return { shift: clamp(wander + clamp(bend * 24, -0.22, 0.22), -0.38, 0.38), width: clamp(width, 0.11, 0.28), polish: lerp(0.28, 1, polish) };
};

const seamsOf = (layer: number): Seam[] => {
  const random = new Random(4107 + layer * 7919);
  const to = (layer + 1) * ROAD_MAP.span;
  const seams: Seam[] = [];
  let s = layer * ROAD_MAP.span + random.range(4, 16);

  while (s < to - 4) {
    seams.push({ s, height: random.range(0.004, 0.014) });
    s += random.range(13, 38);
  }

  return seams;
};

const lettered = (from: number, to: number): boolean => {
  const mark = ROAD.start + Math.round(((from + to) / 2 - ROAD.start) / MARK_SPACING) * MARK_SPACING;

  return to > mark - 4 && from < mark + MARK_CLEAR;
};

const patchesOf = (course: Course, layer: number): Patch[] => {
  const random = new Random(9241 + layer * 6151);
  const to = (layer + 1) * ROAD_MAP.span;
  const biome = new Float32Array(BIOMES);
  const patches: Patch[] = [];
  let s = layer * ROAD_MAP.span + random.range(6, 26);

  while (s < to - 16) {
    const busy = character(RESURFACED, course.biomeAt(s, biome));
    const trench = random.next() < 0.3 + busy * 0.18;
    const length = trench ? random.range(0.7, 1.35) : random.range(1.8, 4 + busy * 6);
    const side = random.next() < 0.5 ? -1 : 1;
    const width = trench ? random.range(2.2, 3.15) : random.range(0.8, 1.9);
    const d = trench ? side * (width / 2 + random.range(0.05, 0.16)) : side * random.range(width / 2 + 0.12, 3.05 - width / 2);
    const patch = { s: s + length / 2, length, d, width, tone: random.range(0.25, 1), sunk: random.range(-0.16, 0.2) };
    if (!lettered(s, s + length)) patches.push(patch);

    s += length + random.range(lerp(26, 5, busy), lerp(120, 34, busy));
  }

  return patches;
};

const skidsOf = (course: Course, from: number, to: number): Skid[] => {
  const skids: Skid[] = [];

  for (const { start, end, radius } of course.curves) {
    if (end < from - 80 || start > to + 80 || radius > 105) continue;

    const chance = hash2(Math.round(start), 5, 401);
    const back = hash2(Math.round(end), 9, 402);
    const force = saturate((112 - radius) / 46);
    if (chance > 0.42) skids.push({ from: start - 10 - chance * 26, to: start + 4 + chance * 8, side: -1, force: force * (0.45 + chance * 0.5) });
    if (back > 0.5) skids.push({ from: end + 10 + back * 24, to: end - 3 - back * 8, side: 1, force: force * (0.4 + back * 0.5) });
  }

  for (const bay of course.bays) {
    skids.push({ from: bay.start - 31, to: bay.start - 9, side: -1, force: 0.72 });
    skids.push({ from: bay.shelterStart - 17, to: bay.shelterStart - 5, side: -1, force: 0.4 });
  }

  return skids;
};

const brakingAt = (skids: readonly Skid[], s: number, side: number): number => {
  let sum = 0;

  for (const skid of skids) {
    if (skid.side !== side) continue;

    const t = (s - skid.from) / (skid.to - skid.from);
    if (t <= 0 || t >= 1) continue;

    sum = Math.max(sum, skid.force * smoothstep(0, 0.45, t) * (1 - smoothstep(0.94, 1, t)));
  }

  return sum;
};

const bytes = (value: number): number => Math.round(saturate(value) * 255);

export const bakeRoadLayer = (course: Course, layer: number): RoadLayer => {
  const { width, height, cross, span, margin, texel, halfWidth } = ROAD_MAP;
  const seams = seamsOf(layer);
  const patches = patchesOf(course, layer);
  const data = new Uint8Array(width * height * 4);
  const origin = layer * span - margin;
  const skids = skidsOf(course, origin, origin + span + margin * 2);
  const frame = course.frameAt(Math.max(0, origin));
  const biome = new Float32Array(BIOMES);

  for (let ix = 0; ix < width; ix++) {
    const s = origin + (ix + 0.5) * texel;
    const { bank } = course.frameAt(Math.max(0, s), frame);
    const damaged = noise2(s * 0.011, 3.7, 61);
    course.biomeAt(Math.max(0, s), biome);
    const mud = character(MUDDY, biome);
    const worn = character(COARSE, biome);
    const dam = character(DAMMED, biome) * smoothstep(0.3, 0.62, noise2(s * 0.043, 5.7, 74));
    const right = trailAt(course, s, -1, frame);
    const left = trailAt(course, s, 1, frame);
    const spill = smoothstep(0.42, 0.68, noise2(s * 0.031, 4.6, 71));
    const verge = course.pavedRight(Math.max(0, s)) - ROAD.halfPaved;

    const write = (row: number, r: number, g: number, b: number, a: number): void => {
      const at = (row * width + ix) * 4;
      data[at] = bytes(r);
      data[at + 1] = bytes(g);
      data[at + 2] = bytes(b);
      data[at + 3] = bytes(a);
    };

    const inscribe = (row: number, trail: Trail, side: number): void => {
      write(row, trail.shift / (2 * TRACK.shift) + 0.5, (trail.width - TRACK.narrow) / (TRACK.wide - TRACK.narrow), trail.polish, brakingAt(skids, s, side));
    };

    inscribe(cross, right, -1);
    inscribe(cross + 1, left, 1);
    write(cross + 2, character(LEAFY, biome) * (0.35 + 0.65 * noise2(s * 0.06, 8.2, 72)), worn, character(CRUMBLED, biome), character(CRACKED, biome));

    for (let iy = 0; iy < cross; iy++) {
      const d = (((iy + 0.5) / cross) * 2 - 1) * halfWidth;
      const trail = d < 0 ? right : left;
      const lane = Math.abs(d - (Math.sign(d) * ROAD.laneWidth) / 2 - trail.shift);
      const rut = d < -3.7 ? 0 : Math.exp(-(((lane - TRACK.gauge) / (trail.width * 1.35)) ** 2)) * trail.polish;
      const lowSide = saturate((-bank * d * 18 - 0.6) * 1.1) * saturate((Math.abs(d) - 1.8) / 1.6);
      const edge = smoothstep(2.6, 3.5, Math.abs(d));
      const broad = fbm2(s * 0.085, d * 0.42, 3, 5);
      const local = fbm2(s * 0.36, d * 0.85, 2, 9);
      const bay = d < -4 ? 0.12 : 0;

      const ponded = dam * smoothstep(1.25, 2.7, Math.abs(d)) * 0.28;
      const basin = (broad - 0.36) * 1.45 + (local - 0.5) * 0.5 + rut * 0.19 + edge * 0.12 + lowSide * 0.22 + ponded - bay;
      const wear = 0.32 + (fbm2(s * 0.05, d * 0.5, 3, 13) - 0.5) * 1.3 + rut * 0.2 + worn * 0.22;
      const chips = fbm2(s * 1.9, d * 4.1, 2, 19);
      const gap = smoothstep(0.7, 0.8, fbm2(s * 0.19, Math.round(d / 3.2) * 5.3, 2, 27));
      const paint = 1.06 - damaged * 0.2 - smoothstep(0.5, 0.82, chips) * (0.12 + damaged * 0.5) - gap * 0.6;
      const outward = Math.abs(d) - (d < 0 ? verge : 0);
      const reach = smoothstep(3.55 - (0.5 + 1.9 * spill * noise2(s * 0.12, 6.1 + Math.sign(d) * 3, 73)), 3.7, outward);
      const silt = mud * (reach * (0.55 + 0.45 * local) + lowSide * 0.5 + spill * 0.4 * smoothstep(0.42, 0.7, broad)) * (1 - rut * 0.8);

      const at = (iy * width + ix) * 4;
      data[at] = bytes(basin);
      data[at + 1] = bytes(silt);
      data[at + 2] = bytes(wear);
      data[at + 3] = bytes(paint);
    }
  }

  for (const patch of patches) {
    const x0 = Math.max(0, Math.floor((patch.s - patch.length / 2 - origin) / texel));
    const x1 = Math.min(width, Math.ceil((patch.s + patch.length / 2 - origin) / texel));

    for (let ix = x0; ix < x1; ix++) {
      for (let iy = 0; iy < cross; iy++) {
        const d = (((iy + 0.5) / cross) * 2 - 1) * halfWidth;
        if (Math.abs(d - patch.d) > patch.width / 2) continue;

        const at = (iy * width + ix) * 4;
        data[at] = bytes(data[at] / 255 + patch.sunk);
        data[at + 1] *= 0.55;
        data[at + 2] *= 0.6;
      }
    }
  }

  return { data, seams, patches };
};

export class RoadMap {
  readonly texture: DataArrayTexture;
  readonly seamTexture: DataTexture;

  private readonly bytes = ROAD_MAP.width * ROAD_MAP.height * 4;
  private readonly data = new Uint8Array(this.bytes * ROAD_MAP.layers);
  private readonly seamData = new Float32Array(SEAM_WIDTH * SEAM_ROWS * 2 * 4);
  private readonly held = new Int32Array(ROAD_MAP.layers).fill(-1);
  private readonly seams: Seam[][] = Array.from({ length: ROAD_MAP.layers }, () => []);
  private readonly patches: Patch[][] = Array.from({ length: ROAD_MAP.layers }, () => []);

  constructor(private readonly course: Course) {
    this.texture = new DataArrayTexture(this.data, ROAD_MAP.width, ROAD_MAP.height, ROAD_MAP.layers);
    this.texture.format = RGBAFormat;
    this.texture.type = UnsignedByteType;
    this.texture.minFilter = LinearFilter;
    this.texture.magFilter = LinearFilter;
    this.texture.wrapS = ClampToEdgeWrapping;
    this.texture.wrapT = ClampToEdgeWrapping;
    this.texture.needsUpdate = true;

    this.seamTexture = new DataTexture(this.seamData, SEAM_WIDTH, SEAM_ROWS * 2, RGBAFormat, FloatType);
    this.seamTexture.minFilter = NearestFilter;
    this.seamTexture.magFilter = NearestFilter;
    this.seamTexture.needsUpdate = true;
  }

  holds(layer: number): boolean {
    return this.held[layer % ROAD_MAP.layers] === layer;
  }

  place(layer: number, baked: RoadLayer): void {
    const slot = layer % ROAD_MAP.layers;
    this.data.set(baked.data, slot * this.bytes);
    this.seams[slot] = baked.seams;
    this.patches[slot] = baked.patches;
    this.held[slot] = layer;
    this.writeSeams(layer, baked.seams);
    this.writePatches(layer, baked.patches);
    this.texture.addLayerUpdate(slot);
    this.texture.needsUpdate = true;
    this.seamTexture.needsUpdate = true;
  }

  forget(): void {
    this.held.fill(-1);
  }

  private writeSeams(layer: number, seams: Seam[]): void {
    const count = ROAD_MAP.span / SEAM_TEXEL;
    const total = SEAM_WIDTH * SEAM_ROWS;
    let next = 0;

    for (let i = 0; i < count; i++) {
      const s = layer * ROAD_MAP.span + i * SEAM_TEXEL;

      while (next < seams.length - 1 && Math.abs(seams[next + 1].s - s) < Math.abs(seams[next].s - s)) {
        next++;
      }

      const at = ((Math.round(s / SEAM_TEXEL) % total) + total) % total;
      this.seamData[at * 4] = s - seams[next].s;
      this.seamData[at * 4 + 1] = (layer * 37 + next) % 997;
      this.seamData[at * 4 + 2] = seams[next].height;
    }
  }

  private writePatches(layer: number, patches: Patch[]): void {
    const count = ROAD_MAP.span / SEAM_TEXEL;
    const total = SEAM_WIDTH * SEAM_ROWS;
    const gap = (index: number, s: number): number => Math.abs(patches[index].s - s) - patches[index].length / 2;
    let next = 0;

    for (let i = 0; i < count; i++) {
      const s = layer * ROAD_MAP.span + i * SEAM_TEXEL;

      while (next < patches.length - 1 && gap(next + 1, s) < gap(next, s)) {
        next++;
      }

      const at = ((((Math.round(s / SEAM_TEXEL) % total) + total) % total) + total) * 4;
      const patch = patches[next];

      if (!patch || gap(next, s) > PATCH_REACH) {
        this.seamData.set([1e3, 0, 0, 0], at);
        continue;
      }

      this.seamData.set([s - patch.s, patch.length / 2, patch.d, patch.width / 2 + Math.round(patch.tone * 63) * 8], at);
    }
  }

  private layerAt(s: number): number {
    const layer = Math.max(0, Math.floor(s / ROAD_MAP.span));

    if (!this.holds(layer)) this.place(layer, bakeRoadLayer(this.course, layer));

    return layer;
  }

  private channel(s: number, d: number, channel: number): number {
    const { width, cross, span, margin, texel, halfWidth } = ROAD_MAP;
    const layer = this.layerAt(s);
    const fx = clamp((s - layer * span + margin) / texel - 0.5, 0, width - 1.001);
    const fy = clamp(((d / halfWidth + 1) / 2) * cross - 0.5, 0, cross - 1.001);
    const ix = Math.floor(fx);
    const iy = Math.floor(fy);
    const at = (layer % ROAD_MAP.layers) * this.bytes + (iy * width + ix) * 4 + channel;
    const row = width * 4;

    return lerp(lerp(this.data[at], this.data[at + 4], fx - ix), lerp(this.data[at + row], this.data[at + row + 4], fx - ix), fy - iy) / 255;
  }

  basinAt(s: number, d: number): number {
    return this.channel(s, d, 0);
  }

  waterAt(s: number, d: number, film: number): number {
    const threshold = 0.9 - 0.42 * film;

    return smoothstep(threshold, threshold + 0.24, this.channel(s, d, 0));
  }

  private lipAt(s: number, d: number): number {
    let lip = 0;

    for (const patch of this.patches[this.layerAt(s) % ROAD_MAP.layers]) {
      const past = Math.abs(s - patch.s) - patch.length / 2;
      if (past > 0.4 || Math.abs(d - patch.d) > patch.width / 2 + 0.03) continue;

      lip = Math.max(lip, PATCH_LIP * Math.exp(-((past / 0.07) ** 2)));
    }

    return lip;
  }

  bumpAt(s: number, d: number): number {
    const swell = this.lipAt(s, d) + (noise2(s * 0.42, d * 0.8, 83) - 0.5) * 0.014 + (noise2(s * 1.7, d * 1.3, 87) - 0.5) * 0.004;
    const seams = this.seams[this.layerAt(s) % ROAD_MAP.layers];
    let low = 0;
    let high = seams.length - 1;

    if (high < 0) return swell;

    while (low < high) {
      const middle = (low + high) >> 1;

      if (seams[middle].s < s - 0.2) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }

    const across = (s - seams[low].s) / 0.09;

    return swell + seams[low].height * Math.exp(-across * across);
  }

  sample(s: number, d: number, film: number, out: SurfaceSample): SurfaceSample {
    const event = this.course.eventAt(s);
    if (!event) return this.sampleRoad(s, d, film, out);

    const detour = this.course.detourAt(s);
    const cover = detour ? detour.coverAt(s, d) : 0;

    if (cover > 0.5) {
      this.sampleSideRoad(s, d, film, detour!.wearAt(s), out);
    } else {
      this.sampleRoad(s, d, film, out);
    }

    const depth = event.flood ? event.flood.depthAt(s, d) : 0;
    if (depth > 0) this.soak(s, d, depth, out);

    return out;
  }

  private sampleSideRoad(s: number, d: number, film: number, wear: number, out: SurfaceSample): void {
    const concrete = saturate(wear);
    const gravel = saturate(wear - 1);
    const paved = 1 - gravel;
    const hollow = smoothstep(0.66 - 0.2 * film, 0.86, fbm2(s * 0.11, d * 0.4, 2, 95));
    const joint = Math.abs(((s + 2.5) % 5) - 2.5) / 0.1;
    const ripple = (noise2(s * 1.9, d * 1.9, 97) - 0.5) * lerp(0.008, 0.026, gravel) + (noise2(s * 0.6, d * 0.6, 99) - 0.5) * lerp(0.014, 0.032, gravel);
    out.kind = gravel > 0.5 ? SurfaceKind.Gravel : SurfaceKind.Asphalt;
    out.gravel = lerp(0.1 + 0.16 * concrete, 0.8, gravel);
    out.water = lerp(hollow, film * 0.25 + hollow * 0.4, gravel);
    out.roughness = lerp(0.3 + 0.2 * concrete, 0.72, gravel);
    out.grass = 0;
    out.dust = 0;
    out.drag = 0;
    out.packed = 0;
    out.bump = ripple + 0.009 * concrete * paved * Math.exp(-joint * joint);
    out.grip = lerp(0.93 - 0.06 * concrete - 0.2 * film - 0.14 * out.water, 0.6 - 0.06 * film, gravel);
  }

  private soak(s: number, d: number, depth: number, out: SurfaceSample): void {
    const under = smoothstep(0.004, 0.03, depth);
    out.water = Math.max(out.water, under);
    out.drag += depth * 17;
    out.grip *= 1 - 0.26 * smoothstep(0.03, 0.15, depth);
    out.bump += (noise2(s * 1.4, d * 1.4, 101) - 0.5) * depth * 0.16;
  }

  private sampleRoad(s: number, d: number, film: number, out: SurfaceSample): SurfaceSample {
    const a = Math.abs(d);
    const paved = d >= 0 ? this.course.pavedLeft() : this.course.pavedRight(s);
    const beyond = a - paved;
    const bay = paved - ROAD.halfPaved;

    if (beyond <= 0) {
      const loose = smoothstep(-0.28, 0, beyond) * 0.55;
      out.kind = SurfaceKind.Asphalt;
      out.gravel = loose;
      out.water = this.waterAt(s, d, film);
      out.roughness = 0.12 + this.channel(s, d, 2) * 0.2;
      out.bump = this.bumpAt(s, d);
      out.grass = 0;
      out.dust = 0;
      out.drag = 0;
      out.grip = (0.98 - 0.2 * film - 0.2 * out.water) * (1 - 0.35 * loose);

      return out;
    }

    const onGravel = a < ROAD.shoulderEnd + bay + 0.35;
    out.kind = onGravel ? SurfaceKind.Gravel : SurfaceKind.Grass;
    out.gravel = onGravel ? 1 : 0.15;
    out.water = onGravel ? film * 0.25 : film * 0.4;
    out.roughness = onGravel ? 0.75 : 1;
    out.grass = onGravel ? 0 : 1;
    out.dust = 0;
    out.drag = 0;
    out.bump = (noise2(s * 2.6, d * 2.6, 91) - 0.5) * (onGravel ? 0.028 : 0.05) + (noise2(s * 0.7, d * 0.7, 93) - 0.5) * (onGravel ? 0.03 : 0.09);
    out.grip = onGravel ? 0.56 - 0.06 * film : 0.44 - 0.08 * film;

    return out;
  }
}
