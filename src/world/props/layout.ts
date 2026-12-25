import { Vector3 } from 'three';
import { ObstacleKind } from '../../core/types';
import { Random, clamp, hash2 } from '../../core/math';
import { Biome, type Course, ROAD, createFrame } from '../../road/course';
import { type EventPart, type Flood, PartName, type RoadEvent, RoadEventKind } from '../../road/events/types';
import { Fit, type ModelName, TOWNS, traitsOf } from './models';
import { createSeat, seatOf } from './pose';

export interface Placement {
  model: ModelName;
  s: number;
  d: number;
  turn: number;
  span: number;
  endD: number;
  reverse: boolean;
  aim: number;
  lift: number;
  tiltForward: number;
  tiltSide: number;
  shade: number;
  paint: [number, number, number] | null;
  code: number;
  level: boolean;
  kind: ObstacleKind | null;
  strength: number;
  linkS: number;
  linkD: number;
  lone?: boolean;
}

interface Plot {
  x: number;
  z: number;
  alongX: number;
  alongZ: number;
  halfX: number;
  halfZ: number;
}

export interface Pole {
  s: number;
  d: number;
  model: ModelName;
  turn: number;
  tiltForward: number;
  tiltSide: number;
  shade: number;
}

export interface CableLine {
  posts: { s: number; d: number; tiltForward: number; tiltSide: number }[];
  model: ModelName;
  sag: number;
  radius: number;
}

export interface NetLine {
  from: number;
  to: number;
  d: number;
}

interface LegSpan {
  start: number;
  end: number;
  biome: Biome;
}

type Paint = [number, number, number];

interface Options {
  turn?: number;
  aim?: number;
  lift?: number;
  shade?: number;
  tiltForward?: number;
  tiltSide?: number;
  paint?: Paint;
  code?: number;
  kind?: ObstacleKind;
  strength?: number;
}

const FACING = Math.PI / 2;
const SITE = new Vector3();
const FRAME = createFrame();
const PLAN_AHEAD = 420;
const SEAT = createSeat();
const HOUSE_DROP = 1.1;
const STONE_BEHIND = 5.4;
const LEAN_LIMIT = 0.2;
const ROUGH_LIMIT = 0.055;

const EVENT_REACH = 40;
const WARNED = 140;
const MARKED = 34;
const MARKER_AWAY = 4.32;
const LANE_AWAY = 1.6;
const WHEEL_ROOM = 1.15;
const POST_ROOM = 0.5;
const WARNING_AWAY = -5.1;
const WASHED_AWAY = 4;
const WASHED: readonly [ahead: number, angle: number][] = [[-2.5, 10], [2, 25], [6.5, 45]];

const NET_HEIGHT = 3.4;
const SCREENS = new Set<ModelName>([
  'gabion',
  'netpost',
  'drywall0',
  'drywall1',
  'drywall2',
  'drywall3',
  'drywall4',
  'fenceplank0',
  'fenceplank1',
  'fenceplank2',
  'fencesheet',
  'gate',
  'haystack',
  'haybale',
  'logpile',
  'woodstack',
  'shed',
  'cart',
  'shrine',
  'trough',
  'parapet',
  'culvert',
]);

const NUDGES: readonly [number, number][] = [
  [0, 0],
  [0, 1],
  [1, 0],
  [-1, 0],
  [0, -0.6],
  [1, 1],
  [-1, 1],
  [2, 0],
  [-2, 0],
  [0, 2],
  [2, 1.5],
  [-2, 1.5],
  [3, 0.5],
  [-3, 0.5],
  [3, 2.5],
  [-3, 2.5],
  [0, -2],
  [4, 0],
  [-4, 0],
  [2, 4.5],
  [-2, 4.5],
  [5, 5],
  [-5, 5],
];

const overlaps = (a: Plot, b: Plot, margin: number): boolean => {
  const dx = b.x - a.x;
  const dz = b.z - a.z;

  for (const [ax, az] of [[a.alongX, a.alongZ], [-a.alongZ, a.alongX], [b.alongX, b.alongZ], [-b.alongZ, b.alongX]]) {
    const reachA = a.halfX * Math.abs(a.alongX * ax + a.alongZ * az) + a.halfZ * Math.abs(-a.alongZ * ax + a.alongX * az);
    const reachB = b.halfX * Math.abs(b.alongX * ax + b.alongZ * az) + b.halfZ * Math.abs(-b.alongZ * ax + b.alongX * az);
    if (Math.abs(dx * ax + dz * az) > reachA + reachB + margin) return false;
  }

  return true;
};

const PASTELS: Paint[] = [
  [1, 0.98, 0.94],
  [0.84, 1, 1.08],
  [1.06, 0.95, 0.8],
  [0.86, 1.02, 0.9],
  [1.08, 0.88, 0.8],
  [0.94, 0.94, 1.02],
  [1.05, 1.02, 0.86],
];

const CAR_PAINTS: Paint[] = [
  [0.58, 0.6, 0.56],
  [0.07, 0.14, 0.21],
  [0.27, 0.045, 0.03],
  [0.5, 0.42, 0.25],
  [0.08, 0.15, 0.1],
  [0.72, 0.71, 0.67],
];

export class LegLayout {
  readonly placements: Placement[] = [];
  readonly poles: Pole[] = [];
  readonly cables: CableLine[] = [];
  readonly nets: NetLine[] = [];

  private readonly random: Random;
  private readonly plots: Plot[] = [];
  private readonly reserved: [from: number, to: number, side: number][] = [];
  private readonly guarded: [from: number, to: number, side: number][] = [];

  constructor(private readonly course: Course, readonly leg: LegSpan, authored: boolean) {
    this.random = new Random(Math.floor(hash2(Math.round(leg.start), course.seed & 0xffff, 881) * 4294967295));

    if (authored) {
      this.composeAuthored();
    } else {
      this.compose();
    }

    this.yieldToGuards();
    if (course.trial !== 0) this.yieldToEvents();
    this.placements.sort((a, b) => a.s - b.s);
  }

  private yieldToGuards(): void {
    const { placements, guarded } = this;
    const crossing = ({ s, span, d }: Placement): boolean => guarded.some(([from, to, side]) => Math.sign(d) === side && s + span > from && s < to);
    const kept = placements.filter((item) => (item.model !== 'parapet' && item.model !== 'delineator') || !crossing(item));
    const parapets = kept.filter(({ model }) => model === 'parapet');

    for (const stone of kept) {
      if (stone.model !== 'kmstone') continue;

      const beside = parapets.some(({ s, span, d }) => d * stone.d > 0 && stone.s > s - 0.5 && stone.s < s + span + 0.5);
      if (!beside && !crossing(stone)) continue;

      stone.d = Math.sign(stone.d) * STONE_BEHIND;
      stone.endD = stone.d;
    }

    placements.splice(0, placements.length, ...kept);
  }

  private yieldToEvents(): void {
    const { course, leg, placements, cables, nets } = this;
    const near = course.events.filter((event) => event.to + EVENT_REACH > leg.start && event.from - WARNED < leg.end);
    if (near.length === 0) return;

    for (const item of placements) {
      if (item.model.startsWith('pole') && this.encroaches(item)) this.sidestep(item);
    }

    const kept = placements.filter((item) => !this.encroaches(item) && !this.supplanted(item, near) && !this.screens(item));

    for (const item of kept) {
      if (Number.isFinite(item.linkS) && this.crosses(item.s, item.d, item.linkS, item.linkD, 0.3)) this.unlink(item);
    }

    placements.splice(0, placements.length, ...kept);

    for (const cable of cables) {
      cable.posts = cable.posts.filter(({ s, d }) => !course.reserved(s, d, POST_ROOM));
    }

    nets.splice(0, nets.length, ...nets.flatMap((net) => this.torn(net)));

    for (const event of near) {
      this.furnish(event);
    }
  }

  private unlink(item: Placement): void {
    item.linkS = NaN;
    item.linkD = NaN;
  }

  private crosses(s: number, d: number, endS: number, endD: number, margin: number): boolean {
    const steps = Math.max(1, Math.ceil(Math.hypot(endS - s, endD - d) / 0.6));

    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      if (this.course.reserved(s + (endS - s) * t, d + (endD - d) * t, margin)) return true;
    }

    return false;
  }

  private encroaches({ model, s, d, span, endD, turn }: Placement): boolean {
    if (span > 0) return this.crosses(s, d, s + span, endD, POST_ROOM);

    const { half, center = [0, 0] } = traitsOf(model);
    if (!half) return this.course.reserved(s, d, POST_ROOM);

    const forward = Math.cos(turn);
    const aside = Math.sin(turn);

    for (const x of [-1, -0.33, 0.33, 1]) {
      for (const z of [-1, 0, 1]) {
        const along = center[0] + x * half[0];
        const across = center[1] + z * half[1];
        if (this.course.reserved(s + along * aside - across * forward, d - along * forward - across * aside, POST_ROOM)) return true;
      }
    }

    return false;
  }

  private screens({ model, s, d, span, endD }: Placement): boolean {
    if (!SCREENS.has(model)) return false;

    const { half, height, solids } = traitsOf(model);
    const tall = height ?? Math.max(...(solids ?? []).map((solid) => solid.height), 0);
    const reach = half ? Math.max(half[0], half[1]) : 0.4;
    const steps = Math.max(1, Math.ceil(span));

    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      if (this.course.viewGap(s + span * t, d + (endD - d) * t, reach) < tall) return true;
    }

    return false;
  }

  private sidestep(pole: Placement): void {
    for (let away = 2; away <= 24; away += 2) {
      for (const s of [pole.s - away, pole.s + away]) {
        if (this.course.reserved(s, pole.d, 1.2) || !this.vacant(s, pole.d)) continue;

        pole.s = s;

        return;
      }
    }
  }

  private supplanted({ model, s, d }: Placement, near: readonly RoadEvent[]): boolean {
    if (model !== 'delineator' && model !== 'kmstone') return false;
    if (model === 'delineator' && near.some(({ flood }) => flood && s > flood.from - MARKED && s < flood.to + MARKED)) return true;

    return near.some(({ detour, from, to }) => detour && s > from - MARKED && s < to + MARKED && (model === 'delineator' || d * detour.side > 0));
  }

  private torn({ from, to, d }: NetLine): NetLine[] {
    const parts: NetLine[] = [];
    let start = NaN;

    for (let s = from; s <= to; s += 1) {
      const open = this.course.reserved(s, d, 0.4) || this.course.viewGap(s, d, 0.3) < NET_HEIGHT;
      if (!open && Number.isNaN(start)) start = s;

      if (!Number.isNaN(start) && (open || s + 1 > to)) {
        if (s - start > 3) parts.push({ from: start, to: open ? s - 1 : to, d });
        start = NaN;
      }
    }

    return parts;
  }

  private within(s: number): boolean {
    return s >= this.leg.start && s < this.leg.end;
  }

  private furnish(event: RoadEvent): void {
    if (event.detour) this.markOut(event);
    if (event.flood) this.washOut(event.flood);
    this.forewarn(event);

    for (const part of event.parts) {
      if (part.prop && this.within(part.s)) this.install(part);
    }
  }

  private washOut({ from, to, flow, deepSide }: Flood): void {
    for (const [ahead, angle] of WASHED) {
      if (!this.within(from + ahead)) continue;

      this.standing('delineator', from + ahead, deepSide * WASHED_AWAY, { turn: deepSide * 0.12, tiltSide: -flow * Math.tan((angle * Math.PI) / 180), kind: ObstacleKind.Breakable, strength: 1 });
    }

    for (let s = from - MARKED + 12; s < to + MARKED - 4; s += 24) {
      this.marker(s, -deepSide);
    }
  }

  private forewarn({ kind, from }: RoadEvent): void {
    const model: ModelName | null = kind === RoadEventKind.Rocks ? 'warnrocks' : kind === RoadEventKind.Flood ? 'warnslip' : null;
    if (!model) return;

    for (const away of [96, 90, 102, 84, 108]) {
      const s = from - away;
      if (!this.within(s) || !this.free(s, -1) || !this.vacant(s, WARNING_AWAY) || this.course.reserved(s, WARNING_AWAY, 1)) continue;

      this.sign(model, s, WARNING_AWAY, s - 40);

      return;
    }
  }

  private markOut({ detour, from, to }: RoadEvent): void {
    if (!detour) return;

    const { side } = detour;

    for (let s = from - MARKED + 4; s < to + MARKED - 4; s += 15) {
      this.marker(s, -side);
    }

    const crossed = (s: number): boolean => {
      if (s <= from || s >= to) return false;

      const wheels = detour.centerAt(s) * side - Math.max(0, side) * LANE_AWAY;

      return wheels > MARKER_AWAY - LANE_AWAY - WHEEL_ROOM && wheels < MARKER_AWAY + WHEEL_ROOM;
    };
    let last = from - MARKED - 20;

    for (let s = last + 24; s < to + MARKED - 4; s += 1) {
      if (s - last < 24) continue;

      const earlier = [0, 2, 4, 6, 8, 10].map((back) => s - back).find((at) => !crossed(at));
      if (earlier === undefined) continue;

      this.marker(earlier, side);
      last = earlier;
    }
  }

  private marker(s: number, side: number): void {
    if (this.within(s) && this.free(s, side)) this.standing('delineator', s, side * MARKER_AWAY, { turn: side * 0.12, kind: ObstacleKind.Breakable, strength: 1 });
  }

  private install(part: EventPart): void {
    const { s, d, turn, endS, endD } = part;
    const outward = d >= 0 ? FACING : -FACING;

    switch (part.name) {
      case PartName.Post:
        this.standing('delineator', s, d, { turn, kind: ObstacleKind.Breakable, strength: 1 });
        break;
      case PartName.Gate:
        this.stretch('gate', s, d, endS, endD, { kind: ObstacleKind.Solid });
        break;
      case PartName.Block:
        this.stretch('barrier', s, d, endS, endD, { kind: ObstacleKind.Rail });
        break;
      case PartName.Wall:
        this.stretch('fencesheet', s, d, endS, endD, { kind: ObstacleKind.Breakable, strength: 4.5, shade: 0.86 });
        break;
      case PartName.Wreck:
        this.put('sedan', s, d, FACING, { turn, kind: ObstacleKind.Solid, paint: CAR_PAINTS[1], code: 390 }, true);
        break;
      case PartName.Lamp:
        this.standing('polelamp', s, d, { turn, kind: ObstacleKind.Solid });
        this.placements[this.placements.length - 1].lone = true;
        break;
      case PartName.Hall:
        this.put('shelter', s, d, outward, { kind: ObstacleKind.Solid }, false, true);
        break;
      case PartName.Store:
        this.put('shed', s, d, outward, { turn, kind: ObstacleKind.Solid, shade: 0.84 }, true);
        break;
      case PartName.Board:
        this.standing('restsignarrow', s, d, { turn, kind: ObstacleKind.Breakable, strength: 3 });
        break;
      default:
        break;
    }
  }

  private stretch(model: ModelName, s: number, d: number, endS: number, endD: number, options: Options): void {
    this.placements.push({
      model,
      s,
      d,
      turn: 0,
      span: Math.max(0.02, endS - s),
      endD,
      reverse: d < 0,
      aim: NaN,
      lift: 0,
      tiltForward: 0,
      tiltSide: 0,
      shade: options.shade ?? 1,
      paint: null,
      code: 0,
      level: false,
      kind: options.kind ?? null,
      strength: options.strength ?? 0,
      linkS: NaN,
      linkD: NaN,
    });
  }

  private pick<T>(list: readonly T[]): T {
    return list[Math.floor(this.random.next() * list.length) % list.length];
  }

  private chance(probability: number): boolean {
    return this.random.next() < probability;
  }

  private inBay(from: number, to: number, d: number): boolean {
    if (d > 0) return false;

    return this.course.bays.some((bay) => to > bay.start - 14 && from < bay.end + 12);
  }

  private reserve(from: number, to: number, side: number): void {
    this.reserved.push([from, to, side]);
  }

  private free(s: number, side: number, margin = 0): boolean {
    return !this.reserved.some(([a, b, lane]) => lane === side && s > a - margin && s < b + margin);
  }

  private put(model: ModelName, s: number, d: number, facing: number, options: Options, level: boolean, inside = false): boolean {
    if (!inside && this.inBay(s - 1, s + 1, d)) return false;

    this.placements.push({
      model,
      s,
      d,
      turn: facing + (options.turn ?? 0),
      span: 0,
      endD: d,
      reverse: false,
      aim: options.aim ?? NaN,
      lift: options.lift ?? 0,
      tiltForward: options.tiltForward ?? 0,
      tiltSide: options.tiltSide ?? 0,
      shade: options.shade ?? 1,
      paint: options.paint ?? null,
      code: options.code ?? 0,
      level,
      kind: options.kind ?? null,
      strength: options.strength ?? 0,
      linkS: NaN,
      linkD: NaN,
    });

    return true;
  }

  private plotOf(model: ModelName, s: number, d: number, turn: number): Plot | null {
    const { half, center = [0, 0] } = traitsOf(model);

    if (!half) return null;

    const { course } = this;
    course.toWorld(s, d, SITE);
    const { yaw } = course.frameAt(s, FRAME);
    const frontX = Math.sin(yaw) * Math.cos(turn) + Math.cos(yaw) * Math.sin(turn);
    const frontZ = Math.cos(yaw) * Math.cos(turn) - Math.sin(yaw) * Math.sin(turn);

    return {
      x: SITE.x + frontZ * center[0] + frontX * center[1],
      z: SITE.z - frontX * center[0] + frontZ * center[1],
      alongX: frontZ,
      alongZ: -frontX,
      halfX: half[0],
      halfZ: half[1],
    };
  }

  private roomy(model: ModelName, s: number, d: number, turn: number): boolean {
    const plot = this.plotOf(model, s, d, turn);

    if (!plot) return true;

    const { course } = this;
    const { fit, drop = HOUSE_DROP } = traitsOf(model);
    const level = fit === Fit.Level;
    const small = plot.halfX < 2;
    seatOf(course, model, s, d, turn, SEAT);

    if (level) {
      if (SEAT.drop > (small || model === 'station' ? 0.42 : drop) || SEAT.rough > drop * 0.6) return false;
    } else if (SEAT.drop > LEAN_LIMIT || SEAT.rough > ROUGH_LIMIT * (small ? 1 : 1.5)) {
      return false;
    }

    if (this.plots.some((other) => overlaps(plot, other, level && !small ? 0.7 : 0.35))) return false;

    const clear = Math.max(plot.halfX, plot.halfZ) + 5.5;

    for (let ahead = -340; ahead <= 340; ahead += 8) {
      const frame = course.frameAt(s + ahead, FRAME);
      if (Math.hypot(frame.x - plot.x, frame.z - plot.z) < Math.min(clear, Math.abs(d) - 0.8)) return false;
    }

    return true;
  }

  private place(model: ModelName, s: number, d: number, facing: number, options: Options): boolean {
    const turn = facing + (options.turn ?? 0);
    const { half = [1, 1] } = traitsOf(model);
    const step = half[0] > 2 ? 1.7 : 1;

    for (const [ds, dd] of NUDGES) {
      const at = s + ds * step;
      const away = d + Math.sign(d) * dd * step;

      if (this.inBay(at - half[0], at + half[0], away) || !this.roomy(model, at, away, turn)) continue;

      this.put(model, at, away, facing, { kind: ObstacleKind.Solid, ...options }, true);
      this.claim(model, at, away, turn);

      return true;
    }

    return false;
  }

  private claim(model: ModelName, s: number, d: number, turn: number): void {
    const plot = this.plotOf(model, s, d, turn);
    if (plot) this.plots.push(plot);
  }

  private building(model: ModelName, s: number, d: number, options: Options = {}): boolean {
    return this.place(model, s, d, d >= 0 ? FACING : -FACING, options);
  }

  private object(model: ModelName, s: number, d: number, options: Options = {}): boolean {
    return this.place(model, s, d, d >= 0 ? FACING : -FACING, options);
  }

  private vehicle(model: ModelName, s: number, d: number, turn: number, options: Options = {}): boolean {
    return this.place(model, s, d, FACING, {
      turn,
      paint: this.pick(CAR_PAINTS),
      code: Math.floor(this.random.next() * 900) + 100,
      ...options,
    });
  }

  private standing(model: ModelName, s: number, d: number, options: Options = {}): boolean {
    return this.put(model, s, d, 0, options, false);
  }

  private span(model: ModelName, s: number, d: number, length: number, options: Options & { endD?: number; reverse?: boolean } = {}): boolean {
    if (this.inBay(s, s + length, d) || this.blocked(s, length, d)) return false;

    this.placements.push({
      model,
      s,
      d,
      turn: 0,
      span: length,
      endD: options.endD ?? d,
      reverse: options.reverse ?? d < 0,
      aim: NaN,
      lift: options.lift ?? 0,
      tiltForward: 0,
      tiltSide: 0,
      shade: options.shade ?? 1,
      paint: options.paint ?? null,
      code: 0,
      level: false,
      kind: options.kind ?? null,
      strength: options.strength ?? 0,
      linkS: NaN,
      linkD: NaN,
    });

    return true;
  }

  private blocked(s: number, length: number, d: number): boolean {
    const { course } = this;
    course.toWorld(s + length / 2, d, SITE);
    const { yaw } = course.frameAt(s + length / 2, FRAME);
    const strip: Plot = { x: SITE.x, z: SITE.z, alongX: -Math.sin(yaw), alongZ: -Math.cos(yaw), halfX: length / 2 - 0.05, halfZ: 0.14 };

    return this.plots.some((other) => overlaps(strip, other, 0));
  }

  private vacant(s: number, d: number): boolean {
    this.course.toWorld(s, d, SITE);
    const post: Plot = { x: SITE.x, z: SITE.z, alongX: 1, alongZ: 0, halfX: 0.2, halfZ: 0.2 };

    return !this.plots.some((other) => overlaps(post, other, 0.1));
  }

  private fence(models: ModelName[], from: number, to: number, d: number, length: number, gaps: [number, number][] = []): void {
    const count = Math.floor((to - from) / length);
    const solid = models[0] === 'fencesheet';

    for (let i = 0; i < count; i++) {
      const s = from + i * length;

      if (gaps.some(([a, b]) => s + length > a && s < b)) continue;

      this.span(this.pick(models), s, d, length, { shade: this.random.range(0.86, 1.1), kind: ObstacleKind.Breakable, strength: solid ? 4.5 : 3 });
    }
  }

  private keepClear(s: number, d: number, halfX: number, halfZ: number): void {
    this.course.toWorld(s, d, SITE);
    const { yaw } = this.course.frameAt(s, FRAME);
    this.plots.push({ x: SITE.x, z: SITE.z, alongX: -Math.sin(yaw), alongZ: -Math.cos(yaw), halfX, halfZ });
  }

  private busStop(s: number): void {
    this.building('busstop', s, -8.9);
    this.keepClear(s, -7, 3.1, 1);
  }

  private gate(s: number, d: number, paint?: Paint): void {
    if (this.span('gate', s, d, 5, { paint, kind: ObstacleKind.Solid })) this.keepClear(s + 2.5, d, 2.3, 0.3);
  }

  private gasLine(from: number, to: number, d: number, crossings: number[]): void {
    let s = from;
    let last = 0;
    let running = false;

    const riser = (at: number, reverse: boolean): boolean => this.span('gaspipeend', at, d, 0.6, { kind: ObstacleKind.Solid, reverse });

    const close = (): void => {
      if (running && !riser(s, false)) {
        this.placements.pop();
        riser(s - last, false);
      }

      running = false;
    };

    const lay = (model: ModelName, length: number, strength: number): void => {
      if (this.inBay(s, s + length, d) || this.blocked(s, length, d)) {
        close();
      } else {
        running ||= riser(s - 0.6, true);
        if (running) this.span(model, s, d, length, { kind: ObstacleKind.Breakable, strength });
      }

      last = length;
      s += length;
    };

    while (s < to) {
      const crossing = crossings.find((at) => s <= at && s + 4 > at);

      if (crossing === undefined) {
        lay('gaspipe', 4, 4);
        continue;
      }

      if (s < crossing) lay('gaspipe', crossing - s, 4);
      lay('gaspipegate', 6, 6);
    }

    close();
  }

  private poleRun(from: number, to: number, d: number, spacing: number, models: ModelName[]): void {
    let i = 0;

    for (let s = from; s <= to; s += spacing + this.random.range(-2, 2)) {
      const at = this.inBay(s, s, d) ? Math.abs(d) + 0.6 : d;
      this.poles.push({
        s,
        d: at,
        model: models[i % models.length],
        turn: this.random.range(-0.05, 0.05),
        tiltForward: this.random.range(-0.03, 0.03),
        tiltSide: this.random.range(-0.045, 0.045),
        shade: this.random.range(0.88, 1.08),
      });
      i++;
    }

    for (const pole of this.poles) {
      pole.s += [0, 1.4, -1.4, 2.8, -2.8, 4.2, -4.2].find((shift) => this.vacant(pole.s + shift, pole.d)) ?? 0;
      this.standing(pole.model, pole.s, pole.d, { turn: pole.turn, tiltForward: pole.tiltForward, tiltSide: pole.tiltSide, shade: pole.shade, kind: ObstacleKind.Solid });
      this.reserve(pole.s - 1.4, pole.s + 1.4, Math.sign(pole.d));
    }
  }

  private sign(model: ModelName, s: number, d: number, aim: number, code = 0): void {
    const placed = this.standing(model, s, d, {
      aim,
      code,
      tiltSide: this.random.range(-0.03, 0.03),
      tiltForward: this.random.range(-0.02, 0.02),
      kind: ObstacleKind.Breakable,
      strength: 3,
    });

    if (placed) this.reserve(s - 3.5, s + 3.5, Math.sign(d));
  }

  private barrierLine(from: number, to: number, d: number): void {
    for (let s = from; s < to; s += 2.55) {
      const straight = this.chance(0.04);
      const shift = straight ? 0 : this.random.range(-0.05, 0.05);
      this.span('barrier', s, d + shift, 1.9, { shade: straight ? 0.94 : this.random.range(0.88, 1.08), kind: ObstacleKind.Rail });
    }

    this.guarded.push([from - 0.4, to + 2.4, Math.sign(d)]);
    this.reserve(from - 2, to + 2, Math.sign(d));
  }

  private railLine(from: number, to: number, d: number): void {
    const posts: CableLine['posts'] = [];

    for (let s = from; s <= to; s += 3) {
      const tiltForward = this.random.range(-0.05, 0.05);
      const tiltSide = this.random.range(-0.05, 0.05);
      const placed = this.put('railpost', s, d, d >= 0 ? FACING : -FACING, { tiltForward, tiltSide, shade: this.random.range(0.85, 1.08), kind: ObstacleKind.Rail }, false);
      if (placed) posts.push({ s, d, tiltForward, tiltSide });
    }

    this.link(posts.length, 4);
    this.cables.push({ posts, model: 'railpost', sag: 0.03, radius: 0.011 });
    this.guarded.push([from - 0.4, to + 0.4, Math.sign(d)]);
    this.reserve(from - 2, to + 2, Math.sign(d));
  }

  private cattleLine(from: number, to: number, d: number): void {
    const posts: CableLine['posts'] = [];

    for (let s = from; s <= to; s += 4 + this.random.range(-0.4, 0.4)) {
      const tiltForward = this.random.range(-0.09, 0.09);
      const tiltSide = this.random.range(-0.08, 0.08);
      const placed = this.put('cattlepost', s, d, d >= 0 ? FACING : -FACING, { tiltForward, tiltSide, shade: this.random.range(0.75, 1.12), kind: ObstacleKind.Breakable, strength: 2 }, false);
      if (placed) posts.push({ s, d, tiltForward, tiltSide });
    }

    this.link(posts.length, 5.2);
    this.cables.push({ posts, model: 'cattlepost', sag: 0.05, radius: 0.0028 });
  }

  private link(count: number, longest: number): void {
    const line = this.placements.slice(this.placements.length - count);

    for (let i = 0; i < line.length - 1; i++) {
      const next = line[i + 1];
      if (next.s - line[i].s > longest) continue;

      line[i].linkS = next.s;
      line[i].linkD = next.d;
    }
  }

  private wallLine(from: number, to: number, d: number, gap: number): void {
    const count = Math.floor((to - from) / 3);

    for (let i = 0; i < count; i++) {
      const s = from + i * 3;

      if (i === gap || i === gap + 1) continue;

      const roll = this.random.next();
      const beside = i === gap - 1 || i === gap + 2 || i === 0 || i === count - 1;
      const plain = (['drywall0', 'drywall1', 'drywall2'] as const)[Math.floor(roll * 3.57) % 3];
      const model: ModelName = beside || roll > 0.93 ? 'drywall4' : roll > 0.84 ? 'drywall3' : plain;
      this.span(model, s, d, 3, { shade: this.random.range(0.92, 1.12), kind: ObstacleKind.Solid });
    }
  }

  private chevrons(first: number, count: number, spacing: number, d: number, side: number, hero: boolean, view: number): void {
    const model: ModelName = side > 0 ? 'chevronleft' : 'chevronright';

    for (let i = 0; i < count; i++) {
      const s = first + i * spacing;
      this.sign(hero && i === 0 ? (`${model}double` as ModelName) : model, s, d, s - view);
    }
  }

  private stones(from: number, to: number): void {
    const first = Math.max(1, Math.ceil((from - ROAD.start) / 1000));

    for (let k = first; ROAD.start + k * 1000 < to; k++) {
      let s = ROAD.start + k * 1000;

      while (this.inBay(s, s, -1)) {
        s += 4;
      }

      this.standing('kmstone', s, -4.95, { turn: -0.25, tiltSide: this.random.range(-0.07, 0.07), code: k, kind: ObstacleKind.Solid });
      this.reserve(s - 4, s + 4, -1);
    }
  }

  private delineators(from: number, to: number): void {
    let s = from;

    while (s < to) {
      const kappa = this.bendAt(s);

      for (const side of [-1, 1]) {
        if (!this.free(s, side) || this.chance(0.07)) continue;

        const d = side * (4.32 + this.random.range(-0.08, 0.1));
        this.standing('delineator', s + this.random.range(-0.6, 0.6), d, {
          turn: side * 0.12 + this.random.range(-0.15, 0.15),
          tiltForward: this.random.range(-0.06, 0.06),
          tiltSide: this.random.range(-0.075, 0.075),
          shade: this.random.range(0.82, 1.06),
          kind: ObstacleKind.Breakable,
          strength: 1,
        });
      }

      s += kappa > 0.007 ? 16 : kappa > 0.002 ? 25 : 40;
    }
  }

  private bendAt(s: number): number {
    for (const curve of this.course.curves) {
      if (s > curve.start && s < curve.end) return 1 / curve.radius;
    }

    return 0;
  }

  private shelterAt(from: number, end: number, first: boolean): void {
    const s = (from + end) / 2;
    const roll = hash2(Math.round(from), this.course.seed & 0xffff, 57);
    const model: ModelName = first || roll < 0.45 ? 'shelter' : 'shelterb';
    const inside = { kind: ObstacleKind.Solid };

    this.put(model, s, -8.95, -FACING, { paint: first ? undefined : this.pick(PASTELS), ...inside }, false, true);
    this.put('woodstack', end + 14, -12.5, -FACING, { turn: -0.12, ...inside }, true, true);

    if (first) {
      this.put('sedan', end + 22, -12.4, FACING, { turn: 2.98, paint: [0.5, 0.42, 0.25], code: 417, ...inside }, true, true);

      return;
    }

    const vehicle = this.pick(['sedan', 'van', 'coveredcar'] as const);
    this.put(vehicle, end + this.random.range(20, 28), -12.6, FACING, { turn: this.random.range(2.8, 3.2), paint: this.pick(CAR_PAINTS), code: 100 + Math.floor(this.random.next() * 900), ...inside }, true, true);
    if (this.chance(0.6)) this.put('shrine', from - 9, -11.4, -FACING, inside, true, true);
    if (this.chance(0.5)) this.put('trough', from - 16, -11.8, -FACING, inside, true, true);
  }

  private composeAuthored(): void {
    const { start, end } = this.leg;
    const within = (from: number): boolean => from >= start && from < end;

    if (this.leg.biome === Biome.Village) this.startVillage();
    if (within(478)) this.poleRun(478, 880, 8.3, 44, ['polewood']);
    if (within(1476)) this.poleRun(1476, 1905, -9.2, 46, ['polewood', 'polewood', 'poleconcrete']);
    if (within(3236)) this.poleRun(3236, 3745, 8.6, 45, ['polewood', 'poleconcrete']);
    if (within(1290)) this.wallLine(1290, 1470, 7.5, 31);

    for (const curve of this.course.curves) {
      if (curve.radius > 100 || !within(curve.apex)) continue;

      const hero = Math.abs(curve.radius - 55) < 1;
      const spacing = clamp(curve.radius * 0.33, 18, 30);

      if (hero) {
        this.chevrons(2551, 4, 20, -5.2, 1, true, 34);
      } else {
        this.chevrons(curve.apex - spacing * 1.1, 3, spacing, curve.side > 0 ? -5.25 : 5.5, curve.side, false, 30);
      }
    }

    const signs: [ModelName, number, number, number][] = [
      ['warnright', 1036, -5.1, 40],
      ['warnright', 2258, -5.1, 40],
      ['warnrocks', 2300, -5.15, 38],
      ['warnleft', 2466, -5.1, 40],
      ['warnleft', 2862, -5.1, 36],
      ['warnslip', 1620, -5.1, 40],
      ['restsign', 3392, -5.2, 40],
      ['restsignarrow', 3536, -5.3, 40],
    ];

    for (const [model, s, d, view] of signs) {
      if (within(s)) this.sign(model, s, d, s - view);
    }

    for (const [from, to] of [[2350, 2413], [2736, 2806], [3086, 3150]]) {
      if (within(from)) this.barrierLine(from, to, 4.55);
    }

    for (const [from, to, d] of [[1846, 1906, -4.8], [2286, 2340, -4.8], [2420, 2456, -4.8], [2622, 2664, -4.8], [2818, 2896, 4.8], [3066, 3105, -4.8]]) {
      if (within(from)) this.railLine(from, to, d);
    }

    if (this.leg.biome === Biome.Gorge) {
      this.nets.push({ from: 2496, to: 2538, d: 7.4 });
      this.netPosts(2496, 2538, 7.4);
      this.gabions(2612, 2636, 6.5);
      this.gabions(2734, 2764, -6.5);
    }

    if (this.leg.biome === Biome.Forest) {
      this.parapets(836, 850);
      this.object('logpile', 1252, 10.6, { turn: 0.12 });
      this.object('shrine', 612, -9.6);
      this.object('shed', 1010, 15.5, { turn: 0.2, shade: 0.86 });
    }

    if (this.leg.biome === Biome.Ridge) {
      this.cattleLine(1590, 1720, 8.4);
      this.building('tower', 1968, 44, { turn: 0.3 });
      this.object('haystack', 1650, 15);
      this.object('haystack', 1662, 19.5);
      this.object('shed', 1702, 22, { turn: -0.3, shade: 0.9 });
    }

    if (start === 3230) {
      this.shelterAt(ROAD.shelterStart, ROAD.shelterEnd, true);
      this.cattleLine(3268, 3420, 10.4);
      this.object('haystack', 3318, 17);
      this.object('haystack', 3326, 21.5);
      this.object('haystack', 3311, 24);
      this.building('barn', 3452, 34, { turn: 0.18, shade: 0.92 });
      this.object('haybale', 3436, 21, { turn: 0.5 });
      this.object('haybale', 3439.5, 22.4, { turn: 1.4 });
    }

    this.stones(Math.max(start, 0), end);
    this.delineators(Math.max(start, 452), Math.min(end, 3536));
  }

  private startVillage(): void {
    this.building('barn', 121, 24, { turn: 0.05 });
    this.building('houseb', 47, 21, { turn: -0.12, paint: [1, 0.98, 0.94] });
    this.building('housea', 97, -17.5, { turn: 0.04 });
    this.building('shed', 75, -15, { turn: 0.1 });
    this.building('housec', 164, 19.5, { turn: 0.1, paint: [0.84, 1, 1.08] });
    this.building('barn', 206, -25, { turn: -0.06, shade: 0.94 });
    this.building('shed', 184, 15.5, { turn: -0.2 });
    this.building('housea', 243, 19, { turn: -0.08, paint: [0.88, 1, 1.06] });
    this.building('houseb', 292, -17, { turn: 0.2, paint: [1.04, 0.92, 0.82] });
    this.building('shed', 311, -14.5, { turn: -0.05, shade: 0.9 });
    this.building('housec', 352, 21, { turn: 0.1, paint: [1.06, 0.95, 0.8] });
    this.building('barn', 396, -27, { turn: 0.08, shade: 0.9 });
    this.building('church', 272, 64, { turn: 0.42 });

    this.fence(['fenceplank0', 'fenceplank2', 'fenceplank1'], 18, 84, 8.6, 3, [[57, 62]]);
    this.fence(['fencesheet'], 84, 114, -8.9, 2.5, [[99, 104]]);
    this.gate(99, -8.9);
    this.fence(['fenceplank1', 'fenceplank0'], 63, 84, -9.1, 3);
    this.fence(['fenceplank0', 'fenceplank2'], 150, 192, 8.8, 3, [[168, 173]]);
    this.fence(['fencesheet'], 228, 263, 9.2, 2.5, [[240.5, 245.5]]);
    this.gate(240.5, 9.2);
    this.fence(['fenceplank1', 'fenceplank2'], 276, 318, -8.9, 3, [[299, 303]]);
    this.fence(['fenceplank0', 'fenceplank1'], 334, 370, 9, 3, [[349, 354]]);
    this.gasLine(62, 322, -7.7, [98]);

    this.object('sedan', 78, 11.6, { turn: 0.14, paint: [0.58, 0.6, 0.56], code: 238 });
    this.object('woodstack', 88.5, 12.2, { turn: 0.06 });
    this.object('yard', 70, 12.4, { turn: 0.35 });
    this.object('well', 58, 13.6);
    this.object('bench', 108, -8.35, { turn: 0.02 });
    this.object('woodstack', 190, 12.6, { turn: 0.2 });
    this.object('yard', 236, 12.5, { turn: 1.1 });
    this.object('bench', 160, 8.2, { turn: 0.03 });
    this.object('coveredcar', 306, -11.6, { turn: 0.12, shade: 0.85 });
    this.object('van', 226, -14.6, { turn: 0.24, paint: [0.07, 0.14, 0.21], code: 604 });
    this.object('cart', 338, 13.2, { turn: 0.7 });
    this.object('haystack', 142, 29);
    this.object('haystack', 149, 33);
    this.object('culvert', 101.5, -6.7, { lift: -0.35 });
    this.object('culvert', 243, 6.7, { lift: -0.35 });
    this.busStop(328);
    this.reserve(325, 331, -1);

    this.poleRun(0, 446, -6.9, 41, ['poleconcrete', 'polelamp']);
    this.sign('townend', 424, -5.6, 384, 0);
  }

  private netPosts(from: number, to: number, d: number): void {
    for (let s = from; s <= to + 0.1; s += 6) {
      this.put('netpost', s, d, d >= 0 ? FACING : -FACING, { kind: ObstacleKind.Solid, shade: this.random.range(0.9, 1.05) }, false);
    }

    this.reserve(from - 2, to + 2, Math.sign(d) * 2);
  }

  private gabions(from: number, to: number, d: number): void {
    for (let s = from; s < to; s += 2) {
      this.span('gabion', s, d, 2, { shade: this.random.range(0.88, 1.1), kind: ObstacleKind.Solid });
    }
  }

  private parapets(from: number, to: number): void {
    for (const side of [-1, 1]) {
      for (let s = from; s < to - 1; s += 2.8) {
        this.span('parapet', s, side * 4.75, 2.8, { shade: this.random.range(0.9, 1.06), kind: ObstacleKind.Rail });
      }

      this.reserve(from - 2, to + 2, side);
    }
  }

  private compose(): void {
    const { start, end, biome } = this.leg;
    const line = this.lineOf(this.leg);

    for (const bay of this.course.bays) {
      if (bay.start < start || bay.start >= end) continue;

      this.shelterAt(bay.shelterStart, bay.shelterEnd, false);
      this.sign('restsign', bay.start - 164, -5.2, bay.start - 204);
      this.sign('restsignarrow', bay.start - 20, -5.3, bay.start - 60);
    }

    if (biome === Biome.Village) this.village();
    if (line) this.poleRun(start + 14, end - 14, line.d, line.spacing, line.models);

    this.curveSigns(start, end);
    this.stones(start, end);

    if (biome === Biome.Forest) this.forest();
    if (biome === Biome.Meadow) this.meadow();
    if (biome === Biome.Ridge) this.ridge();
    if (biome === Biome.Gorge) this.gorge();

    if (biome !== Biome.Village) {
      this.guards(start, end);
      this.delineators(start + 6, end - 6);
    }
  }

  private lineOf(leg: LegSpan): { d: number; spacing: number; models: ModelName[] } | null {
    const roll = hash2(Math.round(leg.start), this.course.seed & 0xffff, 913);
    const side = hash2(Math.round(leg.start), this.course.seed & 0xffff, 914) < 0.6 ? 1 : -1;

    if (leg.biome === Biome.Village) return { d: -6.9, spacing: 41, models: ['poleconcrete', 'polelamp'] };
    if (leg.biome === Biome.Gorge) return null;
    if (roll > (leg.biome === Biome.Meadow ? 0.86 : 0.62)) return null;

    return { d: side * 8.8, spacing: 45, models: roll < 0.3 ? ['polewood', 'polewood', 'poleconcrete'] : ['polewood'] };
  }

  private curveSigns(start: number, end: number): void {
    for (const curve of this.course.curves) {
      if (curve.apex < start || curve.apex >= end) continue;

      const sharp = curve.radius <= 104;

      if (sharp) {
        const spacing = clamp(curve.radius * 0.33, 18, 30);
        const count = clamp(Math.round((curve.end - curve.start) / spacing) - 1, 3, 5);
        const first = curve.apex - (spacing * (count - 1)) / 2 - 6;
        this.chevrons(first, count, spacing, curve.side > 0 ? -5.25 : 5.5, curve.side, curve.radius < 70, 32);
      }

      if (sharp || curve.radius < 135) {
        const s = curve.start - (sharp ? 34 : 24);
        const next = this.course.curves.find((item) => item.start > curve.start && item.start < end);
        const winding = next !== undefined && next.start - curve.end < 60 && next.radius < 140;
        const right: ModelName = winding ? 'warnright' : 'warnbendright';
        const left: ModelName = winding ? 'warnleft' : 'warnbendleft';

        if (this.free(s, -1, 40) && s > start) this.sign(curve.side > 0 ? left : right, s, -5.1, s - 38);
      }
    }
  }

  private guards(start: number, end: number): void {
    const { course } = this;

    for (const side of [1, -1]) {
      let s = start + 20;

      while (s < end - 40) {
        const steep = (at: number): boolean => course.sideRise(at, side) < -9 && course.sideSlope(at, side) < -0.16;

        if (!steep(s)) {
          s += 12;
          continue;
        }

        let to = s;

        while (to < end - 20 && steep(to) && to - s < 170) {
          to += 9;
        }

        const curve = course.curves.find((item) => item.side === -side && item.end > s && item.start < to);

        if (curve && curve.radius < 240) {
          const from = Math.max(s, curve.start + 14);
          const until = Math.min(to, curve.end - 12);
          if (until - from > 16) this.barrierLine(from, until, side * 4.55);
        } else if (to - s > 24 && this.chance(0.72)) {
          this.railLine(s, Math.min(to, s + 96), side * 4.8);
        }

        s = to + this.random.range(26, 80);
      }
    }
  }

  private forest(): void {
    const { start, end } = this.leg;

    for (let s = start + 90; s < end - 80; s += this.random.range(170, 340)) {
      const side = this.chance(0.5) ? 1 : -1;
      const roll = this.random.next();

      if (roll < 0.24) {
        this.object('logpile', s, side * this.random.range(9.8, 11.5), { turn: this.random.range(-0.2, 0.2) });
      } else if (roll < 0.36) {
        this.object('shrine', s, side * 9.4);
      } else if (roll < 0.5) {
        this.parapets(s, s + 11.2);
      } else if (roll < 0.62) {
        this.object('shed', s, side * this.random.range(14, 19), { turn: this.random.range(-0.3, 0.3), shade: this.random.range(0.8, 1) });
      } else if (roll < 0.78) {
        const length = 3 * Math.floor(this.random.range(16, 44));
        this.wallLine(s, Math.min(end - 20, s + length), side * 7.6, Math.floor(length / 6));
      } else if (roll < 0.86) {
        this.sign(this.chance(0.5) ? 'warncattle' : 'warnslip', s, -5.1, s - 38);
      } else if (roll < 0.95) {
        this.object('trough', s, side * 9.2);
      }
    }
  }

  private meadow(): void {
    const { start, end } = this.leg;
    let s = start + 50;

    while (s < end - 90) {
      const side = this.chance(0.5) ? 1 : -1;
      const length = this.random.range(90, 230);
      const to = Math.min(end - 20, s + length);

      if (this.chance(0.72)) this.cattleLine(s, to, side * this.random.range(9.8, 11.2));

      const roll = this.random.next();
      const middle = (s + to) / 2;

      if (roll < 0.34) {
        const count = 2 + Math.floor(this.random.next() * 4);

        for (let i = 0; i < count; i++) {
          this.object('haystack', middle + this.random.range(-16, 16), side * this.random.range(16, 34));
        }
      } else if (roll < 0.62) {
        const count = 4 + Math.floor(this.random.next() * 7);

        for (let i = 0; i < count; i++) {
          this.object('haybale', middle + this.random.range(-34, 34), side * this.random.range(15, 46), { turn: this.random.range(-1.5, 1.5) });
        }
      } else if (roll < 0.84) {
        this.farm(middle, side);
      } else if (roll < 0.92) {
        this.building('tower', middle, side * this.random.range(36, 58), { turn: this.random.range(-0.5, 0.5) });
      }

      if (this.chance(0.16)) this.sign('warncattle', s + 8, -5.1, s - 30);

      s = to + this.random.range(20, 80);
    }
  }

  private farm(s: number, side: number): void {
    const d = side * this.random.range(27, 40);
    this.building(this.pick(['houseb', 'housec', 'housea'] as const), s, d, { turn: this.random.range(-0.2, 0.2), paint: this.pick(PASTELS) });
    this.building('barn', s + this.random.range(24, 32), d + side * this.random.range(2, 10), { turn: this.random.range(-0.4, 0.4), shade: this.random.range(0.86, 1) });
    this.object('woodstack', s - 9.5, d - side * 3, { turn: this.random.range(-0.4, 0.4) });
    this.object('well', s + 9.5, d - side * 6);
    if (this.chance(0.7)) this.vehicle(this.pick(['sedan', 'van', 'coveredcar'] as const), s - 6, d - side * 9, this.random.range(-0.6, 0.6));
    if (this.chance(0.6)) this.object('cart', s + 14, d - side * 7, { turn: this.random.range(-1, 1) });
  }

  private ridge(): void {
    const { start, end } = this.leg;

    if (this.chance(0.55)) this.building('tower', this.random.range(start + 200, end - 200), (this.chance(0.5) ? 1 : -1) * this.random.range(32, 60), { turn: this.random.range(-0.5, 0.5) });
    if (this.chance(0.5)) this.sign('warnslip', start + this.random.range(80, 240), -5.1, start + 40);

    for (let s = start + 120; s < end - 160; s += this.random.range(260, 480)) {
      const side = this.chance(0.5) ? 1 : -1;
      const roll = this.random.next();

      if (roll < 0.4) {
        this.cattleLine(s, s + this.random.range(70, 150), side * 9.6);
      } else if (roll < 0.6) {
        this.wallLine(s, s + 3 * Math.floor(this.random.range(12, 30)), side * 7.7, 7);
      } else if (roll < 0.76) {
        this.object('shed', s, side * this.random.range(15, 24), { turn: this.random.range(-0.4, 0.4), shade: 0.88 });
      } else if (roll < 0.88) {
        this.object('shrine', s, side * 9.6);
      }
    }
  }

  private gorge(): void {
    const { start, end } = this.leg;
    this.sign('warnrocks', start + 26, -5.15, start - 12);

    for (const side of [1, -1]) {
      let s = start + this.random.range(40, 120);

      while (s < end - 70) {
        const hill = this.course.sideRise(s + 20, side) > 12 && this.course.sideSlope(s + 20, side) > 0.34;

        if (hill) {
          const length = 6 * Math.floor(this.random.range(5, 10));
          const roll = this.random.next();

          if (roll < 0.5) {
            this.nets.push({ from: s, to: s + length, d: side * 7.4 });
            this.netPosts(s, s + length, side * 7.4);
          } else if (roll < 0.86) {
            this.gabions(s, s + length, side * 6.5);
          }
        }

        s += this.random.range(110, 210);
      }
    }

    if (this.chance(0.6)) {
      const s = this.random.range(start + 100, end - 100);
      this.parapets(s, s + 14);
    }
  }

  private village(): void {
    const { start, end } = this.leg;
    const town = 1 + (Math.floor(hash2(Math.round(start), this.course.seed & 0xffff, 401) * 997) % (TOWNS - 1));
    const middle = (start + end) / 2;
    const crossings: number[] = [];
    const gasFrom = start + 58;
    const gasTo = end - 46;

    this.sign('townsign', start + 10, -5.6, start - 30, town);
    this.sign('limit50', start + 26, -5.2, start - 12);
    this.sign('townend', end - 12, -5.6, end - 52, town);

    if (this.chance(0.6)) {
      const side = this.chance(0.5) ? 1 : -1;
      this.building('church', middle + this.random.range(-70, 70), side * this.random.range(44, 58), { turn: this.random.range(-0.6, 0.6) });
    }

    if (this.chance(0.45)) {
      const side = this.chance(0.5) ? 1 : -1;
      const at = this.random.range(start + 80, end - 80);
      this.building('tower', at, side * this.random.range(40, 50), { turn: this.random.range(-0.4, 0.4) });
      if (this.chance(0.4)) this.building('tower', at + this.random.range(16, 26), side * this.random.range(44, 56), { turn: this.random.range(-0.4, 0.4) });
    }

    const stop = this.random.range(start + 70, end - 90);
    this.busStop(stop);
    this.reserve(stop - 5, stop + 5, -1);

    for (const side of [1, -1]) {
      let s = start + this.random.range(30, 48);
      let station = side === 1 && this.chance(0.42);

      while (s < end - 40) {
        const width = this.random.range(27, 38);

        if (s + width > end - 24) break;

        if (station && s > middle - 60) {
          station = false;
          this.building('station', s + 14, side * 12.6, { paint: this.pick(PASTELS) });
          s += 34;
          continue;
        }

        if (this.inBay(s - 4, s + width + 4, side)) {
          s += width;
          continue;
        }

        this.plot(s, width, side, crossings);
        s += width + (this.chance(0.35) ? this.random.range(8, 22) : 1.5);
      }
    }

    this.gasLine(gasFrom, gasTo, -7.7, crossings.filter((at) => at > gasFrom && at < gasTo - 8).sort((a, b) => a - b));
  }

  private plot(from: number, width: number, side: number, crossings: number[]): void {
    const { random } = this;
    const edge = side * (side > 0 ? 9 : 9.1);
    const middle = from + width / 2;
    const roll = random.next();
    const spot = this.free(middle, side, width / 2);

    if (roll < 0.16) {
      this.building('barn', middle, side * random.range(23, 29), { turn: random.range(-0.12, 0.12), shade: random.range(0.86, 1.04) });

      if (this.chance(0.6)) this.object('haystack', from + 3, side * random.range(17, 24));
      if (this.chance(0.5)) this.object('haybale', middle + random.range(4, 9), side * random.range(13.5, 16), { turn: random.range(-1, 1) });

      return;
    }

    if (roll < 0.26) {
      const count = 1 + Math.floor(random.next() * 3);

      for (let i = 0; i < count; i++) {
        this.object('haystack', from + 6 + i * 7, side * random.range(17, 28));
      }

      if (spot) this.cattleLine(from, from + width, edge);

      return;
    }

    const house = this.pick(['housea', 'houseb', 'housec', 'housec'] as const);
    const at = middle + random.range(-3, 3);
    const depth = side * random.range(17.5, 22.5);
    this.building(house, at, depth, { turn: random.range(-0.14, 0.14), paint: this.pick(PASTELS), shade: random.range(0.92, 1.06) });

    if (this.chance(0.55)) this.building('shed', from + 3.4, side * random.range(14, 17), { turn: random.range(-0.2, 0.2), shade: random.range(0.84, 1.04) });
    if (this.chance(0.5)) this.object('woodstack', from + width - 4.5, side * random.range(12, 13.4), { turn: random.range(-0.3, 0.3) });
    if (this.chance(0.45)) this.object('yard', from + width - 9.5, side * 12.4, { turn: random.range(-0.6, 0.6) });
    if (this.chance(0.34)) this.object('well', from + 8.6, side * 12.6);
    if (this.chance(0.3)) this.object('cart', from + width - 7, side * 16.4, { turn: random.range(-1, 1) });

    const opening = from + 5 + Math.floor(random.next() * 4) * 2.5;
    const metal = this.chance(0.4);
    const models: ModelName[] = metal ? ['fencesheet'] : this.pick([['fenceplank0', 'fenceplank2'], ['fenceplank1', 'fenceplank0'], ['fenceplank2', 'fenceplank1']] as ModelName[][]);
    const length = metal ? 2.5 : 3;
    const gateAt = from + Math.round((opening - from) / length) * length;

    if (!spot) return;

    this.fence(models, from, from + width - 1, edge, length, [[gateAt + 0.1, gateAt + 4.9]]);

    if (metal || this.chance(0.35)) this.gate(gateAt, edge, this.pick(PASTELS));
    if (side < 0) crossings.push(gateAt - 0.5);
    if (this.chance(0.5)) this.object('culvert', gateAt + 2.5, side * 6.7, { lift: -0.35 });
    if (this.chance(0.55)) this.vehicle(this.pick(['sedan', 'sedan', 'van', 'coveredcar'] as const), gateAt + 2.6, side * 12.8, random.range(-0.5, 0.5) + (this.chance(0.5) ? FACING : 0));
    if (this.chance(0.3)) this.object('bench', from + width - 6, side * 8.3);
  }
}

const AUTHORED_END = 3760;
const cache = new WeakMap<Course, { seed: number; trial: number; legs: Map<number, LegLayout> }>();

export const legLayout = (course: Course, s: number): LegLayout => {
  let held = cache.get(course);

  if (!held || held.seed !== course.seed || held.trial !== course.trial) {
    held = { seed: course.seed, trial: course.trial, legs: new Map() };
    cache.set(course, held);
  }

  const leg = course.legAt(s);
  let layout = held.legs.get(leg.start);

  if (!layout) {
    course.ensure(course.windowStart, leg.end + PLAN_AHEAD);

    if (held.legs.size > 14) {
      const [oldest] = held.legs.keys();
      held.legs.delete(oldest);
    }

    layout = new LegLayout(course, { start: leg.start, end: leg.end, biome: leg.biome }, leg.start < AUTHORED_END - 1);
    held.legs.set(leg.start, layout);
  }

  return layout;
};

export const layoutsBetween = (course: Course, from: number, to: number): LegLayout[] => {
  const result: LegLayout[] = [];
  let s = from;

  while (s < to) {
    const layout = legLayout(course, s);
    result.push(layout);
    if (layout.leg.end <= s) break;
    s = layout.leg.end + 0.01;
  }

  return result;
};

export const placementsBetween = (course: Course, from: number, to: number): Placement[] => {
  const result: Placement[] = [];

  for (const layout of layoutsBetween(course, from, to)) {
    for (const placement of layout.placements) {
      const s = placement.s + placement.span / 2;
      if (s >= from && s < to) result.push(placement);
    }
  }

  return result;
};

export const reachOf = (placement: Placement): number => {
  const { half } = traitsOf(placement.model);

  return half ? Math.max(half[0], half[1]) : placement.span;
};
