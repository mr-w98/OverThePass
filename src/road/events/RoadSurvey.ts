import { clamp, lerp, smoothstep } from '../../core/math';
import { ROAD } from '../course';
import { Biome, type CoursePlan } from '../coursePlan';
import { bankOf, landHeight, pavementHeight, sideHeight } from '../profile';
import { SightView } from './SightView';

export interface Spot {
  s: number;
  d: number;
}

export interface Target {
  readonly s: number;
  readonly d: number;
  readonly lift: number;
}

export interface Place {
  x: number;
  y: number;
  z: number;
}

export const TOP_PACE = 26.4;
export const SAFE_BRAKING = 5.2;
export const REACTION = 1.8;

const CAPACITY = 4096;
const MASK = CAPACITY - 1;
const FINE = 8;
const EYE = 1.45;
const LANE = -1.6;
const CORNERING = 7;
const PICK_UP = 3;
const SLOW_DOWN = 4.6;
const SIGHT_REACH = 180;
const SIGHT_STEP = 6;
const VIEW_STEP = 3;
const RAY_STEP = 4;
const NEAREST_EYE = 18;
const FARTHEST = 14;
const STUBBLE = 0.32;
const FOG_READ = 2.7;
const FOG_KNOTS: readonly (readonly [number, number])[] = [
  [0, 0.0095],
  [430, 0.013],
  [900, 0.0175],
  [1400, 0.0155],
  [1750, 0.023],
  [2150, 0.0285],
  [2700, 0.0255],
  [3050, 0.023],
  [3350, 0.0185],
  [3600, 0.015],
];
const BIOME_FOG: readonly number[] = [0.0105, 0.018, 0.0132, 0.0218, 0.0242];

export class RoadSurvey {
  private readonly px = new Float64Array(CAPACITY);
  private readonly py = new Float64Array(CAPACITY);
  private readonly pz = new Float64Array(CAPACITY);
  private readonly heading = new Float64Array(CAPACITY);
  private readonly curve = new Float64Array(CAPACITY);
  private readonly paces = new Float64Array(CAPACITY);
  private readonly spot: Spot = { s: 0, d: 0 };
  private readonly place: Place = { x: 0, y: 0, z: 0 };
  private next = 0;
  private x = 0;
  private y = 0;
  private z = 0;
  private yaw = 0;

  constructor(private readonly plan: CoursePlan) {}

  extend(to: number): void {
    this.plan.extend(to + 420);

    while (this.next <= to) {
      this.record(this.next);
      this.advance(this.next);
      this.next++;
    }
  }

  private record(s: number): void {
    const { paces } = this;
    const i = s & MASK;
    this.px[i] = this.x;
    this.py[i] = this.y;
    this.pz[i] = this.z;
    this.heading[i] = this.yaw;
    this.curve[i] = this.plan.kappa.sample(s);

    const limit = Math.min(TOP_PACE, Math.sqrt(CORNERING / Math.max(1e-4, Math.abs(this.curve[i]))));
    const before = s > 0 ? paces[(s - 1) & MASK] : 0;
    paces[i] = Math.min(limit, Math.sqrt(before * before + 2 * PICK_UP));

    for (let k = s - 1; k > Math.max(0, s - 120); k--) {
      const ahead = paces[(k + 1) & MASK];
      const allowed = Math.sqrt(ahead * ahead + 2 * SLOW_DOWN);
      if (paces[k & MASK] <= allowed) break;

      paces[k & MASK] = allowed;
    }
  }

  private advance(s: number): void {
    const { kappa, grade } = this.plan;
    const h = 1 / FINE;

    for (let k = 0; k < FINE; k++) {
      const middle = s + (k + 0.5) * h;
      const bend = kappa.sample(middle);
      const aim = this.yaw + bend * h * 0.5;
      this.x -= Math.sin(aim) * h;
      this.z -= Math.cos(aim) * h;
      this.yaw += bend * h;
      this.y += grade.sample(middle) * h;
    }
  }

  private mix(table: Float64Array, s: number): number {
    const at = clamp(s, Math.max(0, this.next - CAPACITY), this.next - 1.001);
    const i = Math.floor(at);

    return lerp(table[i & MASK], table[(i + 1) & MASK], at - i);
  }

  kappa(s: number): number {
    return this.mix(this.curve, s);
  }

  yawAt(s: number): number {
    return this.mix(this.heading, s);
  }

  heightAt(s: number): number {
    return this.mix(this.py, s);
  }

  gradeAt(s: number): number {
    return this.heightAt(s + 0.5) - this.heightAt(s - 0.5);
  }

  paceAt(s: number): number {
    return this.mix(this.paces, s);
  }

  world(s: number, d: number, out: Place): Place {
    const yaw = this.yawAt(s);
    out.x = this.mix(this.px, s) - Math.cos(yaw) * d;
    out.z = this.mix(this.pz, s) + Math.sin(yaw) * d;
    out.y = this.heightAt(s);

    return out;
  }

  locate(x: number, z: number, hint: number, out: Spot): Spot {
    let s = hint;

    for (let i = 0; i < 4; i++) {
      const yaw = this.yawAt(s);
      const dx = x - this.mix(this.px, s);
      const dz = z - this.mix(this.pz, s);
      const along = -dx * Math.sin(yaw) - dz * Math.cos(yaw);
      out.d = -dx * Math.cos(yaw) + dz * Math.sin(yaw);
      s += clamp(along / Math.max(0.35, 1 - out.d * this.kappa(s)), -30, 30);
      if (Math.abs(along) < 1e-3) break;
    }

    out.s = s;

    return out;
  }

  bankHeight(s: number, d: number): number {
    return pavementHeight(bankOf(this.kappa(s)), d);
  }

  slope(s: number, side: number): number {
    return (side > 0 ? this.plan.slopeLeft : this.plan.slopeRight).sample(s);
  }

  rise(s: number, side: number): number {
    return (side > 0 ? this.plan.riseLeft : this.plan.riseRight).sample(s);
  }

  wildHeight(s: number, side: number, a: number): number {
    const inner = this.bankHeight(s, Math.min(a, ROAD.halfPaved) * side);
    if (a <= ROAD.halfPaved) return inner;

    const verge = 0.05 * smoothstep(ROAD.halfPaved, ROAD.ditchEnd, a) - 0.05 * Math.min(1, a - ROAD.halfPaved);

    return inner + verge + sideHeight(this.slope(s, side), this.rise(s, side), Math.max(0, a - ROAD.ditchEnd));
  }

  biomeAt(s: number): Biome {
    const { legs } = this.plan;

    for (const leg of legs) {
      if (s >= leg.start && s < leg.end) return leg.biome;
    }

    return legs[legs.length - 1].biome;
  }

  inside(s: number, margin: number): boolean {
    for (const leg of this.plan.legs) {
      if (s >= leg.start && s < leg.end) return s - leg.start >= margin && leg.end - s >= margin;
    }

    return false;
  }

  sharpest(from: number, to: number): number {
    let most = 0;

    for (let s = Math.max(0, from); s <= to; s += 4) {
      most = Math.max(most, Math.abs(this.kappa(s)));
    }

    return most;
  }

  steepest(from: number, to: number): number {
    let most = 0;

    for (let s = Math.max(1, from); s <= to; s += 6) {
      most = Math.max(most, Math.abs(this.gradeAt(s)));
    }

    return most;
  }

  nearBay(from: number, to: number): boolean {
    return this.plan.bays.some((bay) => to > bay.start - 280 && from < bay.end + 110);
  }

  fogSight(s: number): number {
    let density = BIOME_FOG[this.biomeAt(s)];

    for (let i = 1; i < FOG_KNOTS.length; i++) {
      if (s > FOG_KNOTS[i][0]) continue;

      density = lerp(FOG_KNOTS[i - 1][1], FOG_KNOTS[i][1], smoothstep(FOG_KNOTS[i - 1][0], FOG_KNOTS[i][0], s));
      break;
    }

    return FOG_READ / density;
  }

  private groundAt(s: number, d: number): number {
    const side = d >= 0 ? 1 : -1;
    const bank = bankOf(this.kappa(s));
    if (Math.abs(d) <= ROAD.halfPaved) return this.heightAt(s) + pavementHeight(bank, d);

    return landHeight(this.heightAt(s), bank, s, d, ROAD.halfPaved, this.plan, side);
  }

  private hedge(s: number, d: number): number {
    const a = Math.abs(d);
    if (a < 5) return 0;

    return this.biomeAt(s) === Biome.Village && a > 8 ? 3 : STUBBLE;
  }

  private ray(from: number, { s: to, d, lift }: Target, view: SightView | null): boolean {
    const { x: ex, y, z: ez } = this.world(from, LANE, this.place);
    const ey = y + pavementHeight(bankOf(this.kappa(from)), LANE) + EYE;
    const { x: tx, z: tz } = this.world(to, d, this.place);
    const ty = this.groundAt(to, d) + lift;
    const steps = Math.ceil((to - from) / RAY_STEP);
    let hint = from;

    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const at = this.locate(lerp(ex, tx, t), lerp(ez, tz, t), hint + (to - from) / steps, this.spot);
      hint = at.s;
      if (Math.abs(at.d) <= ROAD.halfPaved && !view) continue;
      if (Math.abs(at.d) > FARTHEST) return false;

      const clearance = lerp(ey, ty, t) - this.groundAt(at.s, at.d);
      if (clearance < this.hedge(at.s, at.d)) return false;

      view?.add(at.s, at.d, clearance);
    }

    return true;
  }

  sight(target: Target, wanted: number, glow = 1): number {
    const { s } = target;
    const limit = Math.min(SIGHT_REACH, this.fogSight(s) * glow, s - ROAD.start);
    if (limit < wanted || !this.ray(s - wanted, target, null)) return 0;

    let seen = 0;

    for (let away = NEAREST_EYE; away <= limit; away += SIGHT_STEP) {
      if (!this.ray(s - away, target, null)) break;

      seen = away;
    }

    return seen >= wanted - SIGHT_STEP ? Math.max(seen, wanted) : 0;
  }

  view(target: Target, reach: number): SightView {
    const view = new SightView(target.s - reach - 2, target.s + 2);

    for (let away = NEAREST_EYE; away <= reach; away += VIEW_STEP) {
      this.ray(target.s - away, target, view);
    }

    return view;
  }

  reach(to: number, seconds: number): number {
    let away = 60;

    for (let i = 0; i < 6; i++) {
      away = Math.max(away, this.paceAt(to - away) * seconds);
    }

    return away;
  }

  needed(to: number, passing: number, shift: number): number {
    let away = 60;

    for (let i = 0; i < 6; i++) {
      const speed = this.paceAt(to - away);
      const braking = Math.max(0, (speed * speed - passing * passing) / (2 * SAFE_BRAKING));
      const steering = speed * (0.75 + 0.42 * shift);
      away = Math.max(away, speed * REACTION + Math.max(braking, steering) + 8);
    }

    return away;
  }
}
