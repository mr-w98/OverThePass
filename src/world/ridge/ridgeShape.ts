import { clamp, fbm2, lerp, noise2, saturate, smoothstep } from '../../core/math';
import { CRESTS, type Crest, DEGREE, GUIDE, LAKE, MOUNDS, type Spot, TRAILS } from './ridgePlan';

const SPACING = 9;
const BLEND = 13;
const RUT = 0.72;

interface Spine {
  east: Float64Array;
  north: Float64Array;
  height: Float64Array;
  left: Float64Array;
  right: Float64Array;
  round: Float64Array;
  sin: Float64Array;
  cos: Float64Array;
  along: Float64Array;
}

export interface Fold {
  height: number;
  away: number;
  side: number;
  along: number;
}

export interface TrailPoint {
  offset: number;
  strength: number;
  stony: number;
  favour: number;
  girth: number;
}

const curve = (a: number, b: number, c: number, d: number, t: number): number => {
  return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
};

export const traceSpots = (spots: readonly Spot[], spacing: number): [number, number][] => {
  const out: [number, number][] = [];

  for (let i = 0; i < spots.length - 1; i++) {
    const [a, b, c, d] = [spots[Math.max(0, i - 1)], spots[i], spots[i + 1], spots[Math.min(spots.length - 1, i + 2)]];
    const steps = Math.max(1, Math.round(Math.hypot(c[0] - b[0], c[1] - b[1]) / spacing));

    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      out.push([curve(a[0], b[0], c[0], d[0], t), curve(a[1], b[1], c[1], d[1], t)]);
    }
  }

  const last = spots[spots.length - 1];
  out.push([last[0], last[1]]);

  return out;
};

const spineOf = (crest: readonly Crest[], row: number): Spine => {
  const rows: number[][] = [];

  for (let i = 0; i < crest.length - 1; i++) {
    const [a, b, c, d] = [crest[Math.max(0, i - 1)], crest[i], crest[i + 1], crest[Math.min(crest.length - 1, i + 2)]];
    const steps = Math.max(1, Math.round(Math.hypot(c[0] - b[0], c[1] - b[1]) / SPACING));

    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      const eased = t * t * (3 - 2 * t);
      rows.push([curve(a[0], b[0], c[0], d[0], t), curve(a[1], b[1], c[1], d[1], t), curve(a[2], b[2], c[2], d[2], t), lerp(b[3], c[3], eased), lerp(b[4], c[4], eased), lerp(b[5], c[5], eased)]);
    }
  }

  rows.push([...crest[crest.length - 1]]);
  const pick = (k: number): Float64Array => Float64Array.from(rows, (row) => row[k]);
  const spine: Spine = { east: pick(0), north: pick(1), height: pick(2), left: pick(3), right: pick(4), round: pick(5), sin: new Float64Array(rows.length), cos: new Float64Array(rows.length), along: new Float64Array(rows.length) };

  for (let i = 0; i < rows.length; i++) {
    const [a, b] = [rows[Math.max(0, i - 1)], rows[Math.min(rows.length - 1, i + 1)]];
    const bearing = Math.atan2(b[0] - a[0], b[1] - a[1]);
    spine.sin[i] = Math.sin(bearing);
    spine.cos[i] = Math.cos(bearing);
    spine.along[i] = i === 0 ? 0 : spine.along[i - 1] + Math.hypot(rows[i][0] - rows[i - 1][0], rows[i][1] - rows[i - 1][1]);
    const sway = (reach: number, salt: number): number => noise2(spine.along[i] / reach, row * 9.7, salt) * 2 - 1;
    spine.left[i] *= 1 + 0.42 * sway(105, 961) + 0.2 * sway(47, 962);
    spine.right[i] *= 1 + 0.46 * sway(150, 963) + 0.22 * sway(62, 964);
    spine.round[i] *= 1 + 0.55 * sway(88, 965);
    spine.height[i] += (sway(130, 966) * 2.6 + sway(58, 967) * 1.2) * (row === 0 ? 1 : 2.2);
  }

  return spine;
};

const SPINES = CRESTS.map(spineOf);
const LAKE_LINE = traceSpots(LAKE, 60);
const LAKE_FAR = 371;
const LAKE_STRETCH = 1.6;

const GROUP = 8;

class Reach {
  readonly size: number;

  private readonly groups: number;
  private readonly box: Float64Array;
  private last = 0;

  constructor(
    private readonly east: Float64Array,
    private readonly north: Float64Array,
  ) {
    this.size = east.length;
    this.groups = Math.ceil(this.size / GROUP);
    this.box = new Float64Array(this.groups * 4);

    for (let g = 0; g < this.groups; g++) {
      const x = east.subarray(g * GROUP, (g + 1) * GROUP);
      const y = north.subarray(g * GROUP, (g + 1) * GROUP);
      this.box.set([Math.min(...x), Math.max(...x), Math.min(...y), Math.max(...y)], g * 4);
    }
  }

  least(group: number, east: number, north: number): number {
    const { box } = this;
    const k = group * 4;
    const dx = Math.max(box[k] - east, 0, east - box[k + 1]);
    const dy = Math.max(box[k + 2] - north, 0, north - box[k + 3]);

    return dx * dx + dy * dy;
  }

  outside(east: number, north: number): number {
    let least = Infinity;

    for (let g = 0; g < this.groups; g++) {
      least = Math.min(least, this.least(g, east, north));
    }

    return least;
  }

  nearest(east: number, north: number): number {
    let nearest = this.within(this.last, east, north, Infinity);

    for (let g = 0; g < this.groups; g++) {
      if (this.least(g, east, north) >= nearest) continue;

      const found = this.within(g, east, north, nearest);
      if (found >= nearest) continue;

      nearest = found;
      this.last = g;
    }

    return nearest;
  }

  private within(group: number, east: number, north: number, limit: number): number {
    const end = Math.min(this.size, (group + 1) * GROUP);
    let nearest = limit;

    for (let i = group * GROUP; i < end; i++) {
      const dx = east - this.east[i];
      const dy = north - this.north[i];

      nearest = Math.min(nearest, dx * dx + dy * dy);
    }

    return nearest;
  }
}

const GUIDE_LINE = traceSpots(GUIDE, 9);
const GUIDE_REACH = new Reach(
  Float64Array.from(GUIDE_LINE, ([x]) => x),
  Float64Array.from(GUIDE_LINE, ([, y]) => y),
);
const LAKE_REACH = new Reach(
  Float64Array.from(LAKE_LINE, ([x]) => x),
  Float64Array.from(LAKE_LINE, ([, y]) => y * LAKE_STRETCH),
);
const SPINE_REACH = SPINES.map((spine) => new Reach(spine.east, spine.north));
const SPINE_LIMITS = SPINES.map((spine) => ({ top: Math.max(...spine.height), fall: Math.max(0, Math.min(...spine.left, ...spine.right)), round: Math.max(...spine.round) }));

export const offGuide = (east: number, north: number): number => Math.sqrt(GUIDE_REACH.nearest(east, north));

const softMax = (a: number, b: number, k: number): number => {
  const h = saturate(0.5 + (a - b) / (2 * k));

  return lerp(b, a, h) + k * h * (1 - h);
};

const foldAt = (index: number, east: number, north: number, floor: number, out: Fold): boolean => {
  const spine = SPINES[index];
  const reach = SPINE_REACH[index];
  const { top, fall, round } = SPINE_LIMITS[index];
  const { length } = spine.east;
  const nearest = reach.nearest(east, north);
  if (top - (fall * nearest) / (Math.sqrt(nearest) + round) < floor - 0.01) return false;

  const cutoff = nearest * 1.9 + 1600;
  let sum = 0;
  let total = 0;
  let side = 0;
  let along = 0;

  for (let i = 0; i < length; i++) {
    if (i % GROUP === 0 && reach.least(i / GROUP, east, north) > cutoff) {
      i += GROUP - 1;
      continue;
    }

    const dx = east - spine.east[i];
    const dy = north - spine.north[i];
    const square = dx * dx + dy * dy;
    if (square > cutoff) continue;

    const range = Math.sqrt(square);
    const weight = (1 - square / cutoff) ** 2 / (square + 90);
    const lateral = clamp((dx * spine.cos[i] - dy * spine.sin[i]) / (range + 6), -1, 1);
    const slope = lerp(spine.left[i], spine.right[i], smoothstep(-0.75, 0.75, lateral));
    sum += (spine.height[i] - (slope * square) / (range + spine.round[i])) * weight;
    side += lateral * weight;
    along += spine.along[i] * weight;
    total += weight;
  }

  out.height = sum / total;
  out.away = Math.sqrt(nearest);
  out.side = side / total;
  out.along = along / total;

  return out.height >= floor;
};

export const plainHeight = (east: number, north: number): number => {
  const swell = (fbm2(east * 0.0016, north * 0.0016, 3, 911) - 0.5) * 9;
  const tilt = smoothstep(2300, -400, north) * 14 + smoothstep(500, -1400, east) * 4;

  return swell + tilt;
};

export const lakeAt = (east: number, north: number): number => {
  if (LAKE_REACH.outside(east, north * LAKE_STRETCH) > LAKE_FAR * LAKE_FAR) return 0;

  const nearest = Math.sqrt(LAKE_REACH.nearest(east, north * LAKE_STRETCH));
  if (nearest > LAKE_FAR) return 0;

  return 1 - smoothstep(150, 290, nearest + (noise2(east * 0.004, north * 0.004, 917) - 0.5) * 160);
};

type Outline = readonly (readonly [turn: number, height: number])[];

const NEARER: Outline = [
  [-3.2, 0],
  [-1.7, 190],
  [-1.25, 330],
  [-0.92, 250],
  [-0.66, 390],
  [-0.42, 230],
  [-0.24, 60],
  [0.3, 0],
  [0.62, 70],
  [1.05, 260],
  [1.6, 180],
  [3.2, 0],
];

const FARTHER: Outline = [
  [-3.2, 0],
  [-1.9, 700],
  [-1.3, 1080],
  [-0.98, 1240],
  [-0.8, 1150],
  [-0.68, 760],
  [-0.4, 600],
  [-0.2, 380],
  [0.02, 270],
  [0.16, 340],
  [0.36, 640],
  [0.62, 980],
  [0.95, 1220],
  [1.4, 1000],
  [1.9, 600],
  [3.2, 0],
];

const outlineAt = (outline: Outline, turn: number): number => {
  let i = 0;

  while (i < outline.length - 2 && turn > outline[i + 1][0]) {
    i++;
  }

  const [from, low] = outline[i];
  const [to, high] = outline[i + 1];

  return lerp(low, high, smoothstep(0, 1, (turn - from) / (to - from)));
};

const ravines = (bearing: number, range: number, wx: number, wy: number): number => {
  const across = bearing * 9000 + (fbm2(wx * 0.0005, wy * 0.0005, 2, 928) - 0.5) * 1500;
  const spurs = 1 - Math.abs(fbm2(across * 0.00125, range * 0.0003, 3, 929) * 2 - 1);
  const gullies = 1 - Math.abs(fbm2(across * 0.0034, range * 0.0008, 3, 930) * 2 - 1);

  return (spurs ** 1.7 - 0.52) * 0.19 + (gullies - 0.68) * 0.1;
};

export const farHeight = (east: number, north: number): number => {
  const range = Math.hypot(east, north - 1500);
  const bearing = Math.atan2(east, north - 1500);
  const wx = east + (fbm2(east * 0.00022, north * 0.00022, 3, 921) - 0.5) * 2600;
  const wy = north + (fbm2(east * 0.00022 + 7, north * 0.00022, 3, 922) - 0.5) * 2600;
  const crest = 1 - Math.abs(fbm2(wx * 0.00026, wy * 0.00034, 4, 923) * 2 - 1);
  const spur = 1 - Math.abs(fbm2(wx * 0.0011, wy * 0.0011, 4, 924) * 2 - 1);
  const mass = fbm2(wx * 0.00012, wy * 0.00012, 2, 925);
  const behind = smoothstep(1.75, 2.25, Math.abs(bearing));
  const climb = smoothstep(2300, 6100, range) * behind;
  let mountain = climb * (150 + 780 * climb * crest ** 1.7 * (0.55 + 0.9 * mass) + 130 * spur ** 1.4 * climb) * smoothstep(0.02, 0.3, climb);

  if (behind < 1) {
    const sway = (fbm2(east * 0.00013, north * 0.00013, 2, 926) - 0.5) * 0.5;
    const roll = fbm2(wx * 0.00042, wy * 0.00042, 3, 927);
    const near = smoothstep(4300, 6300, range) * outlineAt(NEARER, bearing + sway) * (0.45 + 0.95 * roll);
    const high = smoothstep(8200, 13200, range) * outlineAt(FARTHER, bearing + sway * 0.6) * (0.74 + 0.34 * mass + 0.16 * crest);
    const cut = smoothstep(9000, 12000, range) * (spur - 0.6) * 90;
    const rising = Math.max(0, near + high + cut * smoothstep(120, 500, high));
    mountain += rising * (1 + ravines(bearing, range, wx, wy) * smoothstep(50, 340, rising)) * (1 - behind);
  }

  return lerp(plainHeight(east, north) + mountain, -4, lakeAt(east, north));
};

const fold: Fold = { height: 0, away: 0, side: 0, along: 0 };

export interface Macro {
  height: number;
  crest: number;
  raised: number;
}

export const macroAt = (east: number, north: number, ground: number, out: Macro): Macro => {
  const stray = 90 * smoothstep(40, 260, offGuide(east, north));
  const x = east + (fbm2(east * 0.0052, north * 0.0052, 2, 935) - 0.5) * stray;
  const y = north + (fbm2(east * 0.0052, north * 0.0052, 2, 936) - 0.5) * stray;
  let height = ground;
  out.crest = 0;

  for (let i = 0; i < SPINES.length; i++) {
    if (!foldAt(i, x, y, ground - 60, fold)) continue;

    const bend = (noise2(x * 0.011, y * 0.011, 937 + i) - 0.5) * 46;
    const groove = 1 - Math.abs(noise2((fold.along + bend) / 50, i * 7.3, 938) * 2 - 1);
    const flank = smoothstep(18, 85, fold.away) * (i === 0 ? smoothstep(0.2, -0.45, fold.side) : 1);
    height = softMax(fold.height - groove ** 1.4 * flank * 7.5, height, BLEND);
    if (i === 0) out.crest = 1 - smoothstep(10, 70, fold.away);
  }

  out.height = height;
  out.raised = smoothstep(4, 40, height - ground);

  return out;
};

export const swellAt = (east: number, north: number, crest: number, raised: number): number => {
  const calm = lerp(1, 0.55, crest);

  return ((fbm2(east * 0.0098, north * 0.0098, 3, 941) - 0.5) * lerp(2.2, 11, raised) + (fbm2(east * 0.031, north * 0.031, 3, 943) - 0.5) * lerp(0.7, 3.4, raised)) * calm;
};

export const ledgeAt = (east: number, north: number, height: number, slope: number, away: number): number => {
  const steep = smoothstep(0.2, 0.42, slope) * smoothstep(9, 30, away);
  if (steep <= 0) return 0;

  const patch = smoothstep(0.42, 0.66, noise2(east * 0.011, north * 0.011, 947));
  const layer = height + east * 0.035 + north * 0.012 + (fbm2(east * 0.017, north * 0.017, 2, 946) - 0.5) * 11;

  return ((noise2(layer / 5.2, 0.5, 950) - 0.5) * 3.4 + (noise2(layer / 2.3, 7.5, 951) - 0.5) * 0.9) * steep * patch;
};

const SCARP = { east: 106, north: 1611, from: 200 * DEGREE, to: 340 * DEGREE, rim: 12, drop: 8 };

const scarpAt = (east: number, north: number): number => {
  const dx = east - SCARP.east;
  const dy = north - SCARP.north;
  const range = Math.hypot(dx, dy);
  if (range > 64) return 0;

  const turn = Math.atan2(dx, dy);
  const bearing = turn < 0 ? turn + Math.PI * 2 : turn;
  const facing = smoothstep(SCARP.from, SCARP.from + 0.24, bearing) * smoothstep(SCARP.to, SCARP.to - 0.6, bearing);
  if (facing <= 0) return 0;

  const rim = SCARP.rim + (fbm2(bearing * 3.4, 1.7, 3, 943) - 0.5) * 9;

  return -SCARP.drop * facing * smoothstep(rim - 1.5, rim + 5, range) * (1 - smoothstep(rim + 15, rim + 46, range));
};

export const detailAt = (east: number, north: number, raised: number, away: number): number => {
  const rough = raised * smoothstep(5, 26, away);
  let height = (fbm2(east * 0.082, north * 0.082, 2, 945) - 0.5) * lerp(0.2, 0.85, raised);
  height += (fbm2(east * 0.043, north * 0.043, 2, 944) - 0.5) * 1.7 * rough;

  for (const mound of MOUNDS) {
    const reach = mound.reach * mound.stretch * 4 * (mound.lee ?? 1);
    if (Math.abs(east - mound.east) + Math.abs(north - mound.north) > reach) continue;

    const bend = mound.reach * mound.ragged;
    const side = east - mound.east;
    const dx = (side > 0 ? side / (mound.lee ?? 1) : side) + (fbm2(east / mound.reach, north / mound.reach, 2, 948) - 0.5) * bend;
    const dy = north - mound.north + (fbm2(east / mound.reach, north / mound.reach, 2, 949) - 0.5) * bend;
    const cos = Math.cos(mound.turn);
    const sin = Math.sin(mound.turn);
    const away = Math.hypot((dx * cos + dy * sin) / mound.stretch, -dx * sin + dy * cos) / mound.reach;
    height += mound.height * Math.exp(-(away ** mound.edge) * 1.25);
  }

  return height + scarpAt(east, north);
};

export const TRAIL_REACH = 4;

export interface TrailStroke {
  points: [number, number][];
  twin: boolean;
  strength: number;
  stony: number;
}

export const STROKES: readonly TrailStroke[] = TRAILS.map((trail) => ({ ...trail, points: traceSpots(trail.spots, 4) }));

export const strokeAt = (stroke: TrailStroke, i: number, east: number, north: number, out: TrailPoint): number => {
  const [ax, ay] = stroke.points[i];
  const [bx, by] = stroke.points[i + 1];
  const ex = bx - ax;
  const ey = by - ay;
  const t = saturate(((east - ax) * ex + (north - ay) * ey) / (ex * ex + ey * ey));
  const dx = east - ax - ex * t;
  const dy = north - ay - ey * t;
  const range = Math.hypot(dx, dy);
  const travelled = (i + t) * 4;
  const end = stroke.points.length * 4;
  const fade = smoothstep(0, 24, travelled) * (stroke.twin ? 1 : smoothstep(end, end - 24, travelled));
  const patchy = lerp(stroke.twin ? 0.55 : 0.6, 1.1, smoothstep(0.28, 0.62, noise2(travelled * 0.021, stroke.strength * 7, 951)));
  const wander = (noise2(travelled * 0.03, stroke.strength * 11, 953) - 0.5) * (stroke.twin ? 0.5 : 1.5);
  out.offset = Math.sign(ex * dy - ey * dx || 1) * range + wander;
  out.strength = Math.min(1, stroke.strength * patchy) * fade * (stroke.twin ? 1 : -1);
  out.stony = stroke.stony * fade;
  const sway = noise2(travelled * 0.024, stroke.strength * 13, 955) - 0.5;
  out.favour = Math.sign(sway) * smoothstep(0.18, 0.42, Math.abs(sway)) * 0.42;
  out.girth = noise2(travelled * 0.034, stroke.strength * 17, 957) * 0.7 + noise2(travelled * 0.11, stroke.strength * 5, 959) * 0.3;

  return range;
};

export const rutAt = (offset: number, strength: number, favour: number, girth: number): number => {
  if (strength === 0) return 0;
  if (strength < 0) return -strength * Math.exp(-((offset / ((0.42 - strength * 0.62) * (0.72 + 0.56 * girth))) ** 2));

  const share = 1 - Math.max(0, offset < 0 ? favour : -favour);

  return strength * share * Math.exp(-(((Math.abs(offset) - RUT) / (0.16 + 0.2 * girth)) ** 2));
};
