import { Vector3 } from 'three';
import { clamp, fbm2, lerp, saturate, smoothstep, wrapAngle } from '../core/math';
import type { RideState } from '../core/types';
import { type Bay, BIOMES, type Biome, CoursePlan, type CurveInfo, type KnotTrack } from './coursePlan';
import { EventPlan } from './events/EventPlan';
import type { DetourPath } from './events/DetourPath';
import type { RoadEvent } from './events/types';
import { bankOf, landHeight, pavementHeight, sideHeight } from './profile';
import type { Route } from './route';

export { Biome, type Bay, type CurveInfo } from './coursePlan';

export interface CourseFrame {
  s: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  kappa: number;
  grade: number;
  bank: number;
}

export interface CoursePoint {
  s: number;
  d: number;
}

export const ROAD = {
  laneWidth: 3.2,
  halfLine: 3.2,
  halfPaved: 3.62,
  shoulderEnd: 4.75,
  ditchEnd: 6.4,
  markWidth: 0.12,
  start: 60,
  shelterStart: 3592,
  shelterEnd: 3616,
  bayStart: 3556,
  bayEnd: 3660,
  bayOuter: -8.6,
  bayInner: -4.2,
};

export const REBASE_STEP = 1024;

const NO_EVENTS: readonly RoadEvent[] = [];
const LANE = -ROAD.laneWidth / 2;
const EVENT_MARGIN = 30;
const NARROW_ISLAND = 7;
const FINE = 8;
const CAPACITY = 8192;
const MASK = CAPACITY - 1;
const KEEP_BEHIND = 900;
const GRID_CELL = 4;
const TILE_CELLS = 32;
const TILE_SIZE = GRID_CELL * TILE_CELLS;
const GRID_REACH = 180;
const GRID_SPACING = 6;

export const createFrame = (): CourseFrame => ({ s: 0, x: 0, y: 0, z: 0, yaw: 0, kappa: 0, grade: 0, bank: 0 });

export class Course implements Route {
  readonly open = false;
  readonly origin = { x: 0, z: 0 };
  seed: number;
  trial = 0;

  private plan: CoursePlan;
  private happenings: EventPlan | null = null;
  private readonly px = new Float64Array(CAPACITY);
  private readonly py = new Float64Array(CAPACITY);
  private readonly pz = new Float64Array(CAPACITY);
  private readonly heading = new Float64Array(CAPACITY);
  private readonly curvature = new Float64Array(CAPACITY);
  private readonly slope = new Float64Array(CAPACITY);
  private first = 0;
  private next = 0;
  private penX = 0;
  private penY = 0;
  private penZ = 0;
  private penYaw = 0;

  private readonly tiles = new Map<string, Float32Array>();
  private readonly frame = createFrame();
  private readonly probe = createFrame();
  private readonly point: CoursePoint = { s: 0, d: 0 };
  private quietFrom = Infinity;
  private quietTo = -Infinity;
  private near: RoadEvent | null = null;

  constructor(seed = 1, trial = 0) {
    this.seed = seed;
    this.trial = trial;
    this.plan = new CoursePlan(seed);
    this.happenings = trial === 0 ? null : new EventPlan(trial);
    this.extend(1400);
  }

  reset(seed = this.seed, trial = this.trial): void {
    this.seed = seed;
    this.trial = trial;
    this.plan = new CoursePlan(seed);
    this.happenings = trial === 0 ? null : new EventPlan(trial);
    this.first = 0;
    this.next = 0;
    this.penX = 0;
    this.penY = 0;
    this.penZ = 0;
    this.penYaw = 0;
    this.origin.x = 0;
    this.origin.z = 0;
    this.quietFrom = Infinity;
    this.quietTo = -Infinity;
    this.near = null;
    this.tiles.clear();
    this.extend(1400);
  }

  get length(): number {
    return Infinity;
  }

  get curves(): readonly CurveInfo[] {
    return this.plan.curves;
  }

  get bays(): readonly Bay[] {
    return this.plan.bays;
  }

  get events(): readonly RoadEvent[] {
    return this.happenings?.events ?? NO_EVENTS;
  }

  eventAt(s: number): RoadEvent | null {
    if (!this.happenings) return null;
    if (s >= this.quietFrom && s <= this.quietTo) return this.near;

    this.quietFrom = -Infinity;
    this.quietTo = Infinity;
    this.near = null;

    for (const event of this.happenings.events) {
      const from = event.from - EVENT_MARGIN;
      const to = event.to + EVENT_MARGIN;

      if (s >= from && s <= to) {
        this.near = event;
        this.quietFrom = Math.max(this.quietFrom, from);
        this.quietTo = Math.min(this.quietTo, to);
      } else if (to < s) {
        this.quietFrom = Math.max(this.quietFrom, to);
      } else {
        this.quietTo = Math.min(this.quietTo, from);
      }
    }

    return this.near;
  }

  viewGap(s: number, d: number, reach: number): number {
    let gap = Infinity;

    for (const { views } of this.events) {
      for (const view of views) {
        if (s > view.from && s < view.to) gap = Math.min(gap, view.gapAt(s, d, reach));
      }
    }

    return gap;
  }

  detourAt(s: number): DetourPath | null {
    const detour = this.eventAt(s)?.detour as DetourPath | null | undefined;

    return detour?.holds(s) ? detour : null;
  }

  reserved(s: number, d: number, margin = 0): boolean {
    const event = this.eventAt(s);
    if (!event) return false;

    for (const zone of event.zones) {
      if (s > zone.from - margin && s < zone.to + margin && d > zone.low - margin && d < zone.high + margin) return true;
    }

    const detour = this.detourAt(s);
    if (!detour || detour.openAt(s) <= 0) return false;

    const a = d * detour.side;
    const inner = detour.innerAt(s);
    const low = inner - ROAD.halfPaved < NARROW_ISLAND ? ROAD.halfPaved : inner;

    return a > low - margin && a < detour.outerAt(s) + margin;
  }

  get windowStart(): number {
    return this.first;
  }

  get windowEnd(): number {
    return this.next - 1;
  }

  ensure(from: number, to: number): void {
    if (from < this.first && this.first > 0) this.reset(this.seed);
    if (to > this.next - 2) this.extend(to);
  }

  private extend(to: number): void {
    const last = Math.ceil(to) + 4;
    this.plan.extend(last + 400);

    if (this.happenings) {
      this.happenings.extend(this.plan, last);
      this.quietFrom = Infinity;
      this.quietTo = -Infinity;
    }

    const { kappa, grade } = this.plan;
    const h = 1 / FINE;

    while (this.next <= last) {
      const s = this.next;
      const i = s & MASK;
      this.px[i] = this.penX;
      this.py[i] = this.penY;
      this.pz[i] = this.penZ;
      this.heading[i] = this.penYaw;
      this.curvature[i] = kappa.sample(s);
      this.slope[i] = grade.sample(s);

      for (let k = 0; k < FINE; k++) {
        const middle = s + (k + 0.5) * h;
        const bend = kappa.sample(middle);
        const aim = this.penYaw + bend * h * 0.5;
        this.penX -= Math.sin(aim) * h;
        this.penZ -= Math.cos(aim) * h;
        this.penYaw += bend * h;
        this.penY += grade.sample(middle) * h;
      }

      this.next++;
    }

    const oldest = this.next - CAPACITY + 8;

    if (oldest > this.first) {
      this.first = oldest;
      this.plan.drop(this.first - 60);
      this.happenings?.drop(this.first);
      this.pruneTiles();
    }
  }

  shift(dx: number, _dy: number, dz: number): void {
    for (let i = 0; i < CAPACITY; i++) {
      this.px[i] += dx;
      this.pz[i] += dz;
    }

    this.penX += dx;
    this.penZ += dz;
    this.origin.x -= dx;
    this.origin.z -= dz;
  }

  private pruneTiles(): void {
    if (this.tiles.size < 420) return;

    let surplus = this.tiles.size - 260;

    for (const key of this.tiles.keys()) {
      this.tiles.delete(key);
      surplus--;
      if (surplus <= 0) break;
    }
  }

  frameAt(s: number, out: CourseFrame = createFrame()): CourseFrame {
    const position = clamp(s, this.first, this.next - 2);
    const base = Math.floor(position);
    const t = position - base;
    const i = base & MASK;
    const j = (base + 1) & MASK;

    const yaw0 = this.heading[i];
    const yaw1 = this.heading[j];
    const u = 1 - t;
    const h00 = (1 + 2 * t) * u * u;
    const h10 = t * u * u;
    const h01 = t * t * (3 - 2 * t);
    const h11 = t * t * (t - 1);

    out.s = s;
    out.x = h00 * this.px[i] - h10 * Math.sin(yaw0) + h01 * this.px[j] - h11 * Math.sin(yaw1);
    out.z = h00 * this.pz[i] - h10 * Math.cos(yaw0) + h01 * this.pz[j] - h11 * Math.cos(yaw1);
    out.y = h00 * this.py[i] + h10 * this.slope[i] + h01 * this.py[j] + h11 * this.slope[j];
    out.yaw = lerp(yaw0, yaw1, t);
    out.kappa = lerp(this.curvature[i], this.curvature[j], t);
    out.grade = lerp(this.slope[i], this.slope[j], t);
    out.bank = bankOf(out.kappa);

    return out;
  }

  project(x: number, z: number, hint?: number, out: CoursePoint = { s: 0, d: 0 }): CoursePoint {
    const low = this.first;
    const high = this.next - 2;
    let best = low;
    let bestDistance = Infinity;
    let from = low;
    let to = high;
    let stride = 1;

    if (hint === undefined) {
      stride = 7;
    } else {
      const center = clamp(Math.round(hint), low, high);
      from = Math.max(low, center - 40);
      to = Math.min(high, center + 40);
    }

    for (let pass = 0; pass < 2; pass++) {
      for (let k = from; k <= to; k += stride) {
        const i = k & MASK;
        const dx = x - this.px[i];
        const dz = z - this.pz[i];
        const distance = dx * dx + dz * dz;

        if (distance < bestDistance) {
          bestDistance = distance;
          best = k;
        }
      }

      if (stride === 1) break;

      stride = 1;
      from = Math.max(low, best - 8);
      to = Math.min(high, best + 8);
    }

    const frame = this.probe;
    let s = best;

    for (let i = 0; i < 3; i++) {
      this.frameAt(s, frame);
      const dx = x - frame.x;
      const dz = z - frame.z;
      const along = -dx * Math.sin(frame.yaw) - dz * Math.cos(frame.yaw);
      const lateral = -dx * Math.cos(frame.yaw) + dz * Math.sin(frame.yaw);
      s = clamp(s + along / Math.max(0.35, 1 - lateral * frame.kappa), low, high);
    }

    this.frameAt(s, frame);
    out.s = s;
    out.d = -(x - frame.x) * Math.cos(frame.yaw) + (z - frame.z) * Math.sin(frame.yaw);

    return out;
  }

  bayAt(s: number): Bay | null {
    for (const bay of this.plan.bays) {
      if (s > bay.start - 260 && s < bay.end + 120) return bay;
    }

    return null;
  }

  nearestBay(s: number): Bay {
    const { bays } = this.plan;
    let best = bays[0];

    for (const bay of bays) {
      if (Math.abs(bay.shelterStart - s) < Math.abs(best.shelterStart - s)) best = bay;
    }

    return best;
  }

  pavedRight(s: number): number {
    for (const bay of this.plan.bays) {
      if (s > bay.start && s < bay.end) {
        const widened = smoothstep(bay.start, bay.start + 26, s) * (1 - smoothstep(bay.end - 26, bay.end, s));

        return ROAD.halfPaved + (-ROAD.bayOuter - ROAD.halfPaved) * widened;
      }
    }

    return ROAD.halfPaved;
  }

  pavedLeft(): number {
    return ROAD.halfPaved;
  }

  offRoad(s: number, d: number): number {
    const stray = smoothstep(0, 1.1, Math.abs(d) - (d >= 0 ? this.pavedLeft() : this.pavedRight(s)));
    if (stray === 0) return stray;

    const detour = this.detourAt(s);

    return detour ? stray * (1 - smoothstep(0.2, 0.9, detour.coverAt(s, d))) : stray;
  }

  sideSlope(s: number, side: number): number {
    return (side > 0 ? this.plan.slopeLeft : this.plan.slopeRight).sample(s);
  }

  sideRise(s: number, side: number): number {
    return (side > 0 ? this.plan.riseLeft : this.plan.riseRight).sample(s);
  }

  crossHeight(s: number, d: number, frame: CourseFrame = this.frameAt(s, this.frame)): number {
    const natural = this.naturalHeight(s, d, frame);
    const detour = this.detourAt(s);

    return detour ? this.carved(detour, s, d, natural, frame) : natural;
  }

  private carved(detour: DetourPath, s: number, d: number, natural: number, frame: CourseFrame): number {
    const edge = ROAD.halfPaved * detour.side;

    return detour.carve(s, d, natural, frame.y, frame.y + pavementHeight(frame.bank, edge));
  }

  private naturalHeight(s: number, d: number, frame: CourseFrame): number {
    const side = d >= 0 ? 1 : -1;
    const paved = side > 0 ? ROAD.halfPaved : this.pavedRight(s);

    if (Math.abs(d) <= paved) return frame.y + pavementHeight(frame.bank, Math.min(Math.abs(d), paved) * side);

    return landHeight(frame.y, frame.bank, s, d, paved, this.plan, side);
  }

  private buildTile(tx: number, tz: number): Float32Array {
    const edge = TILE_CELLS + 1;
    const tile = new Float32Array(edge * edge);
    const x0 = tx * TILE_SIZE - this.origin.x;
    const z0 = tz * TILE_SIZE - this.origin.z;
    const centerX = x0 + TILE_SIZE / 2;
    const centerZ = z0 + TILE_SIZE / 2;
    const limit = (GRID_REACH + TILE_SIZE * 0.71) ** 2;
    const near: number[] = [];

    for (let s = Math.ceil(this.first / GRID_SPACING) * GRID_SPACING; s < this.next; s += GRID_SPACING) {
      const i = s & MASK;
      const dx = this.px[i] - centerX;
      const dz = this.pz[i] - centerZ;
      if (dx * dx + dz * dz < limit) near.push(s);
    }

    const { slopeLeft, slopeRight, riseLeft, riseRight } = this.plan;
    const pick = (track: KnotTrack): Float64Array => Float64Array.from(near, (s) => track.sample(s));
    const sl = pick(slopeLeft);
    const sr = pick(slopeRight);
    const rl = pick(riseLeft);
    const rr = pick(riseRight);

    for (let gz = 0; gz < edge; gz++) {
      for (let gx = 0; gx < edge; gx++) {
        const x = x0 + gx * GRID_CELL;
        const z = z0 + gz * GRID_CELL;
        let nearest = Infinity;
        let side = 1;
        let fallback = 0;

        for (const s of near) {
          const i = s & MASK;
          const dx = x - this.px[i];
          const dz = z - this.pz[i];
          const distance = dx * dx + dz * dz;

          if (distance < nearest) {
            nearest = distance;
            side = -dx * Math.cos(this.heading[i]) + dz * Math.sin(this.heading[i]) >= 0 ? 1 : -1;
            fallback = this.py[i];
          }
        }

        let sum = 0;
        let weight = 0;
        const cutoff = nearest * 2.6 + 900;

        for (let k = 0; k < near.length; k++) {
          const i = near[k] & MASK;
          const dx = x - this.px[i];
          const dz = z - this.pz[i];
          const distance = dx * dx + dz * dz;
          if (distance > cutoff) continue;

          const w = 1 / (distance * distance + 400);
          const reach = Math.max(0, Math.sqrt(distance) - ROAD.ditchEnd);
          sum += (this.py[i] + sideHeight(side > 0 ? sl[k] : sr[k], side > 0 ? rl[k] : rr[k], reach)) * w;
          weight += w;
        }

        const ax = x + this.origin.x;
        const az = z + this.origin.z;
        const away = smoothstep(14, 90, Math.sqrt(Math.min(nearest, 1e6)));
        const detail = (fbm2(ax * 0.018, az * 0.018, 4, 23) - 0.5) * 16 * away + (fbm2(ax * 0.07, az * 0.07, 3, 29) - 0.5) * 1.6;
        tile[gz * edge + gx] = (weight > 0 ? sum / weight : fallback) + detail;
      }
    }

    return tile;
  }

  tilesNear(from: number, to: number, reach: number): string[] {
    const keys = new Set<string>();

    for (let s = from; s <= to; s += 24) {
      const frame = this.frameAt(s, this.probe);
      const cos = Math.cos(frame.yaw);
      const sin = Math.sin(frame.yaw);

      for (let d = -reach; d <= reach; d += reach / 3) {
        const x = frame.x - cos * d + this.origin.x;
        const z = frame.z + sin * d + this.origin.z;
        keys.add(Math.floor(x / TILE_SIZE) + ':' + Math.floor(z / TILE_SIZE));
      }
    }

    return [...keys];
  }

  bakeTile(key: string): Float32Array {
    const held = this.tiles.get(key);
    if (held) return held;

    const [tx, tz] = key.split(':').map(Number);
    const tile = this.buildTile(tx, tz);
    this.tiles.set(key, tile);

    return tile;
  }

  adoptTile(key: string, tile: Float32Array): void {
    this.tiles.set(key, tile);
  }

  private gridHeight(x: number, z: number): number {
    const ax = x + this.origin.x;
    const az = z + this.origin.z;
    const tx = Math.floor(ax / TILE_SIZE);
    const tz = Math.floor(az / TILE_SIZE);
    const key = tx + ':' + tz;
    let tile = this.tiles.get(key);

    if (!tile) {
      tile = this.buildTile(tx, tz);
      this.tiles.set(key, tile);
    }

    const edge = TILE_CELLS + 1;
    const gx = clamp((ax - tx * TILE_SIZE) / GRID_CELL, 0, TILE_CELLS - 1e-6);
    const gz = clamp((az - tz * TILE_SIZE) / GRID_CELL, 0, TILE_CELLS - 1e-6);
    const ix = Math.floor(gx);
    const iz = Math.floor(gz);
    const i = iz * edge + ix;

    return lerp(lerp(tile[i], tile[i + 1], gx - ix), lerp(tile[i + edge], tile[i + edge + 1], gx - ix), gz - iz);
  }

  groundHeight(x: number, z: number, hint?: number): number {
    const point = this.project(x, z, hint, this.point);
    const a = Math.abs(point.d);

    if (a >= 30) return this.gridHeight(x, z);

    const frame = this.frameAt(point.s, this.frame);
    const cross = this.naturalHeight(point.s, point.d, frame);
    const natural = a <= 13 ? cross : lerp(cross, this.gridHeight(x, z), smoothstep(13, 30, a));
    const detour = this.detourAt(point.s);

    return detour ? this.carved(detour, point.s, point.d, natural, frame) : natural;
  }

  toWorld(s: number, d: number, out: Vector3 = new Vector3()): Vector3 {
    const frame = this.frameAt(s, this.frame);
    out.x = frame.x - Math.cos(frame.yaw) * d;
    out.z = frame.z + Math.sin(frame.yaw) * d;
    out.y = Math.abs(d) <= 13 ? this.crossHeight(s, d, frame) : this.groundHeight(out.x, out.z, s);

    return out;
  }

  yawAhead(state: RideState, reach: number): number {
    const { yaw } = this.frameAt(state.s + reach, this.frame);

    return yaw + this.aside(state.s, state.d, state.s + reach);
  }

  private aside(s: number, d: number, at: number): number {
    const detour = this.detourAt(s);
    if (!detour || !detour.holds(at)) return 0;

    return detour.share(s, d) * detour.aimAt(at);
  }

  gradeAhead(state: RideState, reach: number): number {
    return this.frameAt(state.s + reach, this.frame).grade * Math.cos(state.headingError);
  }

  headingError(yaw: number, s: number, d = 0): number {
    return wrapAngle(yaw - this.frameAt(s, this.frame).yaw - this.aside(s, d, s));
  }

  bendAt(s: number, d: number, at: number): number {
    const { kappa } = this.frameAt(at, this.frame);
    const detour = this.detourAt(s);
    if (!detour || !detour.holds(at)) return kappa;

    return lerp(kappa, detour.bendAt(at), detour.share(s, d));
  }

  laneAt(s: number, d: number): number {
    const detour = this.detourAt(s);

    return detour ? lerp(LANE, detour.centerAt(s), detour.share(s, d)) : LANE;
  }

  biomeAt(s: number, out: Float32Array = new Float32Array(BIOMES)): Float32Array {
    out.fill(0);

    for (const leg of this.plan.legs) {
      if (s < leg.start - 60 || s > leg.end + 60) continue;

      out[leg.biome] += smoothstep(leg.start - 55, leg.start + 55, s) * (1 - smoothstep(leg.end - 55, leg.end + 55, s));
    }

    return out;
  }

  legAt(s: number): { biome: Biome; start: number; end: number } {
    const { legs } = this.plan;

    for (const leg of legs) {
      if (s >= leg.start && s < leg.end) return leg;
    }

    return legs[legs.length - 1];
  }

  canopyAt(s: number): number {
    return saturate(this.weigh(s, FOREST_WEIGHT));
  }

  exposureAt(s: number): number {
    return saturate(this.weigh(s, EXPOSURE_WEIGHT));
  }

  private weigh(s: number, weights: readonly number[]): number {
    let sum = 0;

    for (const leg of this.plan.legs) {
      if (s < leg.start - 60 || s > leg.end + 60) continue;

      sum += weights[leg.biome] * smoothstep(leg.start - 55, leg.start + 55, s) * (1 - smoothstep(leg.end - 55, leg.end + 55, s));
    }

    return sum;
  }

  get keepBehind(): number {
    return KEEP_BEHIND;
  }
}

const FOREST_WEIGHT = [0.02, 1, 0.08, 0, 0.05];
const EXPOSURE_WEIGHT = [0.12, 0, 0.42, 1, 0.78];
