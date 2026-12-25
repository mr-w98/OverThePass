import type { Random } from '../../core/math';
import { Biome } from '../coursePlan';
import { ROAD } from '../course';
import { FloodSheet } from './FloodSheet';
import type { RoadSurvey, Target } from './RoadSurvey';
import type { SightView } from './SightView';
import { partOf } from './parts';
import { type EventPart, PartName, type RoadEvent, RoadEventKind, type StonePath, type Zone } from './types';

export type EventDraft = Omit<RoadEvent, 'id' | 'seed'>;

const LANE = -1.6;
const SETTLE = 54;
const VIEW_SPARE = 14;
const STONE_LEAD = 0.4;
const STONE_SPARE = 0.8;
const STEEPEST_ROLL = 5.7;
const BOULDER_REACH = 0.78;
const VARIANTS = 3;
const OTHER_LANE = 0.06;

interface Reading {
  readonly sight: number;
  readonly views: readonly SightView[];
}

const read = (survey: RoadSurvey, target: Target, glow: number, passing: number, shift: number): Reading | null => {
  const wanted = survey.needed(target.s, passing, shift);
  const seen = survey.sight(target, wanted, glow);
  if (seen === 0) return null;

  const sight = Math.min(seen, wanted + VIEW_SPARE);

  return { sight, views: [survey.view(target, sight)] };
};

const zoneOf = (from: number, to: number, a: number, b: number): Zone => ({ from, to, low: Math.min(a, b), high: Math.max(a, b) });

const draft = (kind: RoadEventKind, side: number, from: number, to: number, { sight, views }: Reading, rest: Partial<EventDraft>): EventDraft => ({
  kind,
  side,
  cue: from - sight,
  from,
  to,
  clear: to + SETTLE,
  pass: LANE,
  passLow: -ROAD.halfPaved,
  passHigh: ROAD.halfPaved,
  sight,
  reveal: sight,
  views,
  detour: null,
  flood: null,
  stones: [],
  parts: [],
  zones: [],
  ...rest,
});

export const draftVan = (survey: RoadSurvey, s: number, random: Random): EventDraft | null => {
  const biome = survey.biomeAt(s);
  if ((biome !== Biome.Village && biome !== Biome.Meadow) || !survey.inside(s, 26)) return null;
  if (survey.sharpest(s - 16, s + 18) > 1 / 340 || survey.sharpest(s + 18, s + 60) > 1 / 110) return null;

  const side = random.next() < 0.74 ? -1 : 1;
  const turn = random.range(0.18, 0.23);
  const away = side < 0 ? random.range(2.72, 3.02) : random.range(2.1, 2.45);
  if (Math.abs(survey.slope(s, side)) > 0.2) return null;

  const corner = away - 2.4 * Math.sin(turn) - 0.96 * Math.cos(turn);
  const pass = side < 0 ? 1.5 - corner : Math.min(LANE, corner - 1.7);
  const reading = read(survey, { s: s - 2.4, d: away * side, lift: 1.1 }, 1.35, 12.5, Math.abs(pass - LANE));
  if (!reading) return null;

  const parts: EventPart[] = [
    partOf(PartName.VanBody, s, away * side, { turn: turn * side, halfLength: 2.4, halfWidth: 0.96, height: 2.2 }),
    partOf(PartName.VanDoor, s, away * side, { turn: turn * side, halfLength: 0.37, halfWidth: 0.03, radius: 0.03, height: 1.96 }),
  ];
  const free = corner * side;

  return draft(RoadEventKind.Van, side, s - 3.6, s + 3.2, reading, {
    pass,
    passLow: side < 0 ? free : -ROAD.halfPaved,
    passHigh: side < 0 ? ROAD.halfPaved : free,
    parts,
    zones: [zoneOf(s - 9, s + 7, 1.2 * side, 7.6 * side)],
  });
};

export const draftTree = (survey: RoadSurvey, s: number, random: Random): EventDraft | null => {
  if (survey.biomeAt(s) !== Biome.Forest || !survey.inside(s, 46)) return null;
  if (survey.sharpest(s - 12, s + 14) > 1 / 260 || survey.sharpest(s + 14, s + 58) > 1 / 85) return null;

  const side = random.next() < 0.72 ? -1 : 1;
  if (Math.abs(survey.slope(s, 1)) > 0.44 || Math.abs(survey.slope(s, -1)) > 0.44) return null;

  const tip = 0.95;
  const pass = -2.8 * side;
  const reading = read(survey, { s, d: tip * side, lift: 0.45 }, 1, 11.5, Math.abs(pass - LANE));
  if (!reading) return null;

  const slant = random.range(0.6, 1.2) * (random.next() < 0.5 ? -1 : 1);
  const parts: EventPart[] = [
    partOf(PartName.Trunk, s, tip * side, { endS: s + slant, endD: 9 * side, radius: 0.21, endRadius: 0.27, height: 0.5 }),
    partOf(PartName.Stump, s + slant * 1.07, 9.6 * side, { radius: 0.3, height: 0.9 }),
    partOf(PartName.Support, s + random.range(-0.4, 0.4), -7 * side, { radius: 0.24, height: 9 }),
  ];

  for (let i = 0; i < 12; i++) {
    const a = 0.4 - 2.3 * ((i + random.range(0.15, 0.85)) / 12);
    const low = random.range(0.9, 1.45);
    parts.push(partOf(PartName.Branch, s + random.range(-1.5, 1.5), a * side, { radius: 0.16, height: 2.6, turn: random.range(0, Math.PI * 2), halfLength: low }));
  }

  for (let i = 0; i < 3; i++) {
    parts.push(partOf(PartName.Twig, s + random.range(-0.45, 0.45), (tip - 0.22 - i * 0.2) * side, { radius: 0.03, height: random.range(0.55, 0.95), turn: random.range(0, Math.PI * 2) }));
  }

  return draft(RoadEventKind.Tree, side, s - 2.2, s + 2.2, reading, {
    pass,
    passLow: side < 0 ? 0.25 : -ROAD.halfPaved - 0.6,
    passHigh: side < 0 ? ROAD.halfPaved + 0.6 : -0.25,
    parts,
    zones: [zoneOf(s - 3.4, s + 3.4, 3.5 * side, 12.5 * side), zoneOf(s - 2.6, s + 2.6, -3.5 * side, -9 * side), zoneOf(s - 11, s + 11, -3.7 * side, -5.2 * side)],
  });
};

const stonePath = (radius: number, delay: number, startS: number, startD: number, restS: number, restD: number, slowing: number): StonePath => {
  const total = Math.hypot(restS - startS, restD - startD);
  const share = (Math.abs(startD) - 4.4) / Math.abs(startD - restD);
  const slope = total * share;
  const flat = total - slope;
  const peak = Math.min(Math.sqrt(2 * STEEPEST_ROLL * slope), Math.max(3.4, Math.sqrt(2 * slowing * flat)));
  const rolling = (2 * slope) / peak;

  return { radius, delay, startS, startD, restS, restD, edge: slope, peak, rolling, total: rolling + (2 * flat) / peak };
};

interface Fall {
  readonly big: StonePath;
  readonly pass: number;
  readonly mine: boolean;
  readonly reveal: number;
  readonly reading: Reading;
}

const tumble = (survey: RoadSurvey, s: number, side: number, mine: boolean, random: Random): Fall | null => {
  const rest = mine ? -random.range(1.45, 1.9) : random.range(1.05, 1.5);
  const pass = mine ? rest + BOULDER_REACH + 1.65 : rest - BOULDER_REACH - 1.35;
  const drift = random.range(-1.4, 1.4);
  const big = stonePath(0.62, STONE_LEAD, s - drift, side * random.range(8.7, 9.5), s, rest, 6);
  const slope: Target = { s: big.startS, d: big.startD, lift: 0.9 };
  const fall = survey.reach(s, big.delay + big.total + STONE_SPARE);
  const reveal = Math.min(survey.sight(slope, fall), fall + VIEW_SPARE);
  if (reveal === 0) return null;

  const reading = read(survey, { s, d: rest, lift: 0.6 }, 1, 11, Math.abs(pass - LANE));
  if (!reading) return null;

  return { big, pass, mine, reveal, reading: { ...reading, views: [...reading.views, survey.view(slope, reveal)] } };
};

export const draftRocks = (survey: RoadSurvey, s: number, random: Random): EventDraft | null => {
  const biome = survey.biomeAt(s);
  if (biome !== Biome.Gorge && biome !== Biome.Ridge && biome !== Biome.Forest) return null;

  const left = survey.rise(s, 1) > 8 ? survey.slope(s, 1) : 0;
  const right = survey.rise(s, -1) > 8 ? survey.slope(s, -1) : 0;
  const side = left >= right ? 1 : -1;
  if (Math.max(left, right) < (biome === Biome.Gorge ? 0.38 : 0.42) || !survey.inside(s, 24)) return null;
  if (survey.sharpest(s - 10, s + 12) > 1 / 230 || survey.sharpest(s + 12, s + 56) > 1 / 60) return null;

  let fall: Fall | null = null;

  for (let i = 0; i < VARIANTS && !fall; i++) {
    fall = tumble(survey, s, side, true, random);
  }

  if (!fall && random.next() < OTHER_LANE) fall = tumble(survey, s, side, false, random);

  if (!fall) return null;

  const { big, pass, mine, reveal, reading } = fall;
  const rest = big.restD;
  const stones: StonePath[] = [big];

  for (let i = 0; i < 6; i++) {
    const at = s + random.range(-3.2, 3.2);
    const goal = random.range(-3, 3);
    const size = random.range(0.05, 0.14);
    stones.push(stonePath(size, i * 0.16 + random.range(0, 0.1), at + random.range(-1.5, 1.5), side * random.range(8.5, 11.5), at, goal, 3.2));
  }

  return draft(RoadEventKind.Rocks, side, s - 3.6, s + 3.6, reading, {
    reveal,
    pass,
    passLow: mine ? rest + BOULDER_REACH : -ROAD.halfPaved,
    passHigh: mine ? ROAD.halfPaved : rest - BOULDER_REACH,
    stones,
    parts: [partOf(PartName.Stone, s, rest, { radius: 0.62, height: 1.12 })],
    zones: [zoneOf(s - 5, s + 5, 3.6 * side, 15 * side)],
  });
};

export const draftFlood = (survey: RoadSurvey, s: number, random: Random, seed: number): EventDraft | null => {
  const biome = survey.biomeAt(s);
  if (biome !== Biome.Ridge && biome !== Biome.Meadow && biome !== Biome.Gorge) return null;

  const length = random.range(17, 22);
  const middle = s + length / 2;
  const side = survey.rise(middle, 1) >= survey.rise(middle, -1) ? 1 : -1;
  if (survey.rise(middle, side) < 3 || !survey.inside(middle, 26)) return null;
  if (survey.sharpest(s - 10, s + length + 14) > 1 / 240 || survey.sharpest(s + length + 14, s + length + 58) > 1 / 90) return null;
  if (survey.steepest(s - 6, s + length + 6) > 0.052) return null;

  const deepSide = random.next() < 0.7 ? -1 : 1;
  const pass = -deepSide * 2.1;
  const reading = read(survey, { s: s + 5, d: -1, lift: 0.1 }, 1, 12.5, Math.abs(pass - LANE));
  if (!reading) return null;

  return draft(RoadEventKind.Flood, side, s, s + length, reading, {
    pass,
    flood: new FloodSheet(seed, s, s + length, -side, deepSide),
    parts: [partOf(PartName.Ditch, middle, 5.7 * side, { halfLength: 1.6, halfWidth: 0.7 })],
    zones: [zoneOf(s - 1, s + length + 1, 3.6 * side, 8.4 * side), zoneOf(s - 1, s + length + 1, -3.6 * side, -7.4 * side)],
  });
};
