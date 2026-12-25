import { Random, clamp, lerp, smoothstep } from '../../core/math';
import { ROAD } from '../course';
import { DetourPath, type DetourTables } from './DetourPath';
import type { Place, RoadSurvey, Spot } from './RoadSurvey';
import { partOf } from './parts';
import { type EventPart, PartName, type Zone } from './types';

export interface DetourPlan {
  readonly path: DetourPath;
  readonly parts: EventPart[];
  readonly zones: Zone[];
}

interface Outline {
  readonly side: number;
  readonly from: number;
  readonly center: Float64Array;
  readonly half: Float64Array;
  readonly outer: Float64Array;
  readonly level: Float64Array;
  readonly wear: Float64Array;
  readonly terrace: { readonly from: number; readonly to: number } | null;
}

const WIDEST = 25.4;
const LONGEST = 224;
const OLD_HALF = 3.1;
const TRACK_HALF = 2.1;
const TIGHTEST = 1 / 30;
const STEEP = 0.095;
const BANK_LIMIT = 3.6;
const DEEPEST = -3.4;
const HIGHEST = 1.9;
const TRIES = 3;
const GOALS = [22, 20.6, 19, 17.4, 15.4];
const TILT = 0.1;
const GATE_LENGTH = 5;
const BLOCK_LENGTH = 1.9;
const HALL_AWAY = 10.5;
const HALL_HALF = 13;
const HALL_DEPTH = 6.9;
const COURT = 7.2;
const PASSAGE = 13.4;

const quintic = (from: number, slope: number, bend: number, length: number, t: number): number => {
  const m0 = slope * length;
  const c0 = bend * length * length;
  const t2 = t * t;
  const t3 = t2 * t;
  const t4 = t3 * t;
  const t5 = t4 * t;

  return from * (1 - 10 * t3 + 15 * t4 - 6 * t5) + m0 * (t - 6 * t3 + 8 * t4 - 3 * t5) + c0 * (0.5 * t2 - 1.5 * t3 + 1.5 * t4 - 0.5 * t5);
};

const blur = (table: Float64Array, reach: number, passes: number): Float64Array => {
  let source = table;

  for (let pass = 0; pass < passes; pass++) {
    const result = new Float64Array(source.length);

    for (let i = 0; i < source.length; i++) {
      const wide = Math.min(reach, i, source.length - 1 - i);
      let sum = 0;

      for (let k = -wide; k <= wide; k++) {
        sum += source[i + k];
      }

      result[i] = sum / (wide * 2 + 1);
    }

    source = result;
  }

  return source;
};

const finish = (survey: RoadSurvey, outline: Outline): DetourPath | null => {
  const { side, from, center, half, outer, level, wear, terrace } = outline;
  const count = center.length;
  const paved = ROAD.halfPaved;
  const make = (): Float64Array => new Float64Array(count);
  const inner = make();
  const wanted = make();
  const shelf = make();
  const apart = make();
  const aim = make();
  const bend = make();
  const lift = make();
  const tiltIn = make();
  const tiltOut = make();
  const middle = terrace ? (terrace.from + terrace.to) / 2 : 0;
  const floor = terrace ? survey.heightAt(middle) + survey.bankHeight(middle, paved * side) - 0.03 : 0;

  for (let i = 0; i < count; i++) {
    const s = from + i;
    const c = center[i];
    const flush = survey.bankHeight(s, c * side);
    inner[i] = Math.max(paved, c - half[i]);
    apart[i] = smoothstep(paved + 0.6, paved + 6.5, c - half[i]);
    const rim = Math.max(outer[i], level[i], paved + 0.5);
    shelf[i] = clamp(survey.wildHeight(s, side, rim) - survey.bankHeight(s, rim * side), DEEPEST, HIGHEST);
    wanted[i] = c > paved ? clamp(survey.wildHeight(s, side, c) - flush, DEEPEST, HIGHEST) : 0;
  }

  const drift = blur(wanted, 11, 3);
  const fall = blur(shelf, 7, 2);

  for (let i = 0; i < count; i++) {
    const s = from + i;
    const c = center[i];
    const flush = survey.bankHeight(s, c * side);
    const slope = (survey.bankHeight(s, (c + 0.5) * side) - survey.bankHeight(s, (c - 0.5) * side)) * (1 - apart[i]);
    lift[i] = flush + drift[i] * apart[i];
    tiltIn[i] = slope;
    const yard = Math.max(outer[i], level[i]) - c;
    const spread = smoothstep(half[i] + 0.4, half[i] + 3, yard);
    tiltOut[i] = slope + clamp((fall[i] - drift[i] * apart[i]) / Math.max(yard, 2), -TILT, TILT) * spread;
    if (!terrace) continue;

    const hall = smoothstep(terrace.from - 26, terrace.from, s) * (1 - smoothstep(terrace.to, terrace.to + 26, s));
    if (hall <= 0) continue;

    const edge = survey.bankHeight(s, paved * side);
    const flat = floor - survey.heightAt(s);
    lift[i] = lerp(lift[i], flat, hall);
    tiltIn[i] = lerp(slope, (flat - edge) / Math.max(1, c - paved), hall);
    tiltOut[i] = lerp(slope, 0, hall);
  }

  for (let i = 0; i < count; i++) {
    const before = Math.max(0, i - 1);
    const after = Math.min(count - 1, i + 1);
    const rate = ((center[after] - center[before]) / (after - before)) * side;
    aim[i] = Math.atan2(rate, 1 - center[i] * side * survey.kappa(from + i));
  }

  for (let i = 0; i < count; i++) {
    const s = from + i;
    const before = Math.max(0, i - 1);
    const after = Math.min(count - 1, i + 1);
    const kappa = survey.kappa(s);
    const pace = (1 - center[i] * side * kappa) / Math.max(0.3, Math.cos(aim[i]));
    bend[i] = ((aim[after] - aim[before]) / (after - before) + kappa) / Math.max(0.3, pace);
    if (Math.abs(bend[i]) > TIGHTEST || outer[i] > WIDEST) return null;

    const climb = (survey.heightAt(from + after) + lift[after] - survey.heightAt(from + before) - lift[before]) / (after - before);
    if (Math.abs(climb) > STEEP) return null;

    const rim = Math.max(level[i], outer[i]);
    if (rim < paved + 3) continue;

    const surface = lift[i] + (rim - center[i]) * tiltOut[i];
    if (Math.abs(survey.wildHeight(s, side, rim + 4) - surface) > BANK_LIMIT) return null;
  }

  const tables: DetourTables = { side, from, paved, center, half, inner, outer, level, lift, tiltIn, tiltOut, aim, bend, wear };

  return new DetourPath(tables);
};

const straightAway = (survey: RoadSurvey, start: number, side: number, length: number): Float64Array => {
  const origin: Place = { x: 0, y: 0, z: 0 };
  const place: Place = { x: 0, y: 0, z: 0 };
  survey.world(start, 0, origin);
  const yaw = survey.yawAt(start);
  const aimX = -Math.sin(yaw);
  const aimZ = -Math.cos(yaw);
  const line = new Float64Array(length);

  for (let i = 0; i < length; i++) {
    const s = start + i;
    const here = survey.yawAt(s);
    survey.world(s, 0, place);
    const forwardX = -Math.sin(here);
    const forwardZ = -Math.cos(here);
    const reach = ((place.x - origin.x) * forwardX + (place.z - origin.z) * forwardZ) / (aimX * forwardX + aimZ * forwardZ);
    const dx = origin.x + aimX * reach - place.x;
    const dz = origin.z + aimZ * reach - place.z;
    line[i] = (-dx * Math.cos(here) + dz * Math.sin(here)) * side;
  }

  return line;
};

const across = (survey: RoadSurvey, path: DetourPath, line: Float64Array, s: number, away: number, offset: number): Spot => {
  const { side, from } = path;
  const i = clamp(Math.floor(s - from), 1, line.length - 2);
  const lateral = lerp(line[i], line[i + 1], s - from - i);
  const rate = (line[i + 1] - line[i - 1]) / 2;
  const tilt = Math.atan2(rate, 1 - lateral * side * survey.kappa(s));
  const spread = away + offset;

  return { s: s - Math.sin(tilt) * spread, d: (lateral + Math.cos(tilt) * spread) * side };
};

export const buildOldRoad = (survey: RoadSurvey, start: number, side: number, seed: number): DetourPlan | null => {
  const line = straightAway(survey, start, side, LONGEST + 2);

  for (const goal of GOALS) {
    const random = new Random(seed);
    const gate = line.findIndex((value) => value >= goal + random.range(-0.3, 0.3));
    if (gate < 92 || gate > 164) continue;

    const plan = turnOff(survey, start, side, line, gate, random);
    if (plan) return plan;
  }

  return null;
};

const gentle = (survey: RoadSurvey, start: number, side: number, at: (i: number) => number, from: number, count: number): boolean => {
  for (let i = from + 4; i < count - 5; i += 5) {
    const turn = (at(i + 4) - 2 * at(i) + at(i - 4)) / 16;
    if (at(i) < -0.4 || Math.abs(turn * side + survey.kappa(start + i)) > TIGHTEST * 1.05) return false;
  }

  return true;
};

const turnOff = (survey: RoadSurvey, start: number, side: number, line: Float64Array, gate: number, random: Random): DetourPlan | null => {
  for (let i = 1; i <= gate; i++) {
    if (line[i] < line[i - 1] - 0.002) return null;
  }

  let tries = 0;

  for (let lead = 32; lead <= 58; lead += 3) {
    const leave = gate - lead;
    const slope = (line[leave + 1] - line[leave - 1]) / 2;
    const bend = line[leave + 1] - 2 * line[leave] + line[leave - 1];

    for (let run = 66; run <= 146; run += 4) {
      const count = leave + run + 1;
      if (count > LONGEST) break;

      const at = (i: number): number => (i <= leave ? line[i] : quintic(line[leave], slope, bend, run, (i - leave) / run));
      if (at(gate) + TRACK_HALF > line[gate] - GATE_LENGTH / 2 - BLOCK_LENGTH - 0.3) continue;

      if (!gentle(survey, start, side, at, leave, count)) continue;

      const center = Float64Array.from({ length: count }, (_, i) => at(i));
      const half = Float64Array.from({ length: count }, (_, i) => lerp(OLD_HALF, TRACK_HALF, smoothstep(leave - 2, leave + 22, i)));
      const yard = (i: number, close: number, gone: number): number => {
        const track = center[i] + half[i];
        if (i < leave) return track;

        const stub = Math.max(track, line[Math.min(i, gate)] + OLD_HALF);

        return lerp(stub, track, smoothstep(close, gone, i));
      };
      const outer = Float64Array.from({ length: count }, (_, i) => yard(i, gate + 1, gate + 5));
      const level = Float64Array.from({ length: count }, (_, i) => yard(i, gate + 4, gate + 17));
      const wear = Float64Array.from({ length: count }, (_, i) => smoothstep(7, 11, line[Math.min(i, gate)]) + smoothstep(leave - 4, leave + 14, i));
      const path = finish(survey, { side, from: start, center, half, outer, level, wear, terrace: null });
      if (path) return furnishOldRoad(survey, path, line, gate, leave, random);

      tries++;
      if (tries >= TRIES) return null;

      run += 12;
    }
  }

  return null;
};

const furnishOldRoad = (survey: RoadSurvey, path: DetourPath, line: Float64Array, gate: number, leave: number, random: Random): DetourPlan => {
  const { side, from } = path;
  const parts: EventPart[] = [];
  const spot = (s: number, offset: number): Spot => across(survey, path, line, s, 0, offset);
  const turnAt = (s: number): number => {
    const i = clamp(Math.floor(s - from), 1, line.length - 2);

    return Math.atan2(((line[i + 1] - line[i - 1]) / 2) * side, 1 - line[i] * side * survey.kappa(s));
  };
  const barrier = (name: PartName, s: number, low: number, high: number, height: number, radius: number): void => {
    const a = spot(s, low);
    const b = spot(s, high);
    const [first, last] = a.s <= b.s ? [a, b] : [b, a];
    parts.push(partOf(name, first.s, first.d, { endS: last.s, endD: last.d, radius, height, prop: true, turn: turnAt(s) }));
  };

  const at = from + gate;
  barrier(PartName.Gate, at, -GATE_LENGTH / 2, GATE_LENGTH / 2, 2.1, 0.12);
  barrier(PartName.Block, at - 0.5, GATE_LENGTH / 2 + 0.15, GATE_LENGTH / 2 + 0.15 + BLOCK_LENGTH, 0.62, 0.2);
  barrier(PartName.Block, at - 0.7, -GATE_LENGTH / 2 - 0.15 - BLOCK_LENGTH, -GATE_LENGTH / 2 - 0.15, 0.62, 0.2);

  const wreck = spot(at - random.range(6.4, 7.2), 1.55);
  parts.push(partOf(PartName.Wreck, wreck.s, wreck.d, { turn: turnAt(wreck.s) + side * random.range(0.05, 0.14), halfLength: 2.16, halfWidth: 0.84, height: 1.4, prop: true }));

  const lamp = spot(at - 17, OLD_HALF + 0.95);
  parts.push(partOf(PartName.Lamp, lamp.s, lamp.d, { radius: 0.13, height: 8.6, turn: turnAt(lamp.s) + (side > 0 ? Math.PI : 0), prop: true }));

  for (let i = 14; i < leave + 10; i += 15) {
    const s = from + i;
    const outside = spot(s, OLD_HALF + 0.55);
    if (path.openAt(s) > 0.8) parts.push(partOf(PartName.Post, outside.s, outside.d, { radius: 0.062, height: 1.02, turn: turnAt(s) + Math.PI, prop: true }));

    const inside = spot(s, -OLD_HALF - 0.55);
    if (path.innerAt(s) - ROAD.halfPaved > 2.4 && i < leave - 4) parts.push(partOf(PartName.Post, inside.s, inside.d, { radius: 0.062, height: 1.02, turn: turnAt(s) + Math.PI, prop: true }));
  }

  return { path, parts, zones: [] };
};

export const buildFalseShelter = (survey: RoadSurvey, hall: number, side: number, seed: number): DetourPlan | null => {
  const random = new Random(seed);
  const from = hall - 64;
  const arrive = 50;
  const depart = 76;
  const reach = 103;
  const back = 110;
  const count = 171;
  const court = COURT;
  const profile = (i: number): number => {
    if (i <= arrive) return court * smoothstep(0, arrive, i);
    if (i <= depart) return court;
    if (i <= reach) return lerp(court, PASSAGE, smoothstep(depart, reach, i));
    if (i <= back) return PASSAGE;

    return PASSAGE * (1 - smoothstep(back, count - 1, i));
  };
  const center = blur(Float64Array.from({ length: count }, (_, i) => profile(i)), 3, 2);
  center[0] = 0;
  center[count - 1] = 0;
  const half = Float64Array.from({ length: count }, (_, i) => lerp(3, 1.95, smoothstep(depart - 2, reach - 6, i)));
  const outer = Float64Array.from({ length: count }, (_, i) => center[i] + half[i]);
  const terrace = { from: hall - HALL_HALF, to: hall + HALL_HALF - 1 };
  const level = Float64Array.from({ length: count }, (_, i) => {
    const s = from + i;
    const floor = smoothstep(terrace.from - 5, terrace.from, s) * (1 - smoothstep(terrace.to, terrace.to + 5, s));

    return Math.max(outer[i], lerp(outer[i], HALL_AWAY + HALL_DEPTH, floor));
  });
  const wear = Float64Array.from({ length: count }, (_, i) => smoothstep(depart - 4, depart + 6, i) + smoothstep(reach - 14, reach - 2, i));
  const path = finish(survey, { side, from, center, half, outer, level, wear, terrace });
  if (!path) return null;

  const parts: EventPart[] = [partOf(PartName.Hall, hall, HALL_AWAY * side, { halfLength: 12.1, halfWidth: 3.3, height: 4.2, prop: true })];
  parts.push(partOf(PartName.Helmet, hall - 2.4 * side, (HALL_AWAY + 0.35) * side, { height: 0.16 }));

  for (const offset of [0, 4.9]) {
    const s = hall + 34.6 + offset;
    parts.push(partOf(PartName.Store, s, 7.1 * side, { halfLength: 2.3, halfWidth: 1.72, height: 2.6, prop: true, turn: random.range(-0.02, 0.02) }));
  }

  for (let s = hall + 26; s < hall + 50; s += 2.5) {
    parts.push(partOf(PartName.Wall, s, (path.outerAt(s) + 0.42) * side, { endS: s + 2.5, endD: (path.outerAt(s + 2.5) + 0.42) * side, radius: 0.05, height: 1.72, prop: true }));
  }

  parts.push(partOf(PartName.Board, from + 30, (path.outerAt(from + 30) + 0.9) * side, { radius: 0.055, height: 2.6, prop: true, turn: Math.PI }));

  for (const i of [26, 40]) {
    const s = from + i;
    parts.push(partOf(PartName.Post, s, (path.outerAt(s) + 0.55) * side, { radius: 0.062, height: 1.02, turn: path.aimAt(s) + Math.PI, prop: true }));
  }

  const zones: Zone[] = [{ from: hall - 15, to: hall + 15, low: Math.min(3.6 * side, 19 * side), high: Math.max(3.6 * side, 19 * side) }];

  return { path, parts, zones: [...zones, { from: hall + 24, to: hall + 48, low: Math.min(3.6 * side, 17 * side), high: Math.max(3.6 * side, 17 * side) }] };
};
