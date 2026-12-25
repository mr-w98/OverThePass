import { clamp, damp, lerp, saturate, smoothstep } from '../../core/math';
import type { RideState } from '../../core/types';
import { MOUNT, holdAt, holdOf } from '../creature/holds';
import type { Hunt } from './Act';
import { HAUL, SHAKE, SNATCH } from './tuning';
import { Attack, CueKind, type Haul, Phase } from './types';

export enum Hold {
  Clinging = 0,
  Shaken = 1,
  Taken = 2,
}

const BACK = [
  [0, 1.62],
  [0.1, 1.3],
  [0.45, 1.36],
  [0.74, 1.22],
  [1, 1.04],
] as const;
const ASIDE = [
  [0, 0.26],
  [0.1, 0.4],
  [0.45, 0.4],
  [0.74, 0.2],
  [1, 0.08],
] as const;
const PERCH = 0.42;
const EVEN = 1.053;
const SLOWEST = 0.62;
const QUICKENS = 0.76;
const SWAY = 26;
const STILLS = 3.4;
const FLUNG = 2.3;
const WIDEST = 0.85;
const RESTING = 0.34;
const HAULED = 13;

const along = (path: readonly (readonly [climb: number, value: number])[], climb: number): number => {
  let at = 1;

  while (at < path.length - 1 && climb > path[at][0]) {
    at++;
  }

  const [[from, before], [until, after]] = [path[at - 1], path[at]];

  return lerp(before, after, smoothstep(from, until, climb));
};

export class Struggle {
  grabs = 0;

  private climb = 0;
  private loose = 0;
  private pull = 0;
  private span = SNATCH.climb as number;
  private side = 1;
  private beatAt = 0;
  private swing = 0;
  private swingRate = 0;
  private whip = 0;
  private peak = 0;
  private given = 0;
  private told = false;
  private slack = 0;
  private tide = 0;
  private despair = 0;
  private held = 0;
  private behind = 0;
  private beside = 0;
  private readonly haul: Haul = { speed: 0, drag: 0, sag: 0, twist: 0, push: 0, spin: 0, shake: 0 };

  constructor(private readonly hunt: Hunt) {}

  reset(): void {
    this.grabs = 0;
  }

  begin(from: number): void {
    const { hunt } = this;
    const { mine, prey, gait } = hunt;
    this.loose = 0;
    this.pull = 1;
    this.tide = hunt.tide;
    this.despair = smoothstep(...SNATCH.desperate, mine.time);
    this.span = Math.max(lerp(...SNATCH.shortest, this.despair), SNATCH.climb * (1 - SNATCH.tightens * this.tide) * SNATCH.tires ** this.grabs);
    this.climb = Math.min(from, this.latest());
    this.side = mine.side;
    this.swing = clamp(mine.d - prey.d - mine.side * 0.3, -WIDEST, WIDEST);
    this.swingRate = 0;
    this.whip = 0;
    this.peak = 0;
    this.given = 0;
    this.told = false;
    this.slack = 0;
    this.held = holdOf(this.climb);
    this.behind = (prey.s - mine.s) * hunt.body.way;
    this.beside = mine.d - prey.d;
    this.beatAt = mine.time + HAUL.beat[0];
    this.grabs++;
    gait.withheld = true;
    mine.attack = Attack.Snatch;
    mine.wind = 1;
    mine.strike = 1;
    hunt.turnTo(Phase.Gripping);
    hunt.tell(CueKind.Tug, 1, this.side);
    this.publish();
  }

  private latest(): number {
    const rate = (lerp(...SNATCH.spared, this.despair) * QUICKENS * EVEN) / this.span;

    return Math.max(0, ((SLOWEST + QUICKENS) * Math.exp(-rate) - SLOWEST) / QUICKENS);
  }

  step(state: Readonly<RideState>, dt: number): Hold {
    this.fight(state, dt);
    if (this.loose >= 1) return Hold.Shaken;

    const { hunt } = this;
    const eased = 1 - SHAKE.stalls * this.slack;
    this.climb = Math.min(1, this.climb + ((SLOWEST + QUICKENS * this.climb) * EVEN * eased * dt) / this.span);
    this.heave();
    this.carry(state, dt);
    this.publish();

    const held = holdOf(this.climb);
    if (held > this.held) hunt.tell(CueKind.Climb, held / 3, this.side);
    this.held = held;

    return this.climb >= 1 ? Hold.Taken : Hold.Clinging;
  }

  private fight(state: Readonly<RideState>, dt: number): void {
    const { hunt } = this;
    const rate = state.leanRate;
    const way = Math.sign(rate);
    this.slack = damp(this.slack, 0, 2.2, dt);
    this.loose = Math.max(0, this.loose - SHAKE.steadies * dt);

    if (Math.abs(rate) > SHAKE.least && way !== this.whip) {
      this.whip = way;
      this.peak = 0;
      this.given = 0;
      this.told = false;
    }

    if (way !== this.whip || Math.abs(rate) <= this.peak) return;

    this.peak = Math.abs(rate);
    const strong = smoothstep(SHAKE.least, SHAKE.full * lerp(1, SHAKE.stiff, smoothstep(...SHAKE.fast, state.speed)), this.peak) * smoothstep(...SHAKE.slow, state.speed);
    const gas = lerp(SHAKE.idle, 1, smoothstep(0.2, 0.65, state.throttle));
    const worth = SHAKE.jerk * strong * gas * (1 - SHAKE.toughens * Math.min(3, this.grabs - 1) - SHAKE.hardens * this.tide);
    if (worth <= this.given) return;

    this.loose += worth - this.given;
    this.slack = Math.max(this.slack, strong);
    this.given = worth;
    if (this.told || worth < SHAKE.jerk * 0.5) return;

    this.told = true;
    this.climb = Math.max(0, this.climb - SHAKE.slides);
    this.held = Math.min(this.held, holdOf(this.climb));
    hunt.tell(CueKind.Loosen, saturate(this.loose), this.side);
  }

  private heave(): void {
    const { hunt, side } = this;
    const { mine } = hunt;
    if (mine.time < this.beatAt) return;

    this.beatAt = mine.time + lerp(HAUL.beat[0], HAUL.beat[1], this.climb);
    this.pull = 1;
    hunt.tell(CueKind.Tug, 0.4 + 0.35 * this.climb, side);
  }

  private carry(state: Readonly<RideState>, dt: number): void {
    const { hunt, side, climb } = this;
    const { mine, prey, body, shape, gait } = hunt;
    const { way } = body;
    const firm = 1 - 0.5 * climb;
    this.swingRate += (-SWAY * this.swing - STILLS * this.swingRate - prey.sway * FLUNG * firm) * dt;
    this.swing = clamp(this.swing + this.swingRate * dt, -WIDEST, WIDEST);
    this.pull = damp(this.pull, RESTING, 5, dt);

    this.behind = damp(this.behind, along(BACK, climb), HAULED, dt);
    this.beside = damp(this.beside, side * along(ASIDE, climb) + this.swing, HAULED, dt);
    body.carry(prey.s - way * this.behind, prey.d + this.beside, Math.abs(prey.speed));
    body.tilt(lerp(-this.swing * 0.8, state.lean, smoothstep(0.2, 0.9, climb)), dt);
    mine.lift = damp(mine.lift, PERCH * smoothstep(MOUNT, 0.95, climb), 14, dt);
    body.publish(mine, dt);

    if (climb > MOUNT && !gait.airborne) gait.leap(mine, body, 0.4);

    holdAt(climb, side, mine.hand).applyMatrix4(shape.pose);
    this.drag(state.speed, dt);
  }

  private drag(speed: number, dt: number): void {
    const { haul, pull, loose, side } = this;
    const { prey, mine } = this.hunt;
    const share = (1 - 0.55 * loose) * smoothstep(1, 7, Math.abs(prey.speed));
    const bite = 1 + HAUL.bite * Math.exp(-mine.since * 4);
    haul.speed = speed;
    haul.drag = (HAUL.drag + HAUL.tug * Math.max(0, pull - RESTING)) * share * bite;
    haul.sag = HAUL.sag * (0.7 + 0.45 * pull) * bite;
    haul.push = side * HAUL.push * Math.max(0, pull - 0.5) * share;
    haul.spin = HAUL.spin * pull * share;
    haul.shake = HAUL.shake * (0.4 + 0.6 * pull);
    haul.twist = side * HAUL.twist * Math.max(0, pull - 0.5) * 2 * share;
    this.hunt.haul(haul, dt);
  }

  private publish(): void {
    const { mine } = this.hunt;
    mine.climb = this.climb;
    mine.pull = saturate(this.pull);
    mine.grip = saturate(1 - this.loose);
  }
}
