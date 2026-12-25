import { clamp, fbm2, hash2, lerp, noise2, saturate, smoothstep } from '../../core/math';
import { BIOMES, Biome } from '../../road/coursePlan';
import { type Course, type CourseFrame, ROAD, createFrame } from '../../road/course';

export const STRIP_COLUMNS = [-0.3, 0, 0.12, 0.32, 0.6, 0.9, 1.13, 1.4, 1.7, 1.98, 2.3, 2.6, 2.95, 3.4, 4, 4.7, 5.5, 6.5, 7.7, 9.2, 11, 13.2, 15.8, 18.4, 21, 23.6, 26, 26.8];
export const STRIP_CHUNK = 40;
export const SIDE_CHUNK = 80;
export const SIDE_REACH = 236;
export const FAR_CHUNK = 160;
export const FAR_REACH = 980;
export const SIDE_CELL = 4;

const COLUMNS = STRIP_COLUMNS.length;
const NOSE = 14;
const RIM = 20;
const SUNK = 0.055;
const OUTSIDE = [0.4, 1.1, 0.22, 0.48, 0.74];

const mouthColumn = (c: number, rim: number): number => {
  if (c <= 3) return STRIP_COLUMNS[c];
  if (c === RIM - 1) return rim - 0.3;
  if (c < RIM) return lerp(STRIP_COLUMNS[3], rim - 0.3, ((c - 3) / (RIM - 4)) ** 1.25);
  if (c === RIM) return rim + 0.02;

  return outsideColumn(c, rim);
};

const outsideColumn = (c: number, rim: number): number => {
  const k = c - RIM - 1;
  if (k >= OUTSIDE.length) return STRIP_COLUMNS[c];
  if (k < 2) return rim + OUTSIDE[k];

  return lerp(rim + OUTSIDE[1], STRIP_COLUMNS[COLUMNS - 2], OUTSIDE[k]);
};

const islandColumn = (c: number, nose: number, rim: number): number => {
  if (c <= 3) return STRIP_COLUMNS[c];
  if (c < NOSE - 1) return lerp(STRIP_COLUMNS[3], nose - 0.4, (c - 3) / (NOSE - 4));
  if (c === NOSE - 1) return nose - 0.4;
  if (c === NOSE) return nose - 0.02;
  if (c === NOSE + 1) return nose + 0.3;
  if (c < RIM - 1) return lerp(nose + 0.3, rim - 0.3, (c - NOSE - 1) / (RIM - NOSE - 2));
  if (c === RIM - 1) return rim - 0.3;
  if (c === RIM) return rim + 0.02;

  return outsideColumn(c, rim);
};

export const stripColumns = (course: Course, s: number, side: number, out: Float64Array): Float64Array => {
  out.set(STRIP_COLUMNS);
  const detour = course.detourAt(s);
  if (!detour || detour.side !== side) return out;

  const rim = detour.outerAt(s) - ROAD.halfPaved;
  const nose = detour.innerAt(s) - ROAD.halfPaved;
  const near = smoothstep(0.9, 2.4, rim);
  if (near <= 0) return out;

  const apart = smoothstep(1.3, 2.6, nose);

  for (let c = 4; c < COLUMNS - 1; c++) {
    const joined = mouthColumn(c, rim);
    const goal = apart > 0 ? lerp(joined, islandColumn(c, Math.max(nose, 1.4), rim), apart) : joined;
    out[c] = lerp(STRIP_COLUMNS[c], goal, near);
  }

  return out;
};

export const sunkBelow = (course: Course, s: number, d: number): number => {
  const detour = course.detourAt(s);

  return detour ? (SUNK + detour.slackAt(s) * 0.35) * detour.sunkAt(s, d) : 0;
};

const RELIEF: readonly number[] = [105, 165, 95, 185, 250];
const WOODED: readonly number[] = [0.4, 0.78, 0.46, 0.3, 0.6];
const TRACE_STEP = 8;

export interface Survey {
  s: number;
  d: number;
  distance: number;
}

export class Land {
  private readonly count: number;
  private readonly from: number;
  private readonly x: Float64Array;
  private readonly y: Float64Array;
  private readonly z: Float64Array;
  private readonly sin: Float64Array;
  private readonly cos: Float64Array;
  private readonly left: Float64Array;
  private readonly right: Float64Array;
  private readonly relief: Float64Array;
  private readonly wooded: Float64Array;
  private readonly point = { s: 0, d: 0 };
  private readonly weights = new Float32Array(BIOMES);

  constructor(
    readonly course: Course,
    from: number,
    to: number,
  ) {
    const start = Math.max(0, Math.max(course.windowStart, from));
    const end = Math.min(course.windowEnd - 2, to);
    this.from = Math.ceil(start / TRACE_STEP) * TRACE_STEP;
    this.count = Math.max(2, Math.floor((end - this.from) / TRACE_STEP) + 1);
    const make = (): Float64Array => new Float64Array(this.count);
    this.x = make();
    this.y = make();
    this.z = make();
    this.sin = make();
    this.cos = make();
    this.left = make();
    this.right = make();
    this.relief = make();
    this.wooded = make();
    const frame = createFrame();

    for (let i = 0; i < this.count; i++) {
      const s = this.from + i * TRACE_STEP;
      course.frameAt(s, frame);
      this.x[i] = frame.x;
      this.y[i] = frame.y;
      this.z[i] = frame.z;
      this.sin[i] = Math.sin(frame.yaw);
      this.cos[i] = Math.cos(frame.yaw);
      this.left[i] = course.sideRise(s, 1);
      this.right[i] = course.sideRise(s, -1);
      course.biomeAt(s, this.weights);

      for (let k = 0; k < BIOMES; k++) {
        this.relief[i] += this.weights[k] * RELIEF[k];
        this.wooded[i] += this.weights[k] * WOODED[k];
      }
    }
  }

  locate(x: number, z: number, out: Survey): Survey {
    let best = 0;
    let nearest = Infinity;

    for (let i = 0; i < this.count; i++) {
      const dx = x - this.x[i];
      const dz = z - this.z[i];
      const distance = dx * dx + dz * dz;

      if (distance < nearest) {
        nearest = distance;
        best = i;
      }
    }

    out.s = this.from + best * TRACE_STEP;
    out.distance = Math.sqrt(nearest);
    const lateral = -(x - this.x[best]) * this.cos[best] + (z - this.z[best]) * this.sin[best];
    out.d = lateral >= 0 ? out.distance : -out.distance;

    return out;
  }

  survey(x: number, z: number, out: Survey): Survey {
    this.locate(x, z, out);

    if (out.distance < 170) {
      this.course.project(x, z, out.s, this.point);
      out.s = this.point.s;
      out.d = this.point.d;
      out.distance = Math.abs(this.point.d);
    }

    return out;
  }

  height(x: number, z: number, at: Survey): number {
    if (at.distance < 132) return this.course.groundHeight(x, z, at.s);

    const far = this.farHeight(x, z, at.distance);

    if (at.distance > 212) return far;

    return lerp(this.course.groundHeight(x, z, at.s), far, smoothstep(132, 212, at.distance));
  }

  private farHeight(x: number, z: number, distance: number): number {
    let sum = 0;
    let total = 0;
    let relief = 0;

    for (let i = 0; i < this.count; i += 2) {
      const dx = x - this.x[i];
      const dz = z - this.z[i];
      const square = dx * dx + dz * dz;
      const range = Math.sqrt(square);
      const weight = 1 / ((square + 1600) * (range + 40));
      const lateral = clamp(((-dx * this.cos[i] + dz * this.sin[i]) / (range + 1)) * 1.7, -1, 1);
      const rise = lerp(this.right[i], this.left[i], lateral * 0.5 + 0.5);
      sum += (this.y[i] + rise * Math.exp(-Math.max(0, range - 120) / 230)) * weight;
      relief += this.relief[i] * weight;
      total += weight;
    }

    const ax = x + this.course.origin.x;
    const az = z + this.course.origin.z;
    const crest = 1 - Math.abs(fbm2(ax * 0.0019, az * 0.0019, 4, 401) * 2 - 1);
    const spur = 1 - Math.abs(fbm2(ax * 0.0061 + 9, az * 0.0061, 3, 403) * 2 - 1);
    const climb = smoothstep(130, 760, distance);
    const mountain = (Math.pow(crest, 1.8) * 1.25 + spur * 0.22 - 0.34) * (relief / total) * climb;

    return sum / total + mountain + (fbm2(ax * 0.014, az * 0.014, 3, 407) - 0.5) * 20 * smoothstep(60, 240, distance);
  }

  woodedness(at: Survey): number {
    const i = clamp(Math.round((at.s - this.from) / TRACE_STEP), 0, this.count - 1);

    return this.wooded[i];
  }

  cover(x: number, z: number, at: Survey, height: number): number {
    const ax = x + this.course.origin.x;
    const az = z + this.course.origin.z;
    const near = this.course.canopyAt(at.s);
    const away = smoothstep(62, 150, at.distance);

    if (away <= 0) return near;

    const patch = fbm2(ax * 0.0052, az * 0.0052, 3, 411) * 0.72 + fbm2(ax * 0.021, az * 0.021, 2, 413) * 0.28;
    const share = this.woodedness(at);
    const cut = lerp(0.68, 0.32, share);
    const i = clamp(Math.round((at.s - this.from) / TRACE_STEP), 0, this.count - 1);
    const line = 1 - smoothstep(120, 200, height - this.y[i] + (patch - 0.5) * 90);
    const far = smoothstep(cut - 0.035, cut + 0.035, patch) * line;

    return lerp(near, Math.max(far, near * (1 - smoothstep(150, 260, at.distance))), away);
  }
}

const FIELD_AXIS = 0.42;

export interface FieldInfo {
  plough: number;
  crop: number;
}

export const fieldAt = (course: Course, x: number, z: number, at: Survey, slope: number, out: FieldInfo): FieldInfo => {
  out.plough = 0;
  out.crop = 0;
  const leg = course.legAt(at.s);
  if (leg.biome !== Biome.Village && leg.biome !== Biome.Meadow) return out;
  if (at.distance < 27 || at.distance > 230) return out;

  const ax = x + course.origin.x;
  const az = z + course.origin.z;
  const u = ax * Math.cos(FIELD_AXIS) + az * Math.sin(FIELD_AXIS);
  const v = -ax * Math.sin(FIELD_AXIS) + az * Math.cos(FIELD_AXIS);
  const row = Math.floor(v / 58);
  const shifted = u + hash2(row, 7, 611) * 90;
  const column = Math.floor(shifted / 96);
  const roll = hash2(column, row, 613);
  const share = leg.biome === Biome.Village ? 0.62 : 0.26;
  if (roll > share) return out;

  const fu = shifted / 96 - column;
  const fv = v / 58 - row;
  const inside = smoothstep(0.012, 0.03, fu) * smoothstep(0.988, 0.97, fu) * smoothstep(0.02, 0.05, fv) * smoothstep(0.98, 0.95, fv);
  const flat = 1 - smoothstep(0.16, 0.3, slope);
  const weight = inside * flat * smoothstep(27, 32, at.distance);

  if (roll < share * 0.5) {
    out.plough = weight;
  } else if (roll < share * 0.78) {
    out.crop = weight;
  }

  return out;
};

export interface Rill {
  side: number;
  width: number;
  path: (d: number) => number;
}

export const rillAt = (course: Course, index: number): Rill | null => {
  const seed = course.seed % 8191;
  const middle = index * STRIP_CHUNK + 12 + hash2(index, seed, 701) * 16;
  const { biome } = course.legAt(middle);
  const chance = biome === Biome.Gorge ? 0.42 : biome === Biome.Forest ? 0.14 : biome === Biome.Ridge ? 0.18 : 0;
  if (hash2(index, seed, 703) > chance) return null;

  if (course.eventAt(middle)) return null;

  const side = course.sideRise(middle, 1) > course.sideRise(middle, -1) ? 1 : -1;
  if (course.sideRise(middle, side) < 4 || course.sideSlope(middle, side) < 0.3) return null;

  for (const bay of course.bays) {
    if (middle > bay.start - 20 && middle < bay.end + 20) return null;
  }

  const phase = hash2(index, seed, 705) * 60;

  return {
    side,
    width: 0.7 + hash2(index, seed, 707) * 0.9,
    path: (d) => middle + (noise2(d * 0.17 + phase, 3.1, 709) - 0.5) * 9 + (noise2(d * 0.6 + phase, 5.7, 711) - 0.5) * 1.5,
  };
};

export interface Disc {
  x: number;
  z: number;
  radius: number;
}

export const inBay = (course: Course, s: number, d: number, margin = 0): boolean => {
  for (const bay of course.bays) {
    if (s > bay.start + 4 - margin && s < bay.end - 8 + margin && d < -2 && d > -22 - margin) return true;
  }

  return false;
};

export const insideDisc = (discs: readonly Disc[], x: number, z: number, margin: number): boolean => {
  for (const disc of discs) {
    const dx = x - disc.x;
    const dz = z - disc.z;
    const reach = disc.radius + margin;
    if (dx * dx + dz * dz < reach * reach) return true;
  }

  return false;
};

export const openness = (course: Course, s: number, weights: Float32Array): number => {
  course.biomeAt(s, weights);

  return saturate(weights[Biome.Ridge] + weights[Biome.Gorge] * 0.86 + weights[Biome.Meadow] * 0.18);
};

export const fieldGrowth = (course: Course, x: number, z: number, forest: number, open: number): number => {
  const patch = 0.62 + 0.5 * noise2((x + course.origin.x) * 0.062, (z + course.origin.z) * 0.062, 139);

  return lerp(1, 0.5, open) * lerp(1, 0.5, forest) * patch;
};

const EDGE_FRAME = createFrame();
const LINE_COLUMNS = new Float64Array(COLUMNS);

const bentHeight = (course: Course, line: number, side: number, beyond: number): number => {
  const columns = stripColumns(course, line, side, LINE_COLUMNS);
  let c = 0;

  while (c < COLUMNS - 3 && columns[c + 1] < beyond) {
    c++;
  }

  const { x, z, yaw } = course.frameAt(line, EDGE_FRAME);
  const edge = side > 0 ? course.pavedLeft() : course.pavedRight(line);
  const across = saturate((beyond - columns[c]) / Math.max(1e-3, columns[c + 1] - columns[c]));
  const at = (column: number): number => {
    const lateral = (edge + column) * side;
    const height = Math.abs(lateral) <= 13 ? course.crossHeight(line, lateral) : course.groundHeight(x - Math.cos(yaw) * lateral, z + Math.sin(yaw) * lateral, line);

    return height - sunkBelow(course, line, lateral);
  };
  const near = at(columns[c]);

  return lerp(near, at(columns[c + 1]), across);
};

export const drawnHeight = (course: Course, x: number, z: number, s: number, d: number): number => {
  const side = d >= 0 ? 1 : -1;
  const paved = side > 0 ? course.pavedLeft() : course.pavedRight(s);
  const beyond = Math.abs(d) - paved;
  if (beyond <= 0) return course.crossHeight(s, d, course.frameAt(s, EDGE_FRAME));

  const last = STRIP_COLUMNS.length - 2;
  let height = -Infinity;
  const bent = course.detourAt(s)?.side === side;

  if (beyond <= STRIP_COLUMNS[last]) {
    let c = 0;

    while (c < last - 1 && STRIP_COLUMNS[c + 1] < beyond) {
      c++;
    }

    const across = (beyond - STRIP_COLUMNS[c]) / (STRIP_COLUMNS[c + 1] - STRIP_COLUMNS[c]);
    const row = Math.floor(s);
    const at = (line: number): number => {
      if (bent) return bentHeight(course, line, side, beyond);

      const frame = course.frameAt(line, EDGE_FRAME);
      const edge = side > 0 ? course.pavedLeft() : course.pavedRight(line);
      const { x: fx, z: fz, yaw } = frame;
      const heights = [STRIP_COLUMNS[c], STRIP_COLUMNS[c + 1]].map((column) => {
        const lateral = (edge + column) * side;
        if (Math.abs(lateral) <= 13) return course.crossHeight(line, lateral, course.frameAt(line, EDGE_FRAME));

        return course.groundHeight(fx - Math.cos(yaw) * lateral, fz + Math.sin(yaw) * lateral, line);
      });

      return lerp(heights[0], heights[1], across);
    };

    height = lerp(at(row), at(row + 1), s - row);
  }

  if (beyond > 19.5 + SIDE_CELL * 1.5) {
    const ax = x + course.origin.x;
    const az = z + course.origin.z;
    const gx = Math.floor(ax / SIDE_CELL);
    const gz = Math.floor(az / SIDE_CELL);
    const u = ax / SIDE_CELL - gx;
    const v = az / SIDE_CELL - gz;
    const corner = (i: number, j: number): number => course.groundHeight((gx + i) * SIDE_CELL - course.origin.x, (gz + j) * SIDE_CELL - course.origin.z, s);
    const [a, b, e, f] = [corner(0, 0), corner(1, 0), corner(0, 1), corner(1, 1)];
    const flip = (((gx + gz) % 2) + 2) % 2 === 1;
    const lattice = flip ? (u + v < 1 ? a + (b - a) * u + (e - a) * v : f + (e - f) * (1 - u) + (b - f) * (1 - v)) : u > v ? a + (b - a) * u + (f - b) * v : a + (e - a) * v + (f - e) * u;
    height = Math.max(height, lattice);
  }

  return height;
};

export const vergeGrowth = (course: Course, s: number, side: number, beyond: number, forest: number, open: number, frame: CourseFrame): number => {
  const start = smoothstep(0.85, 1.9, beyond + (noise2(s * 0.7, side * 11 + beyond * 0.8, 131) - 0.5) * 1.1);
  const patch = 0.62 + 0.5 * noise2(s * 0.09, side * 5 + beyond * 0.12, 137);
  let height = lerp(1, 0.5, open) * lerp(1, 0.5, forest) * patch;

  const inside = saturate((frame.kappa * side - 0.004) / 0.008);
  height *= 1 - 0.38 * inside * (1 - smoothstep(6, 12, beyond));

  if (side < 0) {
    for (const bay of course.bays) {
      const near = smoothstep(bay.start - 8, bay.start + 4, s) * (1 - smoothstep(bay.end - 8, bay.end + 4, s));
      height *= 1 - near * (1 - smoothstep(6.5, 9, beyond));
    }
  }

  return clamp(height * start, 0, 1);
};
