import { Random, clamp, lerp, smoothstep } from '../core/math';

export enum Biome {
  Village = 0,
  Forest = 1,
  Meadow = 2,
  Ridge = 3,
  Gorge = 4,
}

export const BIOMES = 5;

export interface Leg {
  start: number;
  end: number;
  biome: Biome;
}

export interface CurveInfo {
  start: number;
  apex: number;
  end: number;
  side: number;
  radius: number;
}

export interface Bay {
  start: number;
  end: number;
  shelterStart: number;
  shelterEnd: number;
}

export class KnotTrack {
  private readonly at: number[] = [];
  private readonly values: number[] = [];
  private cursor = 1;

  push(s: number, value: number): void {
    this.at.push(s);
    this.values.push(value);
  }

  get last(): number {
    return this.at.length ? this.at[this.at.length - 1] : 0;
  }

  get lastValue(): number {
    return this.values.length ? this.values[this.values.length - 1] : 0;
  }

  private seek(s: number): number {
    const { at } = this;
    let i = clamp(this.cursor, 1, at.length - 1);

    while (i > 1 && at[i - 1] > s) {
      i--;
    }

    while (i < at.length - 1 && at[i] < s) {
      i++;
    }

    this.cursor = i;

    return i;
  }

  sample(s: number): number {
    const { at, values } = this;

    if (s <= at[0]) return values[0];
    if (s >= this.last) return this.lastValue;

    const i = this.seek(s);

    return lerp(values[i - 1], values[i], smoothstep(at[i - 1], at[i], s));
  }

  drop(before: number): void {
    let count = 0;

    while (count < this.at.length - 4 && this.at[count + 2] < before) {
      count++;
    }

    if (count === 0) return;

    this.at.splice(0, count);
    this.values.splice(0, count);
    this.cursor = 1;
  }
}

const KAPPA_KNOTS: [number, number][] = [
  [0, 0],
  [170, 0],
  [215, -1 / 230],
  [310, -1 / 230],
  [355, 0],
  [420, 0],
  [465, 1 / 160],
  [545, 1 / 160],
  [590, 0],
  [630, 0],
  [675, -1 / 125],
  [755, -1 / 125],
  [800, 0],
  [850, 0],
  [895, 1 / 115],
  [985, 1 / 115],
  [1030, 0],
  [1070, 0],
  [1115, -1 / 95],
  [1180, -1 / 95],
  [1225, 0],
  [1290, 0],
  [1335, 1 / 150],
  [1400, 1 / 150],
  [1445, 0],
  [1560, 0],
  [1620, -1 / 320],
  [1730, -1 / 320],
  [1790, 0],
  [2050, 0],
  [2100, 1 / 260],
  [2170, 1 / 260],
  [2220, 0],
  [2310, 0],
  [2350, -1 / 78],
  [2412, -1 / 78],
  [2450, 0],
  [2508, 0],
  [2542, 1 / 55],
  [2606, 1 / 55],
  [2640, 0],
  [2690, 0],
  [2726, -1 / 64],
  [2796, -1 / 64],
  [2832, 0],
  [2868, 0],
  [2906, 1 / 72],
  [2972, 1 / 72],
  [3010, 0],
  [3046, 0],
  [3086, -1 / 88],
  [3148, -1 / 88],
  [3188, 0],
  [3230, 0],
  [3280, 1 / 150],
  [3350, 1 / 150],
  [3400, 0],
  [3540, 0],
];

const GRADE_KNOTS: [number, number][] = [
  [0, 0],
  [70, 0.004],
  [200, 0.03],
  [400, 0.045],
  [600, 0.018],
  [800, 0.055],
  [1000, 0.032],
  [1200, 0.06],
  [1400, 0.042],
  [1600, 0.03],
  [1800, 0.01],
  [1960, 0.022],
  [2100, 0],
  [2250, -0.015],
  [2340, -0.035],
  [2520, -0.022],
  [2660, -0.045],
  [2850, -0.018],
  [3000, -0.05],
  [3200, -0.028],
  [3400, -0.012],
  [3520, 0],
  [3700, 0],
];

type Side = [s: number, slope: number, rise: number];

const LEFT_KNOTS: Side[] = [
  [0, 0.03, 3],
  [400, 0.12, 7],
  [700, 0.36, 15],
  [1300, 0.3, 12],
  [1480, 0.1, 5],
  [1620, -0.12, -10],
  [1900, 0.1, 8],
  [2200, 0.28, 14],
  [2330, 0.5, 24],
  [2480, 0.72, 32],
  [2650, 0.7, 32],
  [2740, -0.4, -34],
  [2900, -0.42, -34],
  [3030, 0.5, 22],
  [3200, 0.3, 14],
  [3400, 0.12, 7],
  [3560, 0.14, 8],
  [3700, 0.14, 8],
];

const RIGHT_KNOTS: Side[] = [
  [0, 0.03, 3],
  [400, -0.08, -5],
  [700, -0.26, -14],
  [1300, -0.2, -12],
  [1480, 0.14, 7],
  [1620, 0.34, 16],
  [1900, -0.18, -14],
  [2200, -0.3, -26],
  [2330, -0.5, -42],
  [2650, -0.5, -42],
  [2750, 0.6, 28],
  [2900, 0.52, 25],
  [3030, -0.4, -30],
  [3200, -0.16, -12],
  [3400, 0.05, 4],
  [3560, 0.03, 3],
  [3700, 0.03, 3],
];

const AUTHORED_LEGS: Leg[] = [
  { start: -200, end: 430, biome: Biome.Village },
  { start: 430, end: 1400, biome: Biome.Forest },
  { start: 1400, end: 1560, biome: Biome.Meadow },
  { start: 1560, end: 2320, biome: Biome.Ridge },
  { start: 2320, end: 3230, biome: Biome.Gorge },
  { start: 3230, end: 3760, biome: Biome.Meadow },
];

const AUTHORED_END = 3760;

const FIRST_BAY: Bay = { start: 3556, end: 3660, shelterStart: 3592, shelterEnd: 3616 };

interface Character {
  length: [number, number];
  radius: [number, number];
  arc: [number, number];
  straight: [number, number];
  grade: number;
  slope: [number, number];
  rise: [number, number];
  drop: number;
  next: [Biome, number][];
}

const CHARACTER: Record<Biome, Character> = {
  [Biome.Village]: {
    length: [340, 560],
    radius: [190, 420],
    arc: [0.12, 0.35],
    straight: [60, 170],
    grade: 0.02,
    slope: [0.02, 0.07],
    rise: [2, 5],
    drop: 0.2,
    next: [[Biome.Meadow, 0.5], [Biome.Forest, 0.5]],
  },
  [Biome.Forest]: {
    length: [900, 2100],
    radius: [92, 240],
    arc: [0.28, 0.85],
    straight: [20, 130],
    grade: 0.052,
    slope: [0.16, 0.42],
    rise: [8, 18],
    drop: 0.5,
    next: [[Biome.Meadow, 0.4], [Biome.Gorge, 0.3], [Biome.Ridge, 0.3]],
  },
  [Biome.Meadow]: {
    length: [600, 1500],
    radius: [170, 520],
    arc: [0.2, 0.62],
    straight: [50, 240],
    grade: 0.028,
    slope: [0.05, 0.18],
    rise: [4, 10],
    drop: 0.45,
    next: [[Biome.Forest, 0.38], [Biome.Ridge, 0.34], [Biome.Village, 0.28]],
  },
  [Biome.Ridge]: {
    length: [900, 2000],
    radius: [130, 420],
    arc: [0.2, 0.7],
    straight: [60, 330],
    grade: 0.034,
    slope: [0.12, 0.36],
    rise: [9, 20],
    drop: 0.72,
    next: [[Biome.Gorge, 0.48], [Biome.Meadow, 0.32], [Biome.Forest, 0.2]],
  },
  [Biome.Gorge]: {
    length: [700, 1500],
    radius: [56, 125],
    arc: [0.5, 1.25],
    straight: [22, 80],
    grade: 0.052,
    slope: [0.45, 0.78],
    rise: [22, 34],
    drop: 0.6,
    next: [[Biome.Forest, 0.42], [Biome.Meadow, 0.38], [Biome.Ridge, 0.2]],
  },
};

const WIDEST_HEADING = 1.02;

export class CoursePlan {
  readonly kappa = new KnotTrack();
  readonly grade = new KnotTrack();
  readonly slopeLeft = new KnotTrack();
  readonly riseLeft = new KnotTrack();
  readonly slopeRight = new KnotTrack();
  readonly riseRight = new KnotTrack();
  readonly legs: Leg[] = [];
  readonly curves: CurveInfo[] = [];
  readonly bays: Bay[] = [];

  private readonly random: Random;
  private end = AUTHORED_END;
  private heading = 0;
  private height = 0;
  private turnSide = 1;
  private nextBay = 0;

  constructor(seed: number) {
    this.random = new Random(seed ^ 0x5bd1e995);
    this.author();
  }

  private author(): void {
    for (const [s, value] of KAPPA_KNOTS) {
      this.kappa.push(s, value);
    }

    for (const [s, value] of GRADE_KNOTS) {
      this.grade.push(s, value);
    }

    for (const [s, slope, rise] of LEFT_KNOTS) {
      this.slopeLeft.push(s, slope);
      this.riseLeft.push(s, rise);
    }

    for (const [s, slope, rise] of RIGHT_KNOTS) {
      this.slopeRight.push(s, slope);
      this.riseRight.push(s, rise);
    }

    for (let i = 1; i < KAPPA_KNOTS.length - 2; i++) {
      const [s0, k0] = KAPPA_KNOTS[i];
      const [s1, k1] = KAPPA_KNOTS[i + 1];

      if (k0 !== 0 && k0 === k1) {
        this.curves.push({ start: KAPPA_KNOTS[i - 1][0], apex: (s0 + s1) / 2, end: KAPPA_KNOTS[i + 2][0], side: Math.sign(k0), radius: Math.abs(1 / k0) });
      }
    }

    this.legs.push(...AUTHORED_LEGS);
    this.bays.push({ ...FIRST_BAY });
    this.kappa.push(AUTHORED_END, 0);

    const step = 0.5;

    for (let s = 0; s < AUTHORED_END; s += step) {
      this.heading += this.kappa.sample(s + step / 2) * step;
      this.height += this.grade.sample(s + step / 2) * step;
    }

    this.nextBay = AUTHORED_END + this.random.range(5200, 7600);
  }

  get reach(): number {
    return this.end;
  }

  extend(to: number): void {
    while (this.end < to) {
      this.addLeg();
    }
  }

  private pick(options: [Biome, number][]): Biome {
    let roll = this.random.next();

    for (const [biome, weight] of options) {
      roll -= weight;
      if (roll <= 0) return biome;
    }

    return options[0][0];
  }

  private addLeg(): void {
    const { random } = this;
    const biome = this.pick(CHARACTER[this.legs[this.legs.length - 1].biome].next);
    const character = CHARACTER[biome];
    const start = this.end;
    const finish = start + random.range(...character.length);
    let s = start + 20;

    this.shapeSides(start, finish, character);

    while (s < finish - 60) {
      if (s > this.nextBay && (biome === Biome.Meadow || biome === Biome.Forest || biome === Biome.Village)) {
        s = this.addBay(s);
        continue;
      }

      s = this.addCurve(s, character);
    }

    this.end = Math.max(finish, s + 30);
    this.kappa.push(this.end, 0);
    this.shapeGrade(start, character);
    this.legs.push({ start, end: this.end, biome });
  }

  private addCurve(from: number, character: Character): number {
    const { random } = this;
    const bias = random.next();
    const radius = lerp(character.radius[0], character.radius[1], bias * bias);
    let angle = random.range(...character.arc);
    let side = random.next() < 0.78 ? -this.turnSide : this.turnSide;

    if (this.heading + side * angle > WIDEST_HEADING) side = -1;
    if (this.heading + side * angle < -WIDEST_HEADING) side = 1;

    const room = side > 0 ? WIDEST_HEADING - this.heading : WIDEST_HEADING + this.heading;
    angle = Math.min(angle, Math.max(0.12, room));

    const ease = clamp(radius * 0.42, 28, 72);
    const arc = Math.max(8, angle * radius - ease);
    const kappa = side / radius;
    const start = from + random.range(...character.straight);
    const turned = (arc + ease) * kappa;

    this.kappa.push(start, 0);
    this.kappa.push(start + ease, kappa);
    this.kappa.push(start + ease + arc, kappa);
    this.kappa.push(start + ease * 2 + arc, 0);
    this.curves.push({ start, apex: start + ease + arc / 2, end: start + ease * 2 + arc, side, radius });

    this.heading += turned;
    this.turnSide = side;

    return start + ease * 2 + arc + 4;
  }

  private addBay(from: number): number {
    const start = from + 90;

    this.kappa.push(start - 80, 0);
    this.kappa.push(start + 200, 0);
    this.bays.push({ start, end: start + 104, shelterStart: start + 36, shelterEnd: start + 60 });
    this.nextBay = start + this.random.range(5600, 8800);

    return start + 210;
  }

  private shapeSides(start: number, finish: number, character: Character): void {
    const { random } = this;
    const outside = random.next() < 0.5 ? 1 : -1;
    let s = start + 70;

    while (s < finish - 40) {
      for (const side of [1, -1]) {
        const slope = random.range(...character.slope);
        const rise = random.range(...character.rise);
        const falls = side === outside ? random.next() < character.drop : random.next() < 0.12;
        const sign = falls ? -1 : 1;
        const depth = falls ? 1.25 : 1;
        const slopes = side > 0 ? this.slopeLeft : this.slopeRight;
        const rises = side > 0 ? this.riseLeft : this.riseRight;

        slopes.push(s, slope * sign * (falls ? 0.8 : 1));
        rises.push(s, rise * sign * depth);
      }

      s += random.range(150, 320);
    }
  }

  private shapeGrade(start: number, character: Character): void {
    const { random } = this;
    let s = Math.max(this.grade.last, start) + 90;

    while (s < this.end - 30) {
      const pull = clamp((55 - this.height) / 90, -1, 1);
      const bay = this.bays[this.bays.length - 1];
      const flat = s > bay.start - 160 && s < bay.end + 90;
      const wanted = flat ? 0 : clamp(random.range(-1, 1) * 0.75 + pull * 0.6, -1, 1) * character.grade;
      const before = this.grade.last;
      const previous = this.grade.lastValue;

      this.grade.push(s, wanted);
      this.height += ((previous + wanted) / 2) * (s - before);
      s += flat ? 90 : random.range(110, 260);
    }
  }

  drop(before: number): void {
    for (const track of [this.kappa, this.grade, this.slopeLeft, this.riseLeft, this.slopeRight, this.riseRight]) {
      track.drop(before);
    }

    while (this.legs.length > 2 && this.legs[0].end < before - 200) {
      this.legs.shift();
    }

    while (this.curves.length > 0 && this.curves[0].end < before) {
      this.curves.shift();
    }

    while (this.bays.length > 1 && this.bays[0].end < before - 400) {
      this.bays.shift();
    }
  }
}
