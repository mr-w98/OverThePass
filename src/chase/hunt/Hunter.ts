import { Vector3 } from 'three';
import { Random, clamp, damp, lerp, saturate, smoothstep } from '../../core/math';
import { type RideState, type Shiftable } from '../../core/types';
import { type Demand, RoadEventKind, type RoadWatch } from '../../road/events/types';
import type { Route, SurfaceMap } from '../../road/route';
import { Abreast } from './Abreast';
import type { Act, Hunt } from './Act';
import { Body } from './Body';
import { Cross } from './Cross';
import { Escape, type Ways } from './Escape';
import { Feint } from './Feint';
import { Gait, cadenceAt } from './Gait';
import { Habit } from './Habit';
import { Paw } from './Paw';
import { Pounce } from './Pounce';
import { Pressure, Threat } from './Pressure';
import { Prey } from './Prey';
import { Shape } from './Shape';
import { Sight } from './Sight';
import { Snatch } from './Snatch';
import { Sprint } from './Sprint';
import { Stamina } from './Stamina';
import { Hold, Struggle } from './Struggle';
import { Swipe } from './Swipe';
import { Throw } from './Throw';
import { blendHunt, copyHunt, createHunt, shiftHunt } from './state';
import { ABREAST, ATTACK, CROSS, FEINT, FLANK, GRIP, HARRY, LANE, PACE, PATH, POUNCE, PRESSURE, REACT, REEL, ROOM, RUN, RUSH, SNATCH, STALK, SWIPE, THROW, TOSS } from './tuning';
import { Attack, BikePiece, type Blow, CueKind, type Haul, type HuntCue, type HuntState, type HuntWorld, Limb, Phase, Reel, Struck } from './types';

export interface PursuitWatch extends RoadWatch {
  guarding?: boolean;
  demand(s: number, speed: number): Readonly<Demand>;
}

export interface HuntAids {
  leeway: number;
}

export interface HuntSeeds {
  world: number;
  event: number;
}

export interface HuntRecord {
  id: number;
  attack: Attack;
  side: number;
  begunAt: number;
  tellAt: number;
  hitAt: number;
  gap: number;
  aim: number;
  from: number;
  offset: number;
  speed: number;
  s: number;
  ways: string;
  moved: number;
  result: string;
}

const THINK_EVERY = 12;
const FIRST_GROUND = 4;
const CUES = 48;
const RECORDS = 96;
const SEAT = new Vector3(0, 0.84, 0.72);
const TURN_BACK = 2.5;
const SURE = 0.5;
const CLEAR_GAP = 12;
const FALLBACKS = [Threat.Swipe, Threat.Snatch, Threat.Feint, Threat.Paw] as const;

export class Hunter implements Hunt, Shiftable {
  readonly state: HuntState = createHunt();
  readonly cues: HuntCue[] = [];
  readonly blows: Blow[] = [];
  readonly records: HuntRecord[] = [];
  readonly aids: HuntAids = { leeway: 1 };
  readonly seeds: HuntSeeds = { world: 0, event: 0 };
  readonly body: Body;
  readonly gait: Gait;
  readonly prey = new Prey();
  readonly shape = new Shape();
  readonly stamina = new Stamina();
  readonly habit = new Habit();
  readonly escape: Escape;
  fate = new Random(1);

  private readonly sight: Sight;
  private readonly swipe = new Swipe(this);
  private readonly pounce = new Pounce(this);
  private readonly paw = new Paw(this);
  private readonly abreast = new Abreast(this);
  private readonly cross = new Cross(this);
  private readonly feint = new Feint(this);
  private readonly snatch = new Snatch(this);
  private readonly struggle = new Struggle(this);
  private readonly pressure = new Pressure();
  private readonly sprint = new Sprint();
  private readonly throw: Throw;
  private readonly before: HuntState = createHunt();
  private readonly shown: HuntState = createHunt();
  private act: Act | null = null;
  private engaged = false;
  private wakeAt = 0;
  private nextAt = 0;
  private relief = 0;
  private throwAt = 0;
  private flankSide = 1;
  private combo = false;
  private links = 0;
  private attempts = 0;
  private pounces = 0;
  private snatches = 0;
  private lurk = 10;
  private hidden = false;
  private clipped = -1;
  private trusted = 0;
  private felt = 0;
  private prowl: number = FLANK.prowl[0];
  private poised: number = FLANK.crouch[0];
  private slung: number = FLANK.sling[0];
  private harrying = false;
  private lingering = false;
  private harried = 0;
  private harryFor: number = HARRY.stay[0];
  private reelFor = 1;
  private reelFrom = 0;
  private from = 0;
  private fromS = 0;
  private fromSpeed = 0;
  private judged = true;
  private parted = false;
  private trampled = false;
  private tossed = false;
  private rise = 0;
  private tick = 0;
  private stepTime = 0;
  private stepSize = 1 / 240;
  private ids = 0;

  constructor(
    readonly route: Route,
    private readonly watch: PursuitWatch,
    private readonly world: HuntWorld,
    surface: SurfaceMap,
  ) {
    this.sight = new Sight(route);
    this.escape = new Escape(route, watch);
    this.throw = new Throw(this);
    this.body = new Body(route, (s, otherwise) => this.prey.lineAt(s, otherwise));
    this.gait = new Gait(route, surface, {
      landed: (limb, strength) => {
        this.tread(limb, strength);
      },
      slipped: (aside, strength) => {
        this.slip(aside, strength);
      },
    });
  }

  get mine(): HuntState {
    return this.state;
  }

  get tide(): number {
    return this.pressure.tide;
  }

  get film(): number {
    return this.gait.film;
  }

  set film(film: number) {
    this.gait.film = film;
  }

  reset(seed: number, state: Readonly<RideState>): void {
    const { state: mine } = this;
    this.seeds.event = seed;
    this.fate = new Random((seed ^ 0x2545f491) >>> 0);
    this.engaged = false;
    this.act = null;
    this.cues.length = 0;
    this.blows.length = 0;
    this.records.length = 0;
    this.tick = 0;
    this.combo = false;
    this.links = 0;
    this.attempts = 0;
    this.pounces = 0;
    this.snatches = 0;
    this.hidden = false;
    this.harrying = false;
    this.lingering = false;
    this.harried = 0;
    this.harryFor = HARRY.stay[0];
    this.clipped = -1;
    this.parted = false;
    this.trampled = false;
    this.tossed = false;
    this.judged = true;
    this.stamina.reset();
    this.habit.reset();
    this.prey.reset(state);
    this.throw.forget();
    copyHunt(createHunt(), mine);
    this.pressure.reset(this.fate);
    this.sprint.reset();
    this.struggle.reset();
    this.wakeAt = this.fate.range(...STALK.wake);
    this.nextAt = this.fate.range(...STALK.first);
    this.relief = 0;
    this.throwAt = 0;
    this.prowl = STALK.near;
    this.poised = this.fate.range(...FLANK.crouch);
    this.slung = this.fate.range(...FLANK.sling);
    this.flankSide = this.fate.next() < 0.5 ? 1 : -1;
    this.body.way = 1;
    this.body.place(Math.max(FIRST_GROUND, state.s - 60), LANE, 0);
    this.gait.reset(seed, mine, this.body);
    this.shape.mount(state);
    this.measure(state, 0);
    this.body.publish(mine, 0);
    copyHunt(mine, this.before);
  }

  begin(): void {
    this.engaged = true;
  }

  attend(state: Readonly<RideState>, dt: number): void {
    if (this.engaged) return;

    this.prey.observe(state, dt);
  }

  step(state: Readonly<RideState>, dt: number): void {
    const mine = this.state;
    if (!this.engaged || mine.phase === Phase.Captured) return;

    copyHunt(mine, this.before);
    this.stepTime = state.time;
    this.stepSize = dt;
    mine.time += dt;
    mine.since += dt;
    this.prey.observe(state, dt);
    this.shape.mount(state);

    if (mine.phase === Phase.Dormant) {
      this.measure(state, 0);
      if (mine.time >= this.wakeAt) this.wake(state);

      return;
    }

    this.stamina.step(dt, mine.phase !== Phase.Reeling);
    this.pressure.ease(dt);
    if (this.tick++ % THINK_EVERY === 0) this.think(state);

    this.sprint.step(mine.time, this.fate, dt);
    if (this.act && !this.prey.riding && !this.gait.airborne) this.giveUp();
    if (mine.phase === Phase.Reeling) this.recover(dt);
    else if (mine.phase === Phase.Gripping) this.hold(state, dt);
    else if (this.act) this.act.step(state, dt);
    else this.pursue(state, dt);

    const carried = (this.phase === Phase.Gripping && !mine.fallen) || (this.gait.airborne && this.phase !== Phase.Reeling);

    if (!carried) {
      if (!this.act && this.phase !== Phase.Gripping) this.giveWay(dt);
      if (this.phase !== Phase.Abreast) this.keepOff(dt);
      this.body.move(mine, dt);
    }

    this.ease(dt);
    this.gait.step(mine, this.body, dt);
    this.throw.track(state, dt);
    if (!this.act && this.phase !== Phase.Gripping) this.rest();
    this.measure(state, dt);
    this.judge();
    this.shakeOff();
    mine.pace = this.stamina.pace;
    mine.rush = this.sprint.level;
    this.watch.guarding = this.act !== this.paw && this.act !== this.feint && (this.phase === Phase.Winding || this.phase === Phase.Striking || this.phase === Phase.Gripping || this.phase === Phase.Abreast);
    this.collide();
  }

  private ease(dt: number): void {
    const { gait, act, harrying, flankSide } = this;
    const pressing = harrying && !act && (this.phase === Phase.Chasing || this.phase === Phase.Flanking);
    gait.onward = damp(gait.onward, pressing ? HARRY.onward : 0, 6, dt);
    if (act !== this.abreast) gait.inward = damp(gait.inward, pressing && flankSide < 0 ? HARRY.under : 0, 6, dt);
  }

  private get phase(): Phase {
    return this.state.phase;
  }

  private wake(state: Readonly<RideState>): void {
    const gap = this.fate.range(...STALK.from);
    this.body.place(Math.max(FIRST_GROUND, state.s - this.prey.tail - gap), LANE, Math.max(8, this.stamina.pace * 0.8));
    this.trusted = this.prey.speed;
    this.felt = this.prey.speed;
    this.gait.stand(this.state, this.body);
    this.body.publish(this.state, 0);
    this.measure(state, 0);
    copyHunt(this.state, this.before);
    this.turnTo(Phase.Chasing);
  }

  private measure(state: Readonly<RideState>, dt: number): void {
    const { state: mine, prey, body } = this;
    mine.seat.copy(SEAT).applyMatrix4(this.shape.pose);
    const gap = (prey.s - mine.s) * body.way - prey.tail;
    if (dt > 0) mine.closing = damp(mine.closing, clamp((mine.gap - gap) / dt, -30, 30), 9, dt);
    mine.gap = gap;
    mine.range = mine.position.distanceTo(prey.body(state));
    if (this.act || mine.phase === Phase.Reeling || mine.phase === Phase.Gripping) return;

    if (Math.abs(prey.d - mine.d) > 0.25) mine.side = Math.sign(mine.d - prey.d);
  }

  private think(state: Readonly<RideState>): void {
    const { state: mine, sight, body, prey } = this;
    this.pressure.tide = smoothstep(...PRESSURE.tide, mine.time);
    this.stamina.tide = this.pressure.tide;
    body.scout();
    sight.look(mine.position, mine.s, prey.body(state), prey.s, mine.range);
    mine.veil = lerp(mine.veil, sight.veil, 0.35);
    if (this.act || mine.phase === Phase.Reeling || mine.phase === Phase.Gripping) return;

    this.face();
    const near = mine.gap < (mine.phase === Phase.Flanking ? FLANK.leave : FLANK.enter);

    if (near !== (mine.phase === Phase.Flanking)) {
      if (near && Math.abs(mine.d - prey.d) < 0.9) this.flankSide = this.pickSide();
      this.turnTo(near ? Phase.Flanking : Phase.Chasing);
    }

    if (!prey.riding) return;

    const open = this.opening(ATTACK.takes);

    if (open === this.hidden) {
      this.hidden = !open;
      this.lurk = this.fate.range(...FLANK.lurk);
      if (open && this.attempts > 0) this.nextAt = Math.max(this.relief, Math.min(this.nextAt, mine.time));
    }

    this.harrying = this.harries;
    const lingering = this.harrying && this.harried < this.harryFor && mine.time < this.nextAt + HARRY.patience;
    if (this.lingering && !lingering) this.nextAt = Math.max(this.nextAt, mine.time);
    this.lingering = lingering;

    this.hasten();
    if (lingering || mine.time < this.nextAt) return;
    if (open) this.decide(state);
    else if (mine.time > this.nextAt + PRESSURE.stale) this.considerThrow(state);
  }

  private get harries(): boolean {
    const { state: mine, prey, watch, body, pressure } = this;
    const leaves = pressure.next === Threat.Pounce && !this.hidden && this.harried >= this.harryFor && mine.time > this.nextAt;
    if (this.attempts === 0 || leaves || mine.time < this.relief || prey.speed * body.way < HARRY.slowest) return false;

    const roomy = (side: number): boolean => [0, 0.9, 1.8, 2.7].every((ahead) => watch.room(prey.s + prey.speed * ahead, prey.d, side) > HARRY.room);
    if (mine.gap < HARRY.settled && Math.abs(mine.d - prey.d) > 0.9) this.flankSide = Math.sign(mine.d - prey.d);
    const { turning } = this;
    const inner = Math.sign(turning);
    if (mine.gap > 1.2 && Math.abs(turning) > HARRY.bend && inner !== this.flankSide && roomy(inner)) this.flankSide = inner;
    if (roomy(this.flankSide)) return true;
    if (mine.gap < 1.2 || !roomy(-this.flankSide)) return false;

    this.flankSide = -this.flankSide;

    return true;
  }

  private get turning(): number {
    const { prey, body } = this;

    return body.bendAt(prey.s + prey.speed * body.way * 0.5) * prey.speed ** 2 * body.way;
  }

  private get outside(): number {
    return smoothstep(...HARRY.outer, -this.turning * this.flankSide);
  }

  private get harryAt(): number {
    const { state: mine, prey } = this;
    const surge = 0.5 - 0.5 * Math.cos((this.harried / HARRY.beat) * Math.PI * 2);

    const beside = (mine.d - prey.d) * this.flankSide;
    const ahead = HARRY.leads * this.outside + HARRY.wide * clamp(beside - HARRY.aside, 0, 1);

    return lerp(FLANK.trailing, lerp(HARRY.near, HARRY.far, surge) - ahead, smoothstep(0.95, 1.35, beside));
  }

  private get keen(): boolean {
    return this.attempts > 0 || this.state.time > this.nextAt - RUSH.ahead;
  }

  private hasten(): void {
    const { state: mine, prey, sprint, fate, body } = this;
    const { gap, time } = mine;

    if (sprint.on) {
      if (-prey.accel > RUSH.braking) sprint.power = 1;
      if (gap < this.goal + RUSH.slack * 0.4) sprint.stop(time, fate);

      return;
    }

    const due = time > this.nextAt - RUSH.ahead && gap > this.goal + RUSH.slack;
    if (time < this.relief || gap < RUSH.nearest || gap > RUSH.furthest || (!due && time < sprint.readyAt)) return;

    const slows = -prey.accel > RUSH.braking && prey.speed > 4 && (this.keen || time > STALK.nearBy);
    const entering = this.keen && prey.speed * prey.speed * Math.abs(body.bendAt(prey.s + body.way * prey.speed * 0.8)) > RUSH.corner && this.often(RUSH.entries);
    if (!due && !slows && !entering) return;

    if (!due && !this.hidden) this.nextAt = Math.min(this.nextAt, time + RUSH.ahead);
    const power = slows || due ? 1 : RUSH.lesser;
    sprint.start(time, power);
    this.tell(CueKind.Rush, clamp((0.55 + gap / 50 + (slows ? 0.2 : 0)) * lerp(0.8, 1, power), 0, 1));
  }

  private get goal(): number {
    if (this.hidden) return this.lurk;

    switch (this.pressure.next) {
      case Threat.Throw:
        return this.harrying ? FLANK.gap : this.slung;

      case Threat.Pounce:
        return this.poised;

      case Threat.Snatch:
        return FLANK.tail;

      default:
        return FLANK.gap;
    }
  }

  private face(): void {
    const { body, prey } = this;
    const ahead = (prey.s - body.s) * body.way;
    if (ahead > -TURN_BACK || body.speed > 1.5 || prey.speed * body.way > 3) return;

    body.way = -body.way;
  }

  opening(seconds: number): boolean {
    const { prey, watch } = this;
    const { event } = watch.demand(prey.s, prey.speed);
    if (!event) return true;

    const reach = prey.s + Math.max(prey.speed, 4) * seconds;
    const free = (from: number, to: number): boolean => reach < from || prey.s > to;
    const scale = clamp(prey.speed / ROOM.usual, ROOM.least, 1);
    if (!event.detour) return free(event.from - ROOM.before * scale, event.to + ROOM.beyond);

    return free(event.from - ROOM.fork * scale, event.from + ROOM.parted * scale) && free(event.to - ROOM.merge * scale, event.to + ROOM.beyond);
  }

  private get margin(): number {
    const { seasoned } = this.stamina;

    return Math.max(lerp(ATTACK.margin[0], ATTACK.margin[1], smoothstep(0, 5, this.attempts)), lerp(ATTACK.margin[1], ATTACK.margin[2], seasoned));
  }

  private get easy(): number {
    return 1 - smoothstep(...ATTACK.slow, Math.abs(this.prey.speed));
  }

  windowFor({ left, right, gas }: Readonly<Ways>, least: number): number | null {
    const need = Math.min(left, right, gas);
    if (need > ATTACK.hardest) return null;

    return Math.max(least, lerp(...REACT, this.pressure.heat) + need + this.margin) + (this.aids.leeway - 1) * ATTACK.leeway;
  }

  briefest(range: readonly [number, number]): number {
    return lerp(range[0], range[1], this.pressure.heat);
  }

  private pickSide(): number {
    const { watch, prey, habit, fate } = this;
    const left = watch.room(prey.s, prey.d, 1);
    const right = watch.room(prey.s, prey.d, -1);
    const { clear } = SWIPE;
    if (left < clear + 0.3) return 1;
    if (right < clear + 0.3) return -1;
    if (habit.side !== 0 && fate.next() < habit.sure) return habit.side;

    return fate.next() < 0.5 ? 1 : -1;
  }

  private fits(threat: Threat): boolean {
    const { state: mine, prey } = this;
    const { gap } = mine;
    const beside = Math.abs(mine.d - prey.d);

    switch (threat) {
      case Threat.Swipe:
      case Threat.Feint:
        return gap < FLANK.reach && beside > 0.9 && beside < 2.4;

      case Threat.Paw:
        return gap < FLANK.reach && beside < 2.2;

      case Threat.Abreast:
        return gap < ABREAST.start;

      case Threat.Cross:
        return gap < CROSS.start;

      case Threat.Snatch:
        return gap < SNATCH.start && beside < 2.2;

      case Threat.Throw:
        return this.harrying ? gap < THROW.reaches : gap >= THROW.nearest && gap < THROW.handy && this.state.time > this.nextAt + THROW.defers;

      default:
        return gap < POUNCE.furthest && (gap > POUNCE.tight || Math.abs(prey.speed) < SWIPE.slowest);
    }
  }

  private decide(state: Readonly<RideState>): void {
    const { state: mine, prey, fate, pressure } = this;
    const slow = Math.abs(prey.speed) < SWIPE.slowest;
    if (slow && pressure.next !== Threat.Pounce) pressure.next = Threat.Pounce;

    const late = mine.time - this.nextAt;

    if (mine.gap > (slow ? ATTACK.beside : HARRY.furthest) && this.fits(pressure.next) && this.often(this.combo ? ATTACK.pressing : ATTACK.eager)) {
      if (this.start(pressure.next, state) || this.improvise(state, late)) return;
      if (pressure.next === Threat.Swipe || pressure.next === Threat.Abreast) this.flankSide = this.pickSide();
    }

    if (late < PRESSURE.stale || this.sprint.on || !this.often(PRESSURE.stale)) return;

    if (mine.gap > THROW.nearest && mine.gap < THROW.handy && pressure.next !== Threat.Throw && mine.time > this.throwAt) pressure.next = Threat.Throw;
    else pressure.swap(fate);
  }

  private improvise(state: Readonly<RideState>, late: number): boolean {
    if (this.attempts === 0 || late < ATTACK.improvises) return false;

    const planned = this.pressure.next;

    return FALLBACKS.some((threat) => threat !== planned && this.fits(threat) && this.start(threat, state));
  }

  private start(threat: Threat, state: Readonly<RideState>): boolean {
    switch (threat) {
      case Threat.Swipe:
        return this.beginSwipe(state);

      case Threat.Paw:
        return this.beginPaw();

      case Threat.Feint:
        return this.beginFeint();

      case Threat.Abreast:
        return this.beginAbreast();

      case Threat.Cross:
        return this.beginCross();

      case Threat.Snatch:
        return this.beginSnatch(state);

      case Threat.Throw:
        return this.beginThrow(state);

      default:
        return this.beginPounce(state);
    }
  }

  private often(rate: number): boolean {
    return this.fate.next() < 1 - Math.exp(-rate * THINK_EVERY * this.stepSize);
  }

  private considerThrow(state: Readonly<RideState>): void {
    const { state: mine, prey, stamina } = this;
    const slipping = mine.gap + Math.max(0, prey.speed - stamina.pace) * THROW.fetch;
    if (this.attempts === 0 || this.harrying || mine.gap < THROW.nearest || slipping > THROW.furthest || mine.time < this.throwAt || !this.often(ATTACK.throws)) return;

    this.beginThrow(state);
  }

  private open(attack: Attack, side: number, offset: number, ways: Readonly<Ways>): void {
    this.attempts++;
    this.combo = false;
    this.parted = false;
    const can = Object.entries(ways).flatMap(([way, need]) => (need < Infinity ? [`${way}${need.toFixed(2)}`] : []));
    this.note(attack, side, offset, can.join(' '));
  }

  private beginPaw(): boolean {
    const { state: mine, prey } = this;
    const side = mine.d > prey.d ? 1 : -1;
    this.pressure.began(Threat.Paw);
    this.note(Attack.Swipe, side, 0, '');
    this.act = this.paw;
    this.paw.begin(side);

    return true;
  }

  private beginFeint(): boolean {
    const { state: mine, prey, watch } = this;
    const side = mine.d > prey.d ? 1 : -1;
    if (prey.speed < SWIPE.slowest || watch.room(prey.s, prey.d, -side) < SWIPE.clear + 0.3) return false;

    this.pressure.began(Threat.Feint);
    this.act = this.feint;
    this.feint.begin(side);

    return true;
  }

  private beginAbreast(): boolean {
    const { state: mine, prey, watch, body } = this;
    if (prey.speed * body.way < ABREAST.slowest || !this.opening(ABREAST.needs)) return false;

    const near = mine.gap > 1.2 ? this.flankSide : Math.sign(mine.d - prey.d) || this.flankSide;
    const { way } = body;
    const turning = [0.6, 1.8, 3].reduce((sum, ahead) => sum + (body.bendAt(prey.s + way * prey.speed * ahead) * prey.speed ** 2 * way) / 3, 0);
    const sides = Math.abs(turning) > ABREAST.bend ? [Math.sign(turning)] : [near, -near];
    const side = sides.find((to) => (to === near || mine.gap > 1.2) && [0, 1.2, 2.4].every((ahead) => watch.room(prey.s + prey.speed * ahead, prey.d, to) > ABREAST.room));
    if (side === undefined) return false;

    this.pressure.began(Threat.Abreast);
    this.attempts++;
    this.combo = false;
    this.parted = false;
    this.flankSide = side;
    this.act = this.abreast;
    this.abreast.begin(side);

    return true;
  }

  private beginCross(): boolean {
    const { state: mine, prey, watch, body } = this;
    const { way } = body;
    if (prey.speed * way < CROSS.slowest || !this.opening(CROSS.needs)) return false;

    const near = mine.gap > 1.2 ? this.flankSide : Math.sign(mine.d - prey.d) || this.flankSide;
    const turning = body.bendAt(prey.s + way * prey.speed * 2.2) * prey.speed ** 2 * way;
    const side = Math.abs(turning) > CROSS.bend && mine.gap > 1.2 ? -Math.sign(turning) : near;
    if (![0, 1.2, 2.4, 3.6].every((ahead) => [1, -1].every((to) => watch.room(prey.s + prey.speed * ahead, prey.d, to) > CROSS.room))) return false;

    this.pressure.began(Threat.Cross);
    this.combo = false;
    this.parted = false;
    this.flankSide = side;
    this.act = this.cross;
    this.cross.begin(side);
    this.sprint.start(mine.time, 1);
    this.tell(CueKind.Rush, 0.9, side);

    return true;
  }

  private beginSnatch(state: Readonly<RideState>): boolean {
    const { state: mine, prey, snatch, body } = this;
    if (prey.speed < SNATCH.slowest || !this.opening(SNATCH.needs)) return false;

    const side = mine.d > prey.d ? 1 : -1;
    const ways = snatch.openings(state, side, 0);
    const window = this.windowFor(ways, this.snatches === 0 ? SNATCH.first : this.briefest(SNATCH.least));
    if (window === null) return false;

    const { beats, cadence } = this.rhythm(window, cadenceAt(body.speed));
    this.pressure.began(Threat.Snatch);
    this.snatches++;
    this.open(Attack.Snatch, side, 0, ways);
    this.act = snatch;
    snatch.begin({ side, beats, cadence });
    this.committed(snatch.tellAt, snatch.hitAt);

    return true;
  }

  private rhythm(window: number, usual: number): { beats: number; cadence: number } {
    const paceOf = (beats: number): number => clamp(beats / window, usual * 0.8, usual * 1.15);
    let beats = Math.max(2, Math.round(window * usual));
    if (beats / paceOf(beats) < window - 1e-6) beats++;

    return { beats, cadence: paceOf(beats) };
  }

  private note(attack: Attack, side: number, offset: number, ways: string): void {
    const { state: mine, prey } = this;
    mine.attack = attack;
    mine.attackId++;
    this.records.push({ id: mine.attackId, attack, side, begunAt: mine.time, tellAt: 0, hitAt: 0, gap: mine.gap, aim: 0, from: prey.d, offset, speed: prey.speed, s: prey.s, ways, moved: 0, result: '' });
    if (this.records.length > RECORDS) this.records.shift();
  }

  committed(tellAt: number, hitAt: number): void {
    const record = this.records[this.records.length - 1];
    if (!record) return;

    record.tellAt = tellAt;
    record.hitAt = hitAt;
  }

  private beginSwipe(state: Readonly<RideState>): boolean {
    const { state: mine, prey, swipe, body } = this;
    const side = mine.d > prey.d ? 1 : -1;
    const ways = swipe.openings(state, side, 0);
    const window = this.windowFor(ways, this.attempts === 0 ? SWIPE.first : this.briefest(SWIPE.least));
    if (window === null || prey.speed < SWIPE.slowest) return false;

    const whole = Math.max(...(side > 0 ? [state.damage.mirrorLeft, state.damage.leverLeft * 2] : [state.damage.mirrorRight, state.damage.leverRight * 2])) < 1;
    const bars = whole && this.fate.next() < SWIPE.bars * (1 - SWIPE.earnest * this.tide);
    const { beats, cadence } = this.rhythm(window, cadenceAt(body.speed));

    this.pressure.began(Threat.Swipe);
    this.open(Attack.Swipe, side, 0, ways);
    this.act = swipe;
    swipe.begin({ side, beats, cadence, bars });
    this.committed(swipe.tellAt, swipe.hitAt);

    return true;
  }

  private offsetFor(): number {
    const { prey, habit, fate, watch } = this;
    if (prey.weave.steady || habit.sure < SURE || fate.next() > habit.sure) return 0;

    const room = watch.room(prey.s, prey.d, habit.side);

    return room < 0.7 ? 0 : habit.side * clamp(habit.width, 0.7, Math.min(0.92, room));
  }

  private swayed(offset: number, wait: number): number {
    const { prey } = this;
    if (!prey.weave.steady) return offset;

    return clamp(prey.foresee(wait + 1.5) - prey.foresee(wait), -1.2, 1.2);
  }

  private beginPounce(state: Readonly<RideState>): boolean {
    const { state: mine, prey, pounce, escape, stamina, fate } = this;
    const offset = this.offsetFor();
    const gather = lerp(...POUNCE.gather, stamina.seasoned) * fate.range(0.85, 1.25) * (1 - 0.3 * this.easy);
    const ways = escape.survey(state, this.swayed(offset, gather), 1.7);
    const window = this.windowFor(ways, this.briefest(POUNCE.least));
    if (window === null || (mine.gap > POUNCE.near && stamina.pace + POUNCE.burst < prey.speed * this.body.way)) return false;

    const side = Math.sign(offset) || (mine.d > prey.d ? 1 : -1);
    this.pressure.began(Threat.Pounce);
    this.open(Attack.Pounce, side, offset, ways);
    this.act = pounce;
    pounce.begin({ side, gather, window, flight: fate.range(...POUNCE.flight), offset, grace: POUNCE.grace * lerp(1, POUNCE.spared, smoothstep(...POUNCE.lesson, this.pounces)) });
    this.pounces++;
    this.committed(pounce.tellAt, pounce.hitAt);

    return true;
  }

  private beginThrow(state: Readonly<RideState>): boolean {
    const { state: mine, body, watch, world, fate, escape, prey } = this;
    const { speed } = body;
    let post = null;

    const near = mine.gap < THROW.reaches;

    for (const side of near ? [Math.sign(mine.d - prey.d) || 1] : fate.next() < 0.5 ? [1, -1] : [-1, 1]) {
      const across = Math.abs(side * RUN.edge - mine.d) / THROW.across;
      const found = world.post(mine.s + speed * ((near ? THROW.fronts : THROW.lead) + across), side, speed * THROW.search + 6);
      if (found && (!post || found.s < post.s) && Math.abs(watch.lineAt(found.s, mine.d) - mine.d) < 1) post = found;
    }

    if (!post || body.way < 0) return false;

    const offset = this.offsetFor();
    this.pressure.began(Threat.Throw);
    this.open(Attack.Throw, Math.sign(post.d), offset, escape.survey(state, offset, 1.7));
    this.act = this.throw;
    this.throw.begin({ post, near, offset, drag: fate.range(...THROW.drag), window: this.briefest(THROW.least) });
    this.throwAt = mine.time + fate.range(...THROW.rest);
    this.sprint.stop(mine.time, fate);

    return true;
  }

  private judge(): void {
    const { state: mine, act, prey } = this;
    const record = this.records[this.records.length - 1];
    if (!record || record.tellAt === 0 || !Number.isFinite(record.hitAt)) return;

    if (act && mine.time - this.stepSize < record.tellAt && mine.time >= record.tellAt) {
      this.from = prey.d;
      this.fromS = prey.s;
      this.fromSpeed = prey.speed;
      record.side = mine.side;
      record.from = prey.d;
      record.speed = prey.speed;
      record.s = prey.s;
      record.gap = mine.gap;
      this.judged = false;
    }

    if (this.judged || mine.time < record.hitAt) return;

    this.judged = true;
    record.aim = mine.aim;
    record.moved = prey.d - this.from;
    this.habit.note(record.moved, (prey.s - this.fromS - this.fromSpeed * (record.hitAt - record.tellAt)) * this.body.way, record.side);
  }

  private pursue(state: Readonly<RideState>, dt: number): void {
    const { state: mine, body, prey, stamina, watch } = this;
    const { bend } = body;

    if (!prey.riding) {
      this.stalk(state, dt);

      return;
    }

    const near = 1 - smoothstep(FLANK.leave, 18, mine.gap);
    const bent = clamp(bend * 60, -1, 1);
    const road = body.base + (1 - Math.abs(bent)) * 0.7 + (bent - LANE * Math.abs(bent) * 0.4) * RUN.inside * 0.62;
    const beside = prey.d + this.flankSide * (this.harrying ? HARRY.aside - HARRY.closer * this.outside : this.pressure.next === Threat.Snatch ? SNATCH.aside : FLANK.aside);
    const line = watch.lineAt(mine.s, lerp(road, beside, near));
    const middle = body.base - LANE;
    body.steer(clamp(line, middle - RUN.edge, middle + RUN.edge), dt, 1 + near * 0.35 + mine.rush * 0.4);

    const rider = prey.speed * body.way;
    let wanted = Math.min(stamina.pace, body.limit);
    this.trusted = damp(this.trusted, rider, FLANK.lag, dt);
    this.felt = damp(this.felt, rider, FLANK.reflex, dt);

    if (this.sprint.on) {
      const surplus = clamp((mine.gap - this.goal) * RUSH.eager, RUSH.least * this.sprint.power, RUSH.most * this.sprint.power);
      wanted = Math.max(wanted, Math.min(rider + surplus, body.limit * RUSH.grip, RUSH.fastest + PACE.frenzy * this.pressure.tide));
      stamina.spend(RUSH.tiring * dt);
    } else if (this.attempts === 0 && mine.time < this.nextAt - RUSH.ahead) {
      const stalked = lerp(STALK.from[0], STALK.near, smoothstep(this.wakeAt, STALK.nearBy, mine.time));
      wanted = Math.min(body.limit, Math.max(6, this.trusted + (mine.gap - stalked) * 0.9));
    }

    if (this.harrying && mine.gap < this.goal + 9) {
      if (mine.gap < HARRY.counts) this.harried += dt;
      wanted = Math.min(Math.max(wanted, rider + HARRY.gains), Math.max(0, rider + (mine.gap - this.harryAt) * HARRY.urge));
    } else if (mine.gap < this.goal + 9) {
      const drawn = smoothstep(this.nextAt - FLANK.creep, this.nextAt - FLANK.creep * 0.4, mine.time);
      const poised = lerp(Math.max(this.prowl, this.goal), this.goal, drawn);
      const hold = !this.hidden && Math.abs(mine.d - prey.d) < FLANK.behind ? Math.max(poised, FLANK.trailing) : poised;
      wanted = Math.min(wanted, Math.max(0, lerp(this.felt, rider, mine.rush * 0.6) + (mine.gap - hold) * FLANK.urge));
    }

    const strays = mine.time < this.relief && mine.gap > RUSH.strays && prey.speed > SWIPE.slowest;
    if (strays) wanted = Math.min(body.limit, Math.max(wanted, rider + RUSH.least));
    if (this.overshot) wanted = Math.max(wanted, rider + FLANK.stroll);

    body.drive(wanted, dt, Math.max(this.harrying || strays ? HARRY.push : 1, lerp(1, RUSH.push, mine.rush)));
  }

  private get overshot(): boolean {
    const { state: mine, prey } = this;

    return Math.abs(prey.speed) < SWIPE.slowest && mine.gap <= ATTACK.beside && mine.gap + prey.tail > -TURN_BACK;
  }

  private stalk(state: Readonly<RideState>, dt: number): void {
    const { state: mine, body, prey } = this;
    const side = mine.d > prey.d ? 1 : -1;
    const ready = prey.downFor > GRIP.mercy;
    body.steer(prey.d + side * 1.3, dt, 0.8);
    body.drive(clamp((mine.gap - GRIP.waits) * 1.8, 0, Math.min(this.stamina.pace, body.limit, 14)), dt);
    if (!ready || Math.abs(mine.gap) > GRIP.reach) return;

    mine.fallen = true;
    mine.side = side;
    this.act = null;
    this.shape.mount(state);
    this.capture();
  }

  private giveUp(): void {
    this.throw.release();
    this.gait.withheld = false;
    if (this.act) this.finish('fell');
  }

  private rest(): void {
    const { state: mine, body } = this;
    this.route.toWorld(mine.s + body.way * 0.45, mine.d - body.way * 0.4, mine.hand);
    mine.hand.y += 0.35;
    mine.wind = 0;
    mine.strike = 0;
  }

  private collide(): void {
    const { state: mine, watch, act, fate } = this;
    if (act || mine.gap < ROOM.clip || (mine.phase !== Phase.Chasing && mine.phase !== Phase.Flanking)) return;

    const { event } = watch.demand(mine.s, mine.speed);
    if (!event || event.id === this.clipped || Math.abs(mine.s - (event.from + event.to) / 2) > 1) return;

    this.clipped = event.id;
    if (event.detour || event.kind === RoadEventKind.Flood || fate.next() > ROOM.clumsy) return;

    mine.side = Math.sign((event.passLow + event.passHigh) / 2 - mine.d) || 1;
    this.reel(Reel.Stumble);
  }

  private giveWay(dt: number): void {
    const { body, prey, state: mine } = this;
    const ahead = (mine.s - prey.s) * Math.sign(prey.speed || 1);
    if (!prey.riding || ahead < -PATH.behind || ahead > PATH.sight) return;

    const until = (ahead - PATH.length) / Math.max(1, Math.abs(prey.speed) - body.speed * Math.sign(prey.speed * body.way || 1));
    if (until > PATH.warning || Math.abs(prey.speed) < 1.5) return;

    const coming = prey.d + prey.drift * clamp(until, 0, 0.5);
    const apart = mine.d - coming;
    const side = Math.abs(apart) > 0.08 ? Math.sign(apart) : this.watch.room(mine.s, mine.d, 1) > this.watch.room(mine.s, mine.d, -1) ? 1 : -1;
    const lacking = PATH.berth - Math.abs(apart);
    if (lacking > 0) body.yield(side * Math.min(PATH.fastest, 1.2 + lacking * 4.5), dt);
    if (ahead < -PATH.rear || ahead > PATH.length || Math.abs(mine.d - prey.d) > PATH.touch) return;

    this.trample(side);
  }

  private keepOff(dt: number): void {
    const { body, prey, state: mine } = this;
    const apart = mine.d - prey.d;
    if (!prey.riding || Math.abs(apart) > PATH.elbow || mine.gap > PATH.off || mine.gap < -prey.tail - 0.4) return;

    const most = Math.max(0, prey.speed * body.way + (mine.gap - PATH.off) * 5);
    if (body.speed > most) body.speed = damp(body.speed, most, 14, dt);
    body.yield((Math.sign(apart) || 1) * 1.6, dt);
  }

  private trample(side: number): void {
    const { body, prey, state: mine } = this;
    const deep = 1 - Math.abs(mine.d - prey.d) / PATH.touch;
    body.shunt(prey.d + side * PATH.touch);
    body.drift = side * PATH.fastest;
    if (this.trampled || Math.abs(prey.speed) < 4) return;

    this.trampled = true;
    this.strikeRider(deep > 0.45 ? Struck.Body : Struck.Graze, BikePiece.None, side, lerp(0.35, 0.8, deep), [side * 0.5, 0.35, 0.55]);
  }

  private shakeOff(): void {
    const { state: mine } = this;
    if (!this.parted || mine.gap < CLEAR_GAP || this.act) return;

    this.parted = false;
    this.tell(CueKind.Clear, 1);
  }

  private slip(aside: number, strength: number): void {
    const { body } = this;
    body.lurch(aside * lerp(0.5, 1.3, strength));
    body.speed *= 1 - 0.05 * strength;
    this.tell(CueKind.Stumble, 0.25 + 0.2 * strength, aside);
  }

  reel(kind: Reel, tossed = false): void {
    const { state: mine, body, stamina, fate, gait, prey } = this;
    const tumble = kind === Reel.Tumble;
    const { seasoned } = stamina;
    this.act = null;
    mine.reel = kind;
    mine.fall = 0;
    this.reelFrom = body.speed;
    this.parted = true;
    this.trampled = false;
    const [slow, quick] = tumble ? REEL.tumble : REEL.stumble;
    const hard = tumble ? smoothstep(REEL.soft, REEL.hard, body.speed) : 1;
    this.reelFor = lerp(slow, quick, tumble ? seasoned : this.pressure.heat) * lerp(REEL.light, 1, hard);
    if (tumble) stamina.collapse(hard);
    else stamina.spend(REEL.spent);

    const away = Math.sign(mine.d - prey.d) || mine.side;
    body.lurch(away * (tossed ? TOSS.aside : tumble ? 1.9 : 1.4));
    this.tossed = tossed;
    this.rise = tossed ? TOSS.up : 0;
    mine.lift = tossed ? TOSS.from : 0;
    gait.airborne = tumble;
    this.sprint.stop(mine.time, fate);

    if (tumble) {
      this.relief = mine.time + this.pressure.breathe(mine.time, fate) + (tossed ? TOSS.airs * this.pressure.tide : 0);
      this.nextAt = Math.max(this.relief, mine.time + this.reelFor);
    } else {
      this.nextAt = Math.max(this.relief, this.nextAt, mine.time + this.reelFor);
    }

    this.turnTo(Phase.Reeling);
    if (!tossed) this.tell(tumble ? CueKind.Crash : CueKind.Stumble, tumble ? 1 : 0.8);
  }

  private recover(dt: number): void {
    const { state: mine, body, gait } = this;
    const tumble = mine.reel === Reel.Tumble;

    if (this.tossed) {
      this.rise -= TOSS.weight * dt;
      mine.lift = Math.max(0, mine.lift + this.rise * dt);
      body.drive(this.reelFrom * TOSS.keeps, dt);
      if (mine.lift > 0) return;

      this.tossed = false;
      mine.since = 0;
      this.tell(CueKind.Crash, 1);
    }

    mine.fall = clamp(mine.since / this.reelFor, 0, 1);
    const low = tumble ? 0.03 : REEL.staggers;
    const carried = tumble || mine.gap > REEL.within ? 0 : REEL.carries * (1 - smoothstep(...REEL.checks, mine.fall));
    body.drive(this.reelFrom * lerp(1, low, smoothstep(tumble ? 0 : 0.2, tumble ? 0.5 : 0.8, mine.fall)) + carried, dt, carried > 0 ? RUSH.push : 1);
    body.coast(2.2, dt);
    if (gait.airborne && mine.fall > 0.72) gait.stand(mine, body);
    if (mine.fall < 1) return;

    mine.reel = Reel.None;
    mine.fall = 0;
    this.turnTo(Phase.Chasing);
  }

  seize(): void {
    const { state: mine, prey } = this;
    this.act = null;

    if (!mine.fallen && prey.riding) {
      const off = saturate(Math.abs(prey.d - mine.d) / 0.69);
      this.tell(CueKind.Grab, 1);
      this.grasp(lerp(SNATCH.caught[1], SNATCH.caught[0], off));

      return;
    }

    this.gait.withheld = true;
    mine.grip = 0;
    this.turnTo(Phase.Gripping);
    this.tell(CueKind.Grab, 1);
  }

  clasp(): void {
    this.act = null;
    this.grasp(0);
  }

  haul(haul: Readonly<Haul>, dt: number): void {
    this.world.haul(haul, dt);
  }

  private grasp(from: number): void {
    const record = this.records[this.records.length - 1];
    if (record) record.result = 'caught';
    this.sprint.stop(this.state.time, this.fate);
    this.struggle.begin(from);
  }

  private hold(state: Readonly<RideState>, dt: number): void {
    const { prey } = this;

    if (!prey.riding) {
      this.letGo('fell', Reel.Stumble);

      return;
    }

    const held = this.struggle.step(state, dt);

    if (held === Hold.Shaken) {
      this.tell(CueKind.Slip, 1);
      this.letGo('shaken', Reel.Tumble, true);
    } else if (held === Hold.Taken) {
      this.capture();
    }
  }

  private capture(): void {
    const { state: mine } = this;
    const record = this.records[this.records.length - 1];
    if (record && !mine.fallen) record.result = 'captured';
    mine.grip = 1;
    this.turnTo(Phase.Captured);
    this.tell(CueKind.Capture, 1);
    this.watch.guarding = false;
  }

  private letGo(result: string, reel: Reel, tossed = false): void {
    const { state: mine, gait } = this;
    const record = this.records[this.records.length - 1];
    if (record) record.result = result;
    mine.grip = 0;
    mine.pull = 0;
    mine.climb = 0;
    mine.lift = 0;
    gait.airborne = false;
    gait.withheld = false;
    this.finish(result);
    this.reel(reel, tossed);
  }

  take(id: number): void {
    this.world.take(id);
  }

  acting(act: Act): boolean {
    return this.act === act;
  }

  finish(result: string): void {
    const { state: mine, stamina, fate, prey } = this;
    const record = this.records[this.records.length - 1];
    if (record && record.result === '') record.result = result;

    this.act = null;
    this.gait.hurry = 1;
    this.gait.inward = 0;
    this.harried = 0;
    this.gait.onward = 0;
    const evaded = result === 'miss' || result === 'graze';
    if (evaded || result === 'shaken') this.pressure.learn(true);
    if (result === 'hit') this.pressure.learn(false);
    const { heat, tide, spent } = this.pressure;
    const chained = evaded && this.links < 1 + Math.round(PRESSURE.links * tide) && !spent && fate.next() < ATTACK.chains * heat;
    this.links = chained ? this.links + 1 : 0;
    this.combo = chained || (result === 'hit' && fate.next() < lerp(...ATTACK.follows, stamina.seasoned));
    mine.attack = Attack.None;
    mine.leer = 0;
    this.prowl = fate.range(...FLANK.prowl);
    this.poised = fate.range(...FLANK.crouch);
    this.slung = fate.range(...FLANK.sling);
    if (chained) this.pressure.pressOn(fate);
    else if (this.combo) this.pressure.strikeAgain(fate);
    else this.pressure.choose(mine.time, fate);

    this.harryFor = this.combo ? 0 : lerp(lerp(fate.range(...HARRY.stay), fate.range(...HARRY.brisk), heat), fate.range(...HARRY.hounds), tide);
    this.flankSide = Math.sign(mine.d - prey.d) || this.flankSide;
    this.nextAt = mine.time + (this.combo ? fate.range(...PRESSURE.pounces) : this.pressure.pause(fate)) * (1 - 0.7 * this.easy);
    if (result === 'feint') this.switchSides();
    this.turnTo(mine.gap < FLANK.leave ? Phase.Flanking : Phase.Chasing);
  }

  private switchSides(): void {
    const { state: mine, fate, prey, watch } = this;
    const other = -mine.side;
    this.harryFor = 0;
    this.nextAt = mine.time + fate.range(...FEINT.after);
    if (watch.room(prey.s, prey.d, other) < SWIPE.clear + 0.3) return;

    this.flankSide = other;
    this.sprint.start(mine.time, 0.6);
    this.tell(CueKind.Rush, 0.7, other);
  }

  turnTo(phase: Phase): void {
    this.state.phase = phase;
    this.state.since = 0;
  }

  tell(kind: CueKind, strength: number, side = this.state.side): void {
    this.tellAt(kind, strength, this.state.position, side);
  }

  tellAt(kind: CueKind, strength: number, position: Readonly<Vector3>, side = this.state.side): void {
    const { state: mine } = this;
    this.cues.push({ id: ++this.ids, kind, time: mine.time, side, strength, attack: mine.attack, limb: Limb.Hand, surface: mine.limbs[Limb.Hand].surface, water: 0, position: new Vector3().copy(position) });
    if (this.cues.length > CUES) this.cues.shift();
  }

  private tread(limb: Limb, strength: number): void {
    const { surface, water, at } = this.state.limbs[limb];
    this.tellAt(CueKind.Footfall, strength, at);
    Object.assign(this.cues[this.cues.length - 1], { limb, surface, water });
  }

  strikeRider(struck: Struck, piece: BikePiece, side: number, power: number, push: readonly [number, number, number]): void {
    const { state: mine } = this;
    const blow: Blow = { id: ++this.ids, time: mine.time, struck, attack: mine.attack, piece, side, power, push: new Vector3(...push).multiplyScalar(power) };
    this.blows.push(blow);
    this.world.knock(blow);
  }

  relocate(state: Readonly<RideState>): void {
    const { state: mine, body, stamina, prey, gait } = this;
    if (mine.phase === Phase.Captured) return;

    const gap = clamp(mine.gap, 16, 40);
    if (this.act) this.giveUp();
    prey.settle(state);
    this.shape.mount(state);
    if (!this.engaged || mine.phase === Phase.Dormant) return;

    gait.withheld = false;
    mine.attack = Attack.None;
    mine.reel = Reel.None;
    mine.fallen = false;
    mine.grip = 0;
    mine.pull = 0;
    mine.climb = 0;
    mine.leer = 0;
    mine.fall = 0;
    mine.lift = 0;
    this.sprint.reset();
    this.judged = true;
    stamina.spend(0.4);
    body.way = 1;
    body.place(Math.max(FIRST_GROUND, state.s - prey.tail - gap), LANE, Math.min(8, stamina.pace));
    gait.stand(mine, body);
    body.publish(mine, 0);
    this.rest();
    this.measure(state, 0);
    copyHunt(mine, this.before);
    this.nextAt = Math.max(this.nextAt, mine.time + 2.5);
    this.turnTo(Phase.Chasing);
  }

  glance(state: Readonly<RideState>): HuntState {
    const t = clamp(1 - (this.stepTime - state.time) / this.stepSize, 0, 1);
    blendHunt(this.before, this.state, t, this.shown);

    return this.shown;
  }

  shift(dx: number, dy: number, dz: number): void {
    for (const hunt of [this.state, this.before, this.shown]) {
      shiftHunt(hunt, dx, dy, dz);
    }

    for (const { position } of this.cues) {
      position.x += dx;
      position.y += dy;
      position.z += dz;
    }

    this.throw.shift(dx, dy, dz);
  }
}
