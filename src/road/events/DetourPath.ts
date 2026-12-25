import { clamp, lerp, saturate, smoothstep } from '../../core/math';
import type { Detour } from './types';

export interface DetourTables {
  readonly side: number;
  readonly from: number;
  readonly paved: number;
  readonly center: Float64Array;
  readonly half: Float64Array;
  readonly inner: Float64Array;
  readonly outer: Float64Array;
  readonly level: Float64Array;
  readonly lift: Float64Array;
  readonly tiltIn: Float64Array;
  readonly tiltOut: Float64Array;
  readonly aim: Float64Array;
  readonly bend: Float64Array;
  readonly wear: Float64Array;
}

const BANK = 5.2;
const FINE_EDGE = 29.8;
const VERGE = 1.1;
const CREASE = 1.6;

export class DetourPath implements Detour {
  readonly side: number;
  readonly from: number;
  readonly to: number;

  private readonly last: number;

  constructor(private readonly tables: DetourTables) {
    this.side = tables.side;
    this.from = tables.from;
    this.last = tables.center.length - 1;
    this.to = tables.from + this.last;
  }

  private linear(table: Float64Array, s: number): number {
    const at = clamp(s - this.from, 0, this.last);
    const i = Math.min(this.last - 1, Math.floor(at));

    return lerp(table[i], table[i + 1], at - i);
  }

  private smooth(table: Float64Array, s: number): number {
    const at = clamp(s - this.from, 0, this.last);
    const i = Math.min(this.last - 1, Math.floor(at));
    const t = at - i;
    const b = table[i];
    const c = table[i + 1];
    const m0 = (c - table[Math.max(0, i - 1)]) / 2;
    const m1 = (table[Math.min(this.last, i + 2)] - b) / 2;
    const t2 = t * t;
    const t3 = t2 * t;

    return (2 * t3 - 3 * t2 + 1) * b + (t3 - 2 * t2 + t) * m0 + (3 * t2 - 2 * t3) * c + (t3 - t2) * m1;
  }

  holds(s: number): boolean {
    return s > this.from && s < this.to;
  }

  distanceAt(s: number): number {
    return this.smooth(this.tables.center, s);
  }

  centerAt(s: number): number {
    return this.distanceAt(s) * this.side;
  }

  halfAt(s: number): number {
    return this.linear(this.tables.half, s);
  }

  innerAt(s: number): number {
    return this.linear(this.tables.inner, s);
  }

  outerAt(s: number): number {
    return this.linear(this.tables.outer, s);
  }

  levelAt(s: number): number {
    return this.linear(this.tables.level, s);
  }

  aimAt(s: number): number {
    return this.smooth(this.tables.aim, s);
  }

  bendAt(s: number): number {
    return this.linear(this.tables.bend, s);
  }

  wearAt(s: number): number {
    return this.linear(this.tables.wear, s);
  }

  openAt(s: number): number {
    const { paved } = this.tables;

    return smoothstep(paved - 0.2, paved + 1.4, this.linear(this.tables.level, s));
  }

  islandAt(s: number): number {
    return smoothstep(1.4, 5.5, this.innerAt(s) - this.tables.paved);
  }

  coverAt(s: number, d: number): number {
    if (!this.holds(s)) return 0;

    const a = d * this.side;
    const { paved } = this.tables;
    if (a <= paved) return 0;

    const inner = this.innerAt(s);
    const outer = this.outerAt(s);
    if (a > outer) return 1 - smoothstep(0, VERGE, a - outer);
    if (a >= inner) return 1;

    return 1 - smoothstep(0, 1, Math.min(a - paved, inner - a)) * smoothstep(0.5, 1.6, inner - paved);
  }

  share(s: number, d: number): number {
    const cover = this.coverAt(s, d);
    if (cover <= 0) return 0;

    const { paved } = this.tables;

    return cover * smoothstep(paved - 0.4, paved + 1.4, d * this.side);
  }

  private surface(s: number, a: number): number {
    const { lift, tiltIn, tiltOut } = this.tables;
    const away = a - this.distanceAt(s);

    const inward = this.linear(tiltIn, s);
    const past = away <= -CREASE ? 0 : away >= CREASE ? away : ((away + CREASE) * (away + CREASE)) / (CREASE * 4);

    return this.smooth(lift, s) + away * inward + past * (this.linear(tiltOut, s) - inward);
  }

  carve(s: number, d: number, natural: number, base: number, edge: number): number {
    const a = d * this.side;
    const { paved } = this.tables;
    const level = this.levelAt(s);
    const reach = Math.min(BANK, FINE_EDGE - level);
    if (a <= paved || a >= level + reach) return natural;

    const open = this.openAt(s);
    if (open <= 0) return natural;

    const inner = this.innerAt(s);

    if (a > level) {
      const beyond = a - level;
      const shelf = base + this.surface(s, level) - 0.05 * Math.min(beyond, VERGE);

      return lerp(natural, shelf, open * (1 - smoothstep(0.7, reach, beyond)));
    }

    if (a >= inner) return lerp(natural, base + this.surface(s, a), open);

    const width = inner - paved;
    const bridge = lerp(edge, base + this.surface(s, inner), saturate((a - paved) / width));
    const wild = this.islandAt(s) * smoothstep(0.5, 2.8, Math.min(a - paved, inner - a));

    return lerp(natural, bridge, open * (1 - wild));
  }

  slackAt(s: number): number {
    return Math.abs(this.linear(this.tables.tiltOut, s) - this.linear(this.tables.tiltIn, s));
  }

  sunkAt(s: number, d: number): number {
    if (!this.holds(s)) return 0;

    const a = d * this.side;
    const { paved } = this.tables;
    if (a <= paved) return 0;

    const inner = this.innerAt(s);
    const outer = this.outerAt(s);
    const outside = a > outer ? a - outer : a < inner ? inner - a : 0;

    return this.openAt(s) * (1 - smoothstep(0.16, 0.5, outside));
  }

  shapedAt(s: number, d: number): number {
    if (!this.holds(s)) return 0;

    const a = d * this.side;
    const { paved } = this.tables;
    if (a <= paved) return 0;

    const level = this.levelAt(s);
    const inner = this.innerAt(s);
    const open = this.openAt(s);
    if (a > level) return open * (1 - smoothstep(0.7, BANK, a - level));
    if (a >= inner) return open;

    return open * (1 - this.islandAt(s) * smoothstep(0.5, 2.8, Math.min(a - paved, inner - a)));
  }
}
