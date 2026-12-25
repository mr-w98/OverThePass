import { Vector3 } from 'three';
import { clamp, smoothstep } from '../../core/math';
import type { RideState, WeatherState } from '../../core/types';
import type { RoadEventField } from '../../road/events/RoadEventField';
import { type EventCue, EventCueKind, EventPhase, type LiveEvent, RoadEventKind } from '../../road/events/types';
import type { Sound } from './clips';
import { Emitter } from './Emitter';
import type { Head } from './Head';
import type { SoundGraph } from './SoundGraph';
import { Group, type Voice } from './Voices';

const SITES = 2;
const REACH = 130;
export const FLASH = 0.36;
const LOUDEST = 1.15;
const RELAY_REACH = 13;
const BRUSHING = 2.2;
const AT_ONCE = 0.0005;

const carry = (range: number, near: number): number => Math.min(LOUDEST, (near / Math.max(range, 0.5)) ** 0.95);

interface Site {
  readonly emitter: Emitter;
  event: LiveEvent | null;
  range: number;
  loop: Voice | null;
  loopName: Sound | null;
  wait: number;
  beat: number;
  swing: number;
  opening: boolean;
}

export class RoadVoice {
  private readonly sites: Site[] = [];
  private readonly strike: Emitter;
  private readonly spot = new Vector3();
  private lastCue = -1;
  private leafWait = 0;
  private gritWait = 0;
  private stoneWait = 0;
  private muted = false;

  constructor(private readonly graph: SoundGraph) {
    for (let i = 0; i < SITES; i++) {
      this.sites.push({ emitter: new Emitter(graph.context, graph.roadside, graph.room), event: null, range: 0, loop: null, loopName: null, wait: 1, beat: 0, swing: 0, opening: false });
    }

    this.strike = new Emitter(graph.context, graph.roadside, graph.room);
  }

  reset(): void {
    for (const site of this.sites) {
      site.event = null;
      site.loop = null;
      site.loopName = null;
      site.emitter.forget();
    }

    this.lastCue = -1;
    this.leafWait = 0;
    this.gritWait = 0;
    this.stoneWait = 0;
    this.muted = false;
  }

  fade(): void {
    if (this.muted) return;

    this.muted = true;
    this.graph.voices.silence(Group.Road, 1.2);

    for (const site of this.sites) {
      site.loop = null;
      site.loopName = null;
    }
  }

  update(field: RoadEventField, head: Head, state: Readonly<RideState>, weather: Readonly<WeatherState>, dt: number): void {
    if (this.muted) return;

    this.leafWait -= dt;
    this.gritWait -= dt;
    this.stoneWait -= dt;
    this.settle(field.live, head);

    for (const site of this.sites) {
      if (site.event) this.sound(site, site.event, head, weather, dt);
    }

    this.hear(field.cues, head, state);
  }

  private settle(live: readonly LiveEvent[], head: Head): void {
    const { voices } = this.graph;

    for (const site of this.sites) {
      if (!site.event) continue;

      site.range = head.distance(site.event.spot);
      if (site.range < REACH && live.includes(site.event)) continue;

      if (site.loop) voices.release(site.loop, 0.8);
      site.event = null;
      site.loop = null;
      site.loopName = null;
    }

    for (const event of live) {
      if (event.phase === EventPhase.Waiting && event.event.kind !== RoadEventKind.Rocks) continue;
      if (head.distance(event.spot) >= REACH || this.holds(event)) continue;

      const free = this.vacant();
      if (!free) return;

      free.event = event;
      free.range = head.distance(event.spot);
      free.wait = 0.4;
      free.beat = 0;
      free.swing = event.swing;
      free.emitter.forget();
    }
  }

  private holds(event: LiveEvent): boolean {
    for (const site of this.sites) {
      if (site.event === event) return true;
    }

    return false;
  }

  private vacant(): Site | null {
    for (const site of this.sites) {
      if (!site.event) return site;
    }

    return null;
  }

  private place(emitter: Emitter, point: Readonly<Vector3>, head: Head, near: number, dt: number, follow?: number): number {
    const range = head.distance(point);
    emitter.aim(head.local(point, this.spot), dt);
    emitter.set(carry(range, near), 16000 / (1 + (range / 34) ** 1.4), 0.1 + 0.4 * smoothstep(8, 80, range), follow);

    return range;
  }

  private sound(site: Site, live: LiveEvent, head: Head, weather: Readonly<WeatherState>, dt: number): void {
    site.wait -= dt;

    switch (live.event.kind) {
      case RoadEventKind.Van:
        this.van(site, live, this.place(site.emitter, live.spot, head, 5, dt), weather, dt);
        break;

      case RoadEventKind.Rocks:
        this.rocks(site, live, this.place(site.emitter, live.spot, head, 17, dt));
        break;

      case RoadEventKind.Flood:
        this.keep(site, 'flood', smoothstep(85, 30, this.place(site.emitter, live.spot, head, 14, dt)), 1);
        break;

      case RoadEventKind.OldRoad:
        break;

      case RoadEventKind.FalseShelter:
        this.eaves(site, this.place(site.emitter, live.spot, head, 10, dt), weather);
        break;

      default:
        this.boughs(site, this.place(site.emitter, live.spot, head, 9, dt), weather);
    }
  }

  private keep(site: Site, sound: Sound, level: number, rate: number): void {
    const { voices, context } = this.graph;

    if (site.loop && (level < 0.01 || site.loopName !== sound)) {
      voices.release(site.loop, 0.5);
      site.loop = null;
      site.loopName = null;
    }

    if (level < 0.01) return;

    if (!site.loop) {
      site.loop = voices.loop(sound, site.emitter.input, Group.Road);
      site.loopName = sound;
    }

    site.loop?.gain.gain.setTargetAtTime(level * voices.levelOf(sound), context.currentTime, 0.12);
    site.loop?.source.playbackRate.setTargetAtTime(rate, context.currentTime, 0.1);
  }

  private van(site: Site, live: LiveEvent, range: number, weather: Readonly<WeatherState>, dt: number): void {
    const { voices, random } = this.graph;
    const into = site.emitter.input;

    const beat = Math.floor(live.time / FLASH);

    if (beat !== site.beat) {
      site.beat = beat;
      if (range < RELAY_REACH) voices.play('relay', into, { group: Group.Road, level: smoothstep(RELAY_REACH, 5, range), rate: beat % 2 === 0 ? 1 : 0.86 });
    }

    const pace = (live.swing - site.swing) / Math.max(dt, 0.001);
    site.swing = live.swing;
    if (range > 70) return;

    if (Math.abs(pace) < 0.12) {
      if (site.wait > 0) return;

      site.wait = random.range(1.6, 3.4) / (0.7 + weather.gust);
      voices.play('thud', into, { group: Group.Road, level: random.range(0.3, 0.55), rate: random.range(0.92, 1.12) });

      return;
    }

    const opening = pace > 0;
    if (opening === site.opening && site.wait > 0) return;

    site.opening = opening;
    site.wait = 2.4;
    voices.play('hinge', into, { group: Group.Road, level: clamp(Math.abs(pace) * 1.3 + 0.2 * weather.gust, 0.3, 1), rate: random.range(0.9, 1.08) });
  }

  private rocks(site: Site, live: LiveEvent, range: number): void {
    const big = live.stones[0];
    const rolling = big?.moving && big.shown ? smoothstep(0.3, 5, big.speed) * smoothstep(120, 40, range) : 0;
    this.keep(site, 'roll', rolling, 0.75 + clamp(big?.speed ?? 0, 0, 14) * 0.035);
  }

  private boughs(site: Site, range: number, weather: Readonly<WeatherState>): void {
    if (site.wait > 0 || range > 60) return;

    const { voices, random } = this.graph;
    const into = site.emitter.input;
    site.wait = random.range(0.7, 1.6) / (0.7 + 0.6 * weather.gust);
    voices.play('brush', into, { group: Group.Road, level: random.range(0.5, 0.85), rate: random.range(0.72, 0.92) });
    if (random.next() < 0.3) voices.play('twig', into, { group: Group.Road, level: 0.4, rate: random.range(0.7, 0.85), delay: random.range(0.1, 0.5) });
  }

  private eaves(site: Site, range: number, weather: Readonly<WeatherState>): void {
    if (site.wait > 0 || range > 36) return;

    const { voices, random } = this.graph;
    site.wait = random.range(0.16, 0.95) / (0.5 + weather.rain);
    voices.play('eave', site.emitter.input, { group: Group.Road, level: random.range(0.35, 1), rate: random.range(0.86, 1.14) });
  }

  private hear(cues: readonly EventCue[], head: Head, state: Readonly<RideState>): void {
    let latest = this.lastCue;

    for (const cue of cues) {
      if (cue.id <= this.lastCue) continue;

      latest = Math.max(latest, cue.id);
      this.react(cue, head, state);
    }

    this.lastCue = latest;
  }

  private react(cue: EventCue, head: Head, state: Readonly<RideState>): void {
    const { voices, random, middle } = this.graph;
    const { strike } = this;
    const level = clamp(cue.strength, 0.2, 1.3);
    const rate = random.range(0.9, 1.1);
    const options = { group: Group.Road, level, rate };
    const range = this.place(strike, cue.position, head, cue.kind <= EventCueKind.Rest ? 17 : 6, 1, AT_ONCE);
    if (range > REACH) return;

    switch (cue.kind) {
      case EventCueKind.Pebble:
        this.rattle(range, cue.strength, rate);
        break;

      case EventCueKind.Bounce:
        voices.play('boulder', strike.input, options);
        break;

      case EventCueKind.Rest:
        voices.play('settle', strike.input, { ...options, vital: true });
        break;

      case EventCueKind.Brush:
        voices.play('brush', strike.input, options);
        this.wipe(range, state);
        break;

      case EventCueKind.Snap:
        voices.play('twig', strike.input, options);
        break;

      case EventCueKind.Door:
        voices.play('thud', strike.input, options);
        break;

      case EventCueKind.Splash:
        voices.play('plunge', middle, { ...options, level: level * smoothstep(1, 12, state.speed) });
        break;

      default:
        return;
    }
  }

  private rattle(range: number, strength: number, rate: number): void {
    const { voices } = this.graph;

    if (this.gritWait <= 0 && range > 14) {
      this.gritWait = 1.6;
      voices.play('pebbles', this.strike.input, { group: Group.Road, level: 0.55 + strength, rate });
    }

    if (this.stoneWait > 0) return;

    this.stoneWait = 0.035;
    voices.play('stone', this.strike.input, { group: Group.Road, level: 0.3 + 1.3 * strength, rate });
  }

  private wipe(range: number, state: Readonly<RideState>): void {
    if (this.leafWait > 0 || range > BRUSHING || state.speed < 2) return;

    this.leafWait = 0.5;
    this.graph.voices.play('leaf', this.graph.middle, { group: Group.Road, level: clamp(state.speed / 14, 0.4, 1) });
  }

  close(): void {
    this.strike.close();

    for (const site of this.sites) {
      site.emitter.close();
    }
  }
}
