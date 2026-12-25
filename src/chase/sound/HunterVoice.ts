import { Vector3 } from 'three';
import { clamp, damp, lerp, saturate, smoothstep } from '../../core/math';
import { SurfaceKind, type WeatherState } from '../../core/types';
import { FOOTING } from '../creature/stance';
import { PRESSURE } from '../hunt/tuning';
import { Attack, CueKind, type HuntCue, type HuntState, Limb, Phase, Reel } from '../hunt/types';
import type { Sound } from './clips';
import { Emitter } from './Emitter';
import type { Head } from './Head';
import type { SoundGraph } from './SoundGraph';
import { type Cry, Throat } from './Throat';
import { Group, type PlayOptions, type Voice } from './Voices';

const MOUTH = 1.05;
const CHEST = 0.9;
const REFERENCE = 3;
const FADE = 0.47;
const NEAREST = 2;
const LATE = 0.35;
const SYNC = 0.008;
const WIDEN = 4;
const WIDEN_AHEAD = 1.2;
const IN_LINE = 0.3;
const HAND_NEAREST = 1.5;
const LIFTING = 0.45;
const STRUCK = 0.004;
const LEAP = 3;
const TURNED = 3200;
const JINGLE_REACH = 12;
const RACE = 3;
const SOUND_SPEED = 343;
const BESIDE = 7.5;
const ARRIVAL = 1.45;
const GATHER = 0.2;
const CLOSING = 0.2;
const HISS = 5200;
const FLOOR = 90;
const DEEP = 55;
const THROAT = 45;
const ROLLED = 0.72;
const RAISED = 0.8;
const LOOM = 1.65;
const SPOKEN = 2;
const USUAL = 1;
const CHAINED = 3.6;
const LULL = 2;
const PANIC = { early: 0.4, late: 0.75, spurned: 0.1, chained: 0.15, afar: -0.25, reach: 7 } as const;
const SINK = 0.016;
const WINDED = 1.4;
const GIRTH = { threshold: -6.5, knee: 4, ratio: 12, attack: 0.001, release: 0.06 } as const;
const TRIM = 0.67;
const EAR_SIDE = 0.4;
const SNARLS = [2.6, 5.4] as const;
const SNARL_REACH = 14;
const WAILS = [9, 16] as const;
const WAIL_FROM = 15;
const FIRST_WAIL = 1.2;
const HELD_GROWL = 0.95;
const NEAR_GROWL = 0.22;

const BUSY: ReadonlySet<Phase> = new Set([Phase.Winding, Phase.Striking, Phase.Reeling, Phase.Gripping]);

const STEPS: Readonly<Record<Limb, Sound>> = {
  [Limb.FootLeft]: 'left',
  [Limb.FootRight]: 'right',
  [Limb.Hand]: 'palm',
};

const nearness = (range: number, nearest = NEAREST): number => (REFERENCE / Math.max(range, nearest)) ** FADE;

export class HunterVoice {
  private readonly limbs: readonly [Emitter, Emitter, Emitter];
  private readonly mouth: Emitter;
  private readonly chest: Emitter;
  private readonly hand: Emitter;
  private readonly pole: Emitter;
  private readonly breath: GainNode;
  private readonly throat: Throat;
  private readonly girth: DynamicsCompressorNode;
  private readonly trim: GainNode;
  private readonly emitters: readonly Emitter[];
  private readonly spot = new Vector3();
  private readonly place = new Vector3();
  private readonly body = new Vector3();
  private readonly away = [40, 40, 40];
  private aside = 0;
  private spread = 0;
  private range = 40;
  private open = 1;
  private nearing = 0;
  private turned = 0;
  private level = 1;
  private chase = 1;
  private dragging: Voice | null = null;
  private spinning: Voice | null = null;
  private missile = 0;
  private reach = 40;
  private parted = false;
  private snarled = 2;
  private wailed = FIRST_WAIL;
  private jingled = 0;
  private met = 0;
  private gone = false;
  private fury = 0;
  private poised = false;
  private astride = false;
  private grunted = 0;
  private struck = -Infinity;
  private cleared = -Infinity;
  private pounces = 0;
  private panics = 0;
  private lunging = false;
  private spurned = false;

  constructor(private readonly graph: SoundGraph) {
    const { context, room } = graph;
    this.girth = new DynamicsCompressorNode(context, GIRTH);
    this.trim = new GainNode(context, { gain: TRIM });
    this.trim.connect(this.girth).connect(graph.bus);
    const bus = this.trim;
    this.limbs = [new Emitter(context, bus, room, { floor: FLOOR }), new Emitter(context, bus, room, { floor: FLOOR }), new Emitter(context, bus, room, { floor: FLOOR })];
    this.breath = new GainNode(context, { gain: SPOKEN });
    this.breath.connect(graph.bus);
    this.mouth = new Emitter(context, this.breath, room, { floor: THROAT });
    this.chest = new Emitter(context, bus, room, { height: CHEST, floor: DEEP });
    this.hand = new Emitter(context, bus, room, { floor: FLOOR });
    this.pole = new Emitter(context, bus, room, { floor: FLOOR });
    this.throat = new Throat(graph, this.mouth.input);
    this.emitters = [...this.limbs, this.mouth, this.chest, this.hand, this.pole];
  }

  reset(): void {
    this.throat.reset();
    this.dragging = null;
    this.spinning = null;
    this.away.fill(40);
    this.range = 40;
    this.open = 1;
    this.nearing = 0;
    this.turned = 0;
    this.missile = 0;
    this.reach = 40;
    this.parted = false;
    this.snarled = 2;
    this.wailed = FIRST_WAIL;
    this.jingled = 0;
    this.met = 0;
    this.gone = false;
    this.fury = 0;
    this.poised = false;
    this.astride = false;
    this.grunted = 0;
    this.struck = -Infinity;
    this.cleared = -Infinity;
    this.pounces = 0;
    this.panics = 0;
    this.lunging = false;
    this.spurned = false;

    for (const emitter of this.emitters) {
      emitter.forget();
    }
  }

  vanish(seconds: number): void {
    if (this.gone) return;

    this.gone = true;
    this.throat.stop(seconds);
    this.dragging = null;
    this.spinning = null;
    this.graph.voices.silence(Group.Outside, seconds);
  }

  update(hunt: Readonly<HuntState>, cues: readonly HuntCue[], head: Head, weather: Readonly<WeatherState>, dt: number): void {
    if (this.gone || hunt.phase === Phase.Dormant) return;

    this.met += dt;
    this.locate(hunt, head, dt);
    this.colour(hunt, weather);

    for (const cue of cues) {
      if (hunt.time - cue.time < LATE || cue.kind === CueKind.Capture) this.react(cue, hunt, head, dt);
    }

    if (this.gone || hunt.phase === Phase.Captured) return;

    this.breathe(hunt, weather, dt);
    this.menace(hunt, dt);
    this.haul(hunt, head, dt);
    this.shelter(hunt);
  }

  private aim(emitter: Emitter, point: Readonly<Vector3>, head: Head, dt: number): number {
    const place = head.local(point, this.place);
    const away = place.length();
    place.x -= this.spread;
    emitter.aim(place, dt);

    return away;
  }

  private locate(hunt: Readonly<HuntState>, head: Head, dt: number): void {
    const { spot, body, away } = this;
    const { position, range, limbs, velocity, stride, cadence, leer } = hunt;
    const step = this.range - range;
    this.nearing = Math.abs(step) > LEAP || dt <= 0 ? 0 : damp(this.nearing, clamp(step / dt, -30, 30), 9, dt);
    this.range = range;
    head.local(position, body);
    this.aside = -body.x;
    this.turned = smoothstep(-1.5, -6, body.z) * (1 - leer);
    const widen = WIDEN * smoothstep(0.2, 3, body.z) + WIDEN_AHEAD * smoothstep(-3, -6.5, body.z);
    this.spread = Math.sign(this.aside) * Math.max(0, Math.abs(this.aside) - IN_LINE) * widen * smoothstep(18, 6, range) * (1 - hunt.grip);

    this.limbs.forEach((emitter, i) => {
      const { planted, at, from, swing } = limbs[i];

      if (planted || swing < LIFTING) {
        away[i] = this.aim(emitter, planted ? at : from, head, dt);

        return;
      }

      const left = cadence > 0 ? ((FOOTING[i as Limb].touch - stride + 1) % 1) / cadence : 0;
      away[i] = this.aim(emitter, spot.copy(at).addScaledVector(velocity, -left), head, dt);
    });

    spot.copy(position);
    spot.y += CHEST + hunt.lift;
    this.aim(this.chest, spot, head, dt);
    spot.y += MOUTH - CHEST;
    this.aim(this.mouth, spot, head, dt);
    spot.copy(hunt.hand.lengthSq() > 0 ? hunt.hand : position);
    this.aim(this.hand, spot, head, dt);
  }

  private colour(hunt: Readonly<HuntState>, weather: Readonly<WeatherState>): void {
    const { range, veil } = hunt;
    const rush = clamp(this.nearing, -10, 14);
    const hidden = veil * smoothstep(6, 16, range);
    this.chase = 1 + (rush * RACE) / SOUND_SPEED;
    const flank = EAR_SIDE * smoothstep(0.5, 1.3, Math.abs(this.aside)) * smoothstep(5, 2.4, range);
    const open = (1 + 0.035 * rush) * (1 - 0.3 * hidden);
    this.level = (1 - flank) * open * nearness(range);
    this.open = open;
    const cutoff = (16000 * (1 + 0.04 * rush)) / (1 + (range / 17) ** 1.5) * (1 - 0.6 * hidden);
    const echo = (0.05 + 0.6 * smoothstep(5, 42, range) + 0.35 * hidden) * (1 + 1.4 * weather.shelter);

    this.limbs.forEach((emitter, i) => {
      emitter.set(open * nearness(this.away[i], i === Limb.Hand ? HAND_NEAREST : NEAREST), Math.max(cutoff, 2700), echo);
    });

    this.mouth.set(this.level * (1 - 0.2 * this.turned), lerp(Math.max(cutoff, HISS), TURNED, this.turned), echo * 0.6);
    this.chest.set(this.level, cutoff, echo);
    this.hand.set(nearness(Math.max(1, this.hand.local.length())), Math.max(cutoff, HISS), echo * 0.5);
  }

  private play(sound: Sound, emitter: Emitter, options: Omit<PlayOptions, 'group'>): Voice | null {
    return this.graph.voices.play(sound, emitter.input, { group: Group.Outside, vital: true, ...options, rate: (options.rate ?? 1) * this.chase });
  }

  private react(cue: HuntCue, hunt: Readonly<HuntState>, head: Head, dt: number): void {
    const { voices, random, shade } = this.graph;
    const { chest, hand, throat } = this;
    const { range } = hunt;
    const rate = random.range(0.95, 1.05);
    const lift = lerp(1, 1.6, smoothstep(8, 40, range));

    switch (cue.kind) {
      case CueKind.Footfall:
        this.tread(cue, hunt, head, dt);
        break;

      case CueKind.Hush:
        this.poised = true;
        throat.say(cue.attack === Attack.Snatch ? 'lurk' : 'draw', { level: lerp(0.55, 1, cue.strength) * lift, prompt: true });
        break;

      case CueKind.Scream:
        throat.cry(this.temper(hunt), lerp(1, 1.5, smoothstep(3, 20, range)), hunt.wind > 0 ? (hunt.since * (1 - hunt.wind)) / hunt.wind : USUAL);
        shade.pulse('part', 0.6, 0.55, 0.02);
        break;

      case CueKind.Launch:
        this.lunging = true;
        this.throat.hush();
        this.graph.makeWay(0.45, CLOSING);
        this.parted = true;
        break;

      case CueKind.Swish:
        this.struck = hunt.time;
        this.play('swish', hand, { level: 0.95 * lerp(0.6, 1, cue.strength) });
        this.strain(hunt, 0.8 * lift, 0.09);
        break;

      case CueKind.Crash:
        this.spurned ||= this.lunging;
        this.lunging = false;
        voices.play('crash', chest.input, { group: Group.Outside, level: 0.95 * lift, rate, vital: true });
        this.play('weight', chest, { level: 1.3 * lift, rate: 0.9 });
        this.play('flay', chest, { level: 0.8 * lift, delay: 0.16, rate });
        this.play('palm', chest, { level: 0.75 * lift, delay: 0.31, rate: 0.92 });
        this.play('weight', chest, { level: 1 * lift, delay: 0.31 });
        this.play('left', chest, { level: 0.6 * lift, delay: 0.52 });
        this.play('buckle', chest, { level: 1.2 * lift, delay: 0.22, rate: 0.9 });
        this.strain(hunt, lift, 0.03);
        break;

      case CueKind.Stumble:
        this.play('scuff', chest, { level: lerp(0.3, 0.8, cue.strength) * lift, rate });

        if (cue.strength > 0.6) {
          this.play('buckle', chest, { level: 1.1 * lift, delay: 0.08 });
        }

        break;

      case CueKind.Wrench:
        this.play('wrench', hand, { level: 1.9 * lift, rate: random.range(0.94, 1.03) });
        break;

      case CueKind.Hurl:
        this.strain(hunt, 1.15 * lift);
        this.play('swish', hand, { level: 1.4 * lift, rate: 0.82 });
        break;

      case CueKind.Pass:
        voices.play('swish', this.pole.input, { group: Group.Outside, level: lerp(0.5, 1.1, cue.strength), rate: 1.2, vital: true });
        break;

      case CueKind.Clatter:
        this.strew(cue, head, dt);
        break;

      case CueKind.Grab:
        this.lunging = false;
        voices.play('seize', hand.input, { group: Group.Outside, level: 1.2, vital: true });
        voices.play('thock', this.graph.middle, { group: Group.Seat, level: 0.6, delay: 0.03 });
        break;

      case CueKind.Slip:
        voices.play('scuff', hand.input, { group: Group.Outside, level: 1, vital: true });
        this.strain(hunt, 1, 0.04);
        break;

      case CueKind.Clear:
        this.cleared = hunt.time;
        break;

      case CueKind.Leer:
        throat.mock(1);
        break;

      case CueKind.Tug:
        this.play('scuff', hand, { level: 0.4 * cue.strength, rate: 0.8 });

        if (cue.strength > 0.9) {
            voices.play('seize', hand.input, { group: Group.Outside, level: 1.1, vital: true });
          this.play('weight', chest, { level: 1.3 });
          if (hunt.time - this.grunted > WINDED) this.strain(hunt, 1.1);
        }

        break;

      case CueKind.Climb:
        voices.play('seize', hand.input, { group: Group.Outside, level: lerp(0.6, 0.95, cue.strength), rate, vital: true });
        voices.play('thock', this.graph.middle, { group: Group.Seat, level: 0.35 * cue.strength });
        this.fury = 1;
        this.astride = cue.strength > 0.99;
        break;

      case CueKind.Loosen:
        voices.play('scuff', hand.input, { group: Group.Outside, level: 0.7, rate: 1.1, vital: true });
        this.fury = 1;
        this.astride = false;
        if (cue.strength < 0.45 || hunt.time - this.grunted < WINDED) break;

        this.strain(hunt, lerp(0.7, 1, cue.strength));
        break;

      case CueKind.Capture:
        this.vanish(0.35);
        break;

      default:
        break;
    }
  }

  private tread(cue: HuntCue, hunt: Readonly<HuntState>, head: Head, dt: number): void {
    const { shade, random } = this.graph;
    const { range } = hunt;
    const emitter = this.limbs[cue.limb];
    const palm = cue.limb === Limb.Hand;
    emitter.forget();
    const away = this.aim(emitter, cue.position, head, dt);
    emitter.set(this.open * nearness(away, palm ? HAND_NEAREST : NEAREST), 16000, 0.06 + 0.5 * smoothstep(5, 42, away), STRUCK);
    const under = this.throat.screaming ? 0.5 : 1;
    const force = lerp(0.85, 1.2, cue.strength) * lerp(1, 1.12, smoothstep(8, 32, range)) * lerp(ARRIVAL, 1, smoothstep(3, 9, this.met)) * lerp(1, 1.25, smoothstep(9, 2.4, away)) * under;
    const rate = random.range(0.96, 1.04);
    const delay = Math.max(0, Math.min(dt / 2, SYNC) - (hunt.time - cue.time));
    const loose = cue.surface === SurfaceKind.Gravel;
    const soft = cue.surface === SurfaceKind.Grass || cue.surface === SurfaceKind.Dirt;
    const wet = soft || loose ? 0 : smoothstep(0.16, 0.6, cue.water);
    this.play(STEPS[cue.limb], emitter, { level: force * (loose ? 0.5 : soft ? 0.4 : lerp(1, 0.72, wet)), rate, delay });
    if (wet > 0) this.play('puddle', emitter, { level: force * wet * (palm ? 1.35 : 0.95), rate: rate * (palm ? 0.84 : 1.04), delay });
    const heavy = smoothstep(19, 2.5, away);
    if (heavy > 0) this.play('weight', emitter, { level: force * heavy * (palm ? 1.05 : 0.6), rate: rate * (palm ? 0.92 : 1.12), delay: delay + SINK, vital: palm });
    if (wet > 0 && heavy > 0.2) this.play('spray', emitter, { level: force * wet * heavy * (palm ? 1.1 : 0.55) * (1 + 0.35 * this.turned), rate, delay: delay + 0.026, vital: false });
    if (loose) this.play('grit', emitter, { level: force * (palm ? 1.35 : 1.05), rate: rate * (palm ? 0.8 : 1), delay });
    if (soft) this.play('mud', emitter, { level: force * (palm ? 1.3 : 1), rate: rate * (palm ? 0.82 : 1), delay });
    if (range < 30) shade.pulse('part', (palm ? 0.34 : 0.22) * smoothstep(30, 6, range), palm ? 0.12 : 0.07);

    if (range > JINGLE_REACH || hunt.time - this.jingled < 0.34) return;
    if (random.next() > (palm ? 0.55 : 0.2)) return;

    this.jingled = hunt.time;
    this.play('buckle', this.chest, { level: 1.25 * smoothstep(JINGLE_REACH, 4, range), rate: random.range(0.92, 1.1), delay: delay + 0.03, vital: false });
  }

  private menace(hunt: Readonly<HuntState>, dt: number): void {
    const { random } = this.graph;
    const { throat } = this;
    const { phase, wind, range, strike } = hunt;
    const held = this.holds(hunt);
    const urgency = phase === Phase.Striking ? Math.max(0.7, strike) : wind;
    const near = NEAR_GROWL * smoothstep(11, 2.6, range) * (throat.speaking ? 0.4 : 1);
    const beneath = throat.screaming ? 0.35 : 1;
    throat.growl((held ? HELD_GROWL * lerp(0.75, 1.25, urgency) * beneath : near) * lerp(1, LOOM, smoothstep(17, 2.2, range)), held ? urgency : 0);
    this.snarled -= dt;
    this.wailed -= dt;
    if (held || throat.speaking || BUSY.has(phase)) return;

    if (range > WAIL_FROM && this.wailed <= 0) {
      this.wailed = random.range(...WAILS);
      throat.say('wail', { level: lerp(0.85, 1.3, smoothstep(WAIL_FROM, 38, range)) });

      return;
    }

    if (range > SNARL_REACH || this.snarled > 0) return;

    this.snarled = random.range(...SNARLS) * lerp(0.7, 1.3, range / SNARL_REACH);
    throat.say('snarl', { level: lerp(0.7, 1, smoothstep(SNARL_REACH, 3, range)) });
  }

  private holds(hunt: Readonly<HuntState>): boolean {
    const { phase, attack, reel, fall, wind, missile } = hunt;

    switch (phase) {
      case Phase.Winding:
        return this.poised && (attack !== Attack.Throw || !missile.held || wind > RAISED);

      case Phase.Striking:
        return attack !== Attack.Throw;

      case Phase.Reeling:
        return reel === Reel.Tumble && fall < ROLLED;

      case Phase.Gripping:
        return this.astride;

      default:
        return false;
    }
  }

  private temper({ time, range }: Readonly<HuntState>): Cry {
    const { pounces, panics, spurned } = this;
    const chained = time - this.struck < CHAINED;
    this.pounces += 1;
    this.spurned = false;
    if (pounces === 0) return 'scream';

    if (time < PRESSURE.tide[0]) {
      if (panics > 0 || !(spurned || chained)) return 'scream';
    } else {
      const chance = lerp(PANIC.early, PANIC.late, smoothstep(...PRESSURE.tide, time)) + (spurned ? PANIC.spurned : 0) + (chained ? PANIC.chained : 0) + (range > PANIC.reach ? PANIC.afar : 0);
      if (this.graph.random.next() >= chance) return 'scream';
    }

    this.panics += 1;

    return 'panic';
  }

  private strain(hunt: Readonly<HuntState>, level: number, delay = 0): void {
    if (this.throat.effort(level, delay)) this.grunted = hunt.time;
  }

  private breathe(hunt: Readonly<HuntState>, weather: Readonly<WeatherState>, dt: number): void {
    const { range, phase, rush, climb } = hunt;
    this.astride &&= phase === Phase.Gripping;
    this.poised &&= phase === Phase.Winding || phase === Phase.Striking;
    const clinging = phase === Phase.Gripping && hunt.attack === Attack.Snatch;
    const wild = clinging ? 0.8 + 0.4 * climb : 0.78 * smoothstep(36, 2, range) + 0.42 * rush + 0.2 * smoothstep(1, 9, this.nearing);
    this.fury = damp(this.fury, saturate(wild), wild > this.fury ? 4 : 0.9, dt);
    const carried = lerp(1, 1.9, smoothstep(8, 30, range)) * lerp(1, LOOM, smoothstep(17, 2.2, range));
    const depth = lerp(0.7, 1.1, this.fury) * carried * (1 - 0.2 * weather.shelter);
    this.throat.breathe(hunt.stride, hunt.cadence, depth, this.holds(hunt), hunt.time - this.cleared < LULL, range, dt);
  }

  private haul(hunt: Readonly<HuntState>, head: Head, dt: number): void {
    const { voices, context, random } = this.graph;
    const { missile, range, speed } = hunt;
    const { currentTime } = context;

    if (missile.held || missile.flying) {
      this.aim(this.pole, missile.position, head, dt);
      const away = this.pole.local.length();
      const lift = lerp(1.2, 2.7, smoothstep(6, 26, away));
      const approach = missile.flying && dt > 0 ? clamp((this.reach - away) / dt, -60, 60) : 0;
      this.reach = away;
      this.pole.set(nearness(away) * lift, 14000 / (1 + (away / 20) ** 1.4), 0.1 + 0.4 * smoothstep(5, 35, away));
      if (missile.flying) this.spinning?.source.playbackRate.setTargetAtTime(clamp(1 + approach / 160, 0.75, 1.45), currentTime, 0.03);
    }

    const dragged = missile.held && hunt.attack === Attack.Throw && missile.position.y - hunt.position.y < 0.7;

    if (dragged && !this.dragging) this.dragging = voices.loop('trail', this.pole.input, Group.Outside);

    if (this.dragging) {
      if (dragged) {
        this.dragging.gain.gain.setTargetAtTime(voices.levelOf('trail') * smoothstep(2, 12, speed) * lerp(0.9, 1.5, smoothstep(5, 25, range)), currentTime, 0.05);
        this.dragging.source.playbackRate.setTargetAtTime(0.75 + speed * 0.012, currentTime, 0.1);
      } else {
        voices.release(this.dragging, CLOSING);
        this.dragging = null;
      }
    }

    if (missile.flying && !this.spinning && this.missile !== missile.id) {
      this.missile = missile.id;
      this.reach = this.pole.local.length();
      this.spinning = voices.loop('spin', this.pole.input, Group.Outside);
      this.spinning?.gain.gain.setTargetAtTime(voices.levelOf('spin') * random.range(0.9, 1.1), currentTime, 0.02);
    }

    if (!missile.flying && this.spinning) {
      voices.release(this.spinning, 0.05);
      this.spinning = null;
    }
  }

  private strew(cue: HuntCue, head: Head, dt: number): void {
    const { voices, random } = this.graph;
    this.pole.aim(head.local(cue.position, this.place), dt);
    const away = this.pole.local.length();
    const lift = lerp(0.95, 1.9, smoothstep(6, 40, away));
    this.pole.set(nearness(away) * lift, 16000 / (1 + (away / 26) ** 1.4), 0.12 + 0.4 * smoothstep(5, 40, away), 0.005);
    voices.play('clatter', this.pole.input, { group: Group.Outside, level: lerp(0.8, 1.2, cue.strength), rate: random.range(0.93, 1.06), vital: true });
    if (cue.strength < 0.55) voices.play('trundle', this.pole.input, { group: Group.Outside, level: 0.8, delay: 0.16, rate: random.range(0.9, 1.05) });
    if (this.spinning) voices.release(this.spinning, 0.03);

    this.spinning = null;
  }

  private shelter(hunt: Readonly<HuntState>): void {
    const { shade } = this.graph;
    const { range, phase, attack, missile } = hunt;
    const beside = smoothstep(IN_LINE, 0.9, Math.abs(this.aside)) * smoothstep(BESIDE, 3, range) * smoothstep(-5, -2, this.body.z);
    const tight = phase === Phase.Winding || phase === Phase.Striking || phase === Phase.Gripping;
    const depth = (tight ? 0.8 : 0.6) * beside;
    shade.move('veilLeft', this.aside > 0 ? depth : 0, 0.5);
    shade.move('veilRight', this.aside < 0 ? depth : 0, 0.5);
    shade.move('part', missile.flying && this.spinning ? 0.45 : phase === Phase.Gripping ? 0.35 : this.dragging ? 0.2 : 0.4 * smoothstep(7, 2.6, range), missile.flying ? 0.1 : 0.3);
    const gathering = phase === Phase.Winding && attack === Attack.Pounce;
    const coming = missile.flying && this.spinning !== null;
    shade.move('still', gathering ? GATHER : coming ? 0.15 : 0, gathering ? 0.45 : 0.2);
    if (!this.parted || phase === Phase.Striking) return;

    this.parted = false;
    this.graph.makeWay(1, 0.4);
  }

  close(): void {
    this.throat.close();
    this.breath.disconnect();
    this.girth.disconnect();
    this.trim.disconnect();

    for (const emitter of this.emitters) {
      emitter.close();
    }
  }
}
