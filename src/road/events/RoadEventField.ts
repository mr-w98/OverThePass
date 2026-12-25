import { Vector3 } from 'three';
import { clamp, damp, lerp, smoothstep } from '../../core/math';
import { type Obstacle, RideMode, type RideState, type Shiftable } from '../../core/types';
import { type Course, ROAD } from '../course';
import { collidersOf, moveDoor, pebbleColliders } from './colliders';
import { DOOR } from './parts';
import { Stone } from './stoneMotion';
import { type Demand, EventCueKind, type EventCue, type EventObstacle, type EventPart, EventPhase, type LiveEvent, type LivePart, PartName, type RoadEvent, RoadEventKind, type RoadWatch } from './types';

export { EventPhase, type LiveEvent } from './types';

enum Guard {
  Fresh = 0,
  Held = 1,
  Spent = 2,
}

interface Entry extends LiveEvent {
  readonly stones: Stone[];
  readonly parts: LivePart[];
  readonly obstacles: EventObstacle[];
  guard: Guard;
  held: number;
  idle: number;
  registered: boolean;
  anchor: number;
}

const LANE = -ROAD.laneWidth / 2;
const MARGIN = 0.75;
const WAKE = 620;
const TOUCH = 320;
const ATTACK_TIME = 4.8;
const NEAREST_FALL = 46;
const STILL_BEFORE = 3.2;
const CUES = 32;
const BRUSH = 0.62;
const STILL = 1.5;
const PATIENCE = 6;

export class RoadEventField implements RoadWatch, Shiftable {
  readonly live: LiveEvent[] = [];
  readonly cues: EventCue[] = [];
  onObstacles: ((key: string, list: readonly Obstacle[] | null) => void) | null = null;
  guarding = false;
  clock = 0;

  private readonly entries: Entry[] = [];
  private readonly wanted = { event: null as RoadEvent | null, distance: Infinity, time: Infinity, guarded: false };
  private nextCue = 1;
  private newest = 0;

  constructor(private readonly course: Course) {}

  reset(): void {
    for (const entry of this.entries) {
      this.withdraw(entry);
    }

    this.entries.length = 0;
    this.live.length = 0;
    this.cues.length = 0;
    this.newest = 0;
    this.clock = 0;
    this.guarding = false;
  }

  liveOf(event: RoadEvent): LiveEvent | null {
    return this.live.find((item) => item.event.id === event.id) ?? null;
  }

  step(state: Readonly<RideState>, dt: number): void {
    this.clock += dt;
    this.gather(state.s);

    for (const entry of this.entries) {
      const away = Math.max(entry.event.from - state.s, state.s - entry.event.to);
      if (away > WAKE) continue;

      entry.time += dt;
      this.register(entry, away < TOUCH);
      this.watchOver(entry, state, dt);
      this.animate(entry, state, dt);
    }
  }

  private gather(s: number): void {
    const { events } = this.course;

    for (let i = events.length - 1; i >= 0; i--) {
      const event = events[i];
      if (event.id <= this.newest) break;
      if (event.from - s > WAKE) continue;

      this.admitThrough(event.id);
      break;
    }

    while (this.entries.length > 0 && events.length > 0 && this.entries[0].event.id < events[0].id) {
      this.withdraw(this.entries[0]);
      this.entries.shift();
      this.live.shift();
    }
  }

  private admitThrough(id: number): void {
    for (const event of this.course.events) {
      if (event.id <= this.newest || event.id > id) continue;

      const entry = this.create(event);
      this.entries.push(entry);
      this.live.push(entry);
      this.newest = event.id;
    }
  }

  private create(event: RoadEvent): Entry {
    const parts = event.parts.map((part): LivePart => ({ part, position: this.locate(part), touched: false, snapped: false, time: 0 }));
    const stones = event.stones.map((path, i) => new Stone(path, event.seed % 100003 + i * 37));
    const entry: Entry = {
      event,
      spot: this.voiceOf(event),
      stones,
      parts,
      phase: this.firstPhase(event),
      time: 0,
      swing: DOOR.rest,
      chosen: false,
      passed: false,
      obstacles: [],
      guard: Guard.Fresh,
      held: 0,
      idle: 0,
      registered: false,
      anchor: 0,
    };

    stones[0]?.perch(this.course);
    entry.obstacles.push(...collidersOf(parts, stones[0] ?? null));

    return entry;
  }

  private firstPhase({ kind }: RoadEvent): EventPhase {
    if (kind === RoadEventKind.Rocks) return EventPhase.Waiting;

    return kind === RoadEventKind.Tree ? EventPhase.Settled : EventPhase.Stirring;
  }

  private locate({ s, d }: EventPart): Vector3 {
    return this.course.toWorld(s, d, new Vector3());
  }

  private voiceOf(event: RoadEvent): Vector3 {
    const { kind, parts, flood, side } = event;
    const find = (name: PartName): EventPart | undefined => parts.find((part) => part.name === name);
    const at = (s: number, d: number, lift: number): Vector3 => {
      const point = this.course.toWorld(s, d, new Vector3());
      point.y += lift;

      return point;
    };

    if (kind === RoadEventKind.Van) return at(parts[0].s - 2.7, parts[0].d, 1.2);
    if (kind === RoadEventKind.Tree) return at(parts[0].s, side * 1.4, 0.5);
    if (kind === RoadEventKind.Rocks) return at(event.stones[0].startS, event.stones[0].startD, 0.6);
    if (flood) return at((flood.from + flood.to) / 2, 0, 0.05);

    const lamp = find(PartName.Lamp);
    if (lamp) return at(lamp.s, lamp.d, 7.6);

    const hall = find(PartName.Hall);

    return hall ? at(hall.s, hall.d - side * 4.6, 3.4) : at(event.from, 0, 1);
  }

  private register(entry: Entry, near: boolean): void {
    if (near === entry.registered) return;

    entry.registered = near;
    this.onObstacles?.(this.keyOf(entry), near ? entry.obstacles : null);
  }

  private refresh(entry: Entry): void {
    if (entry.registered) this.onObstacles?.(this.keyOf(entry), entry.obstacles);
  }

  private withdraw(entry: Entry): void {
    if (entry.registered) this.onObstacles?.(this.keyOf(entry), null);
    entry.registered = false;
  }

  private keyOf({ event }: Entry): string {
    return `event:${event.id}`;
  }

  private watchOver(entry: Entry, state: Readonly<RideState>, dt: number): void {
    const { event } = entry;
    const { s } = state;

    if (!entry.passed && s > event.clear) {
      entry.passed = true;
      if (event.kind !== RoadEventKind.Rocks || entry.phase === EventPhase.Settled) entry.phase = EventPhase.Passed;
    }

    if (entry.guard === Guard.Spent) return;

    if (s > event.clear) {
      entry.guard = Guard.Spent;

      return;
    }

    if (s < event.cue) {
      if (entry.guard === Guard.Held && s < event.cue - 30) entry.guard = Guard.Spent;

      return;
    }

    entry.guard = Guard.Held;
    if (state.mode !== RideMode.Riding) return;

    entry.held += dt;
    if (state.speed < STILL) entry.idle += dt;
    if (entry.idle > PATIENCE || entry.held > (event.clear - event.cue) / 7 + 9) entry.guard = Guard.Spent;
  }

  private animate(entry: Entry, state: Readonly<RideState>, dt: number): void {
    const { event } = entry;

    switch (event.kind) {
      case RoadEventKind.Van:
        this.swingDoor(entry, state, dt);
        break;
      case RoadEventKind.Tree:
        this.brushBranches(entry, state);
        break;
      case RoadEventKind.Rocks:
        this.rollStones(entry, state, dt);
        break;
      case RoadEventKind.Flood:
        this.wade(entry, state);
        break;
      default:
        this.followFork(entry, state);
    }
  }

  private swingDoor(entry: Entry, state: Readonly<RideState>, dt: number): void {
    const door = entry.parts[1];
    const collider = entry.obstacles[1];

    if (collider.snapped && !door.snapped) {
      door.snapped = true;
      door.time = this.clock;
      this.cue(EventCueKind.Door, entry, entry.spot, clamp(state.speed / 12, 0.2, 1));
    }

    if (door.snapped) {
      entry.swing = damp(entry.swing, DOOR.shut * 0.2, 9, dt);

      return;
    }

    const away = Math.abs(state.s - entry.event.from);
    const loose = smoothstep(34, 74, away);
    const sway = Math.sin(entry.time * 1.05) * 0.62 + Math.sin(entry.time * 2.27 + 1.3) * 0.38;
    const goal = DOOR.rest + sway * (DOOR.open - DOOR.rest) * loose;
    entry.swing = damp(entry.swing, clamp(goal, DOOR.shut, DOOR.open), 4, dt);
    entry.phase = entry.passed ? EventPhase.Passed : loose > 0.02 ? EventPhase.Stirring : EventPhase.Settled;
    moveDoor(entry.event.parts[1], entry.swing, collider);
  }

  private brushBranches(entry: Entry, state: Readonly<RideState>): void {
    if (Math.abs(state.s - entry.event.parts[0].s) > 6 || state.mode !== RideMode.Riding) return;

    for (let i = 0; i < entry.parts.length; i++) {
      const live = entry.parts[i];
      const { part } = live;

      if (part.name === PartName.Twig && !live.snapped && entry.obstacles.some((item) => item.snapped && item.s === part.s && item.d === part.d)) {
        live.snapped = true;
        live.time = this.clock;
        this.cue(EventCueKind.Snap, entry, live.position, clamp(state.speed / 14, 0.2, 1));
      }

      if (part.name !== PartName.Branch || live.touched) continue;
      if (Math.abs(state.s - part.s) > 0.5 || Math.abs(state.d - part.d) > BRUSH) continue;

      live.touched = true;
      live.time = this.clock;
      this.cue(EventCueKind.Brush, entry, live.position, clamp(state.speed / 16, 0.1, 1));
    }
  }

  private rollStones(entry: Entry, state: Readonly<RideState>, dt: number): void {
    const { stones } = entry;

    if (entry.phase === EventPhase.Waiting) {
      this.considerFall(entry, state);

      return;
    }

    if (entry.phase !== EventPhase.Stirring) return;

    let busy = false;

    for (const stone of stones) {
      const hit = stone.step(this.course, entry.time, dt);
      if (hit && Math.abs(stone.d) < ROAD.shoulderEnd) this.cue(stone === stones[0] ? (stone.moving ? EventCueKind.Bounce : EventCueKind.Rest) : EventCueKind.Pebble, entry, stone.position, clamp(stone.force / 5, 0.05, 1));
      busy ||= !stone.resting;
    }

    this.carry(entry);
    entry.spot.copy(stones[0].position);
    if (busy) return;

    entry.phase = entry.passed ? EventPhase.Passed : EventPhase.Settled;
    entry.obstacles.push(...pebbleColliders(stones));
    this.refresh(entry);
    entry.spot.copy(stones[0].position);
  }

  private carry(entry: Entry): void {
    const [stone] = entry.stones;
    const [collider] = entry.obstacles;

    collider.s = stone.s;
    collider.d = stone.d;
    collider.height = stone.radius * 1.86 + stone.hop;

    if (stone.moving) {
      const fresh = collider.motion === undefined;
      collider.motion ??= { s: 0, d: 0 };
      collider.motion.s = stone.rateS;
      collider.motion.d = stone.rateD;
      if (!fresh && Math.abs(stone.s - entry.anchor) < 1.8) return;

      entry.anchor = stone.s;
      this.refresh(entry);
    } else if (collider.motion) {
      collider.motion = undefined;
      this.refresh(entry);
    }
  }

  private considerFall(entry: Entry, state: Readonly<RideState>): void {
    const { event } = entry;
    const [big] = event.stones;
    const distance = event.from - state.s;
    if (distance < 0 || state.mode !== RideMode.Riding) return;

    const lead = clamp(Math.max(state.speed, 9) * (big.total + big.delay + STILL_BEFORE), 58, event.reveal - 2);
    if (distance > lead) return;

    if (this.guarding || distance < NEAREST_FALL) {
      if (distance < NEAREST_FALL) entry.phase = EventPhase.Passed;

      return;
    }

    entry.phase = EventPhase.Stirring;
    entry.time = 0;
    entry.anchor = big.startS;
  }

  private wade(entry: Entry, state: Readonly<RideState>): void {
    const { flood } = entry.event;
    if (!flood || entry.chosen || flood.depthAt(state.s, state.d) < 0.012 || state.mode !== RideMode.Riding) return;

    entry.chosen = true;
    this.cue(EventCueKind.Splash, entry, state.position, clamp(state.speed / 18, 0.1, 1));
  }

  private followFork(entry: Entry, state: Readonly<RideState>): void {
    const detour = this.course.detourAt(state.s);
    const taken = detour !== null && detour.from === entry.event.from && detour.share(state.s, state.d) > 0.6 && detour.islandAt(state.s) > 0.1;

    if (taken && !entry.chosen) {
      entry.chosen = true;
      this.cue(EventCueKind.Fork, entry, state.position, 1);
    }
  }

  private cue(kind: EventCueKind, entry: Entry, at: Vector3, strength: number): void {
    const item = this.cues.length < CUES ? { id: 0, kind, event: 0, time: 0, strength: 0, position: new Vector3() } : this.cues.shift()!;
    item.id = this.nextCue++;
    item.kind = kind;
    item.event = entry.event.id;
    item.time = this.clock;
    item.strength = strength;
    item.position.copy(at);
    this.cues.push(item);
  }

  calm(s: number, _d: number, speed: number): boolean {
    for (const { event, guard } of this.entries) {
      if (guard === Guard.Spent) continue;
      if (s < event.clear && s + Math.max(0, speed) * ATTACK_TIME > event.cue) return false;
    }

    return true;
  }

  demand(s: number, speed: number): Readonly<Demand> {
    const { wanted } = this;
    wanted.event = null;
    wanted.distance = Infinity;
    wanted.time = Infinity;
    wanted.guarded = false;

    for (const event of this.course.events) {
      if (s > event.clear) continue;

      wanted.event = event;
      wanted.distance = Math.max(0, event.cue - s);
      wanted.time = wanted.distance / Math.max(speed, 1);
      break;
    }

    for (const { event, guard } of this.entries) {
      if (event === wanted.event) wanted.guarded = guard === Guard.Held;
    }

    return wanted;
  }

  onDetour(s: number, d: number): RoadEvent | null {
    const detour = this.course.detourAt(s);
    if (!detour || detour.share(s, d) < 0.5) return null;

    return this.course.eventAt(s);
  }

  lineAhead(s: number, d: number, ahead: number): number {
    const at = s + ahead;
    const detour = this.course.detourAt(s);

    if (detour && detour.share(s, d) > 0.5) {
      const offset = clamp(d - detour.centerAt(s), -0.8, 0.8);

      return detour.holds(at) ? detour.centerAt(at) + offset * 0.5 : LANE;
    }

    return this.roadLine(at, d);
  }

  lineAt(s: number, d: number): number {
    return this.lineAhead(s, d, 0);
  }

  private roadLine(s: number, d: number): number {
    const line = clamp(d, MARGIN - this.course.pavedRight(s), this.course.pavedLeft() - MARGIN);
    const event = this.hazardNear(s, 62);
    if (!event) return line;

    const weight = smoothstep(event.from - 60, event.from - 8, s) * (1 - smoothstep(event.to + 3, event.to + 30, s));

    return lerp(line, event.pass, weight);
  }

  private hazardNear(s: number, reach: number): RoadEvent | null {
    for (const event of this.course.events) {
      if (event.detour || s < event.from - reach || s > event.to + reach) continue;

      return event;
    }

    return null;
  }

  room(s: number, d: number, side: number): number {
    const free = this.pavedRoom(s, d, side);
    const event = this.hazardNear(s, 6);
    if (!event) return free;

    return Math.max(0, Math.min(free, side > 0 ? event.passHigh - d : d - event.passLow));
  }

  private pavedRoom(s: number, d: number, side: number): number {
    const { course } = this;
    const edge = side > 0 ? course.pavedLeft() - d : course.pavedRight(s) + d;
    const detour = course.detourAt(s);
    if (!detour) return edge;

    const a = d * detour.side;
    const inner = detour.innerAt(s);
    const joined = inner - ROAD.halfPaved < 0.6;
    const onSide = a > ROAD.halfPaved && detour.coverAt(s, d) > 0.5;

    if (side === detour.side) return joined || onSide ? Math.max(0, detour.outerAt(s) - a) : edge;

    return onSide && !joined ? Math.max(0, a - inner) : edge;
  }

  shift(dx: number, dy: number, dz: number): void {
    for (const { spot, stones, parts } of this.entries) {
      for (const point of [spot, ...parts.map((live) => live.position)]) {
        point.x += dx;
        point.y += dy;
        point.z += dz;
      }

      for (const stone of stones) {
        stone.shift(dx, dy, dz);
      }
    }

    for (const { position } of this.cues) {
      position.x += dx;
      position.y += dy;
      position.z += dz;
    }
  }

  get lane(): number {
    return LANE;
  }
}
