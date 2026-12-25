import { clamp, damp, lerp, smoothstep } from '../../core/math';
import { RideMode, type RideState } from '../../core/types';
import { dread, exhale as mist } from '../dread';
import { Attack, type Blow, type HuntState, Phase, Struck } from '../hunt/types';
import { FINGERTIP } from './BlowVoice';
import type { Sound } from './clips';
import type { SoundGraph } from './SoundGraph';
import { Group, type Voice } from './Voices';

export enum Lungs {
  Riding = 0,
  Fighting = 1,
  Still = 2,
  Cowed = 3,
}

enum Cry {
  None = 0,
  Wince = 1,
  Blow = 2,
  Agony = 3,
  Spill = 4,
}

enum Manner {
  Ease = 0,
  Tight = 1,
  Light = 2,
  Shaken = 3,
}

interface Breathing {
  readonly inhale: Sound;
  readonly exhale: Sound;
  readonly turn: readonly [number, number];
  readonly rest: readonly [number, number];
}

const BREATHING: Readonly<Record<Manner, Breathing>> = {
  [Manner.Ease]: { inhale: 'easeIn', exhale: 'easeOut', turn: [0.08, 0.22], rest: [0.9, 1.7] },
  [Manner.Tight]: { inhale: 'tightIn', exhale: 'tightOut', turn: [0.02, 0.08], rest: [0.35, 0.75] },
  [Manner.Light]: { inhale: 'lightIn', exhale: 'lightOut', turn: [0, 0.03], rest: [0.06, 0.2] },
  [Manner.Shaken]: { inhale: 'shakenIn', exhale: 'shakenOut', turn: [0, 0.05], rest: [0.1, 0.28] },
};

const CRIES: Readonly<Record<Exclude<Cry, Cry.None>, Sound>> = {
  [Cry.Wince]: 'wince',
  [Cry.Blow]: 'blow',
  [Cry.Agony]: 'agony',
  [Cry.Spill]: 'spill',
};

const BLIND = 3.5;
const CLEAR = 5;
const SPARE = [0, 1, 0.4, 0.3, 0.3] as const;
const FALLING = 8.5;
const REFLEX = 0.055;
const HELD_LONG = 4.2;
const HELD_SHORT = 2.4;
const AGAIN = 1.7;
const GASP_AGAIN = 7;
const FELL = 2.4;
const KNOCKED = 0.4;
const NUMBING = 24;
const WINDED = 2.6;
const STIRRED = 11;
const STEADY = 0.05;
const HEALING = 30;
const UNBEARABLE = 0.55;
const LOUDEST = 0.95;
const LABOURED = 1.6;
const HEAVED = 1.45;
const STIFLED = 0.62;
const MISTY = 0.6;
const CATCH_UP = 0.35;
const SLOWEST = 0.975;
const QUICKEST = 1.02;
const BREATHED_OUT: ReadonlySet<Sound> = new Set<Sound>(['easeOut', 'tightOut', 'lightOut', 'shakenOut', 'shakyOut']);
const JERK = 0.85;
const BEARABLE = 1.8;
const TOO_LONG = 0.22;
const SKIP = 0.14;
const OVERLAP = 0.96;

export class RiderVoice {
  private tension = 0;
  private lungs = Lungs.Riding;
  private breath: Voice | null = null;
  private moan: Voice | null = null;
  private moanRank = Cry.None;
  private moanEnd = 0;
  private quietUntil = 0;
  private inward = true;
  private wait = 0.6;
  private manner = Manner.Ease;
  private beat = 0;
  private kept = 0;
  private stir = 0;
  private pain = 0;
  private loudness = 0.7;
  private relief = 0;
  private holding = false;
  private air = HELD_LONG;
  private leaked = false;
  private gaspAt = -GASP_AGAIN;
  private phase = Phase.Dormant;
  private mode: RideMode | null = null;
  private struckAt = 0;
  private height = NaN;
  private sink = 0;
  private impulse = 0;
  private numb = 0;
  private down = false;
  private windedUntil = 0;
  private enduring = false;
  private ahead = 0;
  private pace = 1;
  private heard = 0;
  private wrestling = false;
  private heaved = false;
  private pulled = 0;
  private starved = 0;

  constructor(private readonly graph: SoundGraph) {}

  private get now(): number {
    return this.graph.context.currentTime;
  }

  reset(): void {
    this.tension = 0;
    this.lungs = Lungs.Riding;
    this.breath = null;
    this.moan = null;
    this.moanRank = Cry.None;
    this.moanEnd = 0;
    this.quietUntil = 0;
    this.inward = true;
    this.wait = 0.6;
    this.manner = Manner.Ease;
    this.beat = 0;
    this.kept = 0;
    this.stir = 0;
    this.pain = 0;
    this.loudness = 0.7;
    this.relief = 0;
    this.holding = false;
    this.air = HELD_LONG;
    this.leaked = false;
    this.gaspAt = -GASP_AGAIN;
    this.phase = Phase.Dormant;
    this.mode = null;
    this.struckAt = 0;
    this.height = NaN;
    this.sink = 0;
    this.impulse = 0;
    this.numb = 0;
    this.down = false;
    this.windedUntil = 0;
    this.enduring = false;
    this.ahead = 0;
    this.pace = 1;
    this.wrestling = false;
    this.heaved = false;
    this.pulled = 0;
    this.starved = 0;
    this.graph.helmet.wear();
  }

  update(hunt: Readonly<HuntState>, blows: readonly Blow[], state: Readonly<RideState>, dt: number): void {
    if (this.lungs === Lungs.Still) return;

    this.mode ??= state.mode;
    if (this.enduring) this.keep(dt);

    this.settle();

    if (this.lungs === Lungs.Riding) {
      this.feel(hunt, state, dt);
      this.watch(hunt, state, dt);
      this.jar(state, dt);

      for (const blow of blows) {
        this.suffer(blow);
      }
    }

    if (this.wrestling) this.wrestle(hunt, dt);
    else this.breathe(hunt, dt);

    this.phase = hunt.phase;
    this.mode = state.mode;
  }

  private settle(): void {
    if (!this.moan || this.now < this.moanEnd) return;

    this.moan = null;
    this.moanRank = Cry.None;
  }

  private feel(hunt: Readonly<HuntState>, state: Readonly<RideState>, dt: number): void {
    const { phase, range, closing, attack } = hunt;
    let wanted = 0.06;

    if (phase !== Phase.Dormant) {
      const near = smoothstep(38, 3, range);
      const rushed = smoothstep(1, 9, closing) * smoothstep(42, 12, range);
      wanted = Math.max(0.18 + 0.4 * near + 0.24 * rushed, 0.2 + 0.72 * dread.level);
      if (range < BLIND) wanted += 0.1;
      if (phase === Phase.Winding || phase === Phase.Striking) wanted = Math.max(wanted, attack === Attack.Throw ? 0.72 : 0.88);
      if (phase === Phase.Gripping) wanted = 1;
    }

    if (state.mode !== RideMode.Riding) wanted = Math.max(wanted, 0.75);

    if (phase !== Phase.Winding && phase !== Phase.Striking && phase !== Phase.Gripping) wanted *= 1 - 0.2 * this.numb;
    this.numb = clamp(this.numb + (this.tension > 0.62 ? dt / NUMBING : -dt / 10), 0, 1);
    const rising = wanted > this.tension;
    this.tension = damp(this.tension, wanted, rising ? 1 / lerp(1.6, 0.35, smoothstep(0.7, 0.95, wanted)) : 1 / FALLING, dt);
    this.relief = Math.max(0, this.relief - dt / 20);
    this.stir = Math.max(0, this.stir - dt / STIRRED);
    this.pain = Math.max(0, this.pain - dt / HEALING);
  }

  private watch(hunt: Readonly<HuntState>, state: Readonly<RideState>, dt: number): void {
    const { phase, range, attack } = hunt;
    const riding = state.mode === RideMode.Riding;
    const poised = (phase === Phase.Winding || phase === Phase.Striking) && attack !== Attack.Throw;
    const beside = phase === Phase.Abreast;
    const close = range < (this.holding ? CLEAR : BLIND) && phase !== Phase.Reeling && phase !== Phase.Gripping && phase !== Phase.Dormant;
    this.starved = close ? this.starved + (this.holding && !poised && !beside ? dt : 0) : 0;
    const blind = close && this.starved < BEARABLE;
    const held = riding && (poised || beside || (blind && this.now > this.windedUntil));

    this.grapple(riding && phase === Phase.Gripping);

    if (held && !this.holding) this.hold(poised || beside);

    if (!held && this.holding) {
      this.holding = false;

      if (!this.moan) {
        this.wait = 0.05;
        this.inward = this.now < this.windedUntil;
        this.follow();
      }
    }

    if (phase === Phase.Reeling && this.phase !== Phase.Reeling && riding && this.moanRank < Cry.Blow) this.escape();
    if (!riding && this.mode === RideMode.Riding) this.hurt(state.crash.severity > 0.35 ? Cry.Spill : Cry.Blow, 0.75 + 0.35 * state.crash.severity);

    if (state.mode === RideMode.Crashing && this.mode === RideMode.Crashing && state.crash.impact > 0.5 && this.now > this.struckAt + 0.8) {
      this.hurt(state.crash.impact > 0.85 ? Cry.Blow : Cry.Wince, 0.6 + 0.4 * state.crash.impact);
    }

    this.down = state.mode === RideMode.Down;
  }

  private grapple(seized: boolean): void {
    if (this.wrestling === seized) return;

    const { voices } = this.graph;
    this.wrestling = seized;
    this.holding = false;
    if (this.breath) voices.release(this.breath, 0.12);

    this.breath = null;
    this.heaved = false;
    this.pulled = 0;
    this.wait = seized ? 0 : 0.25;
    this.inward = true;
  }

  private wrestle(hunt: Readonly<HuntState>, dt: number): void {
    const { voices, random, helmet } = this.graph;
    const { climb, pull } = hunt;
    const jerked = pull > JERK && this.pulled <= JERK;
    this.pulled = pull;
    this.wait -= dt;
    if (this.wait > 0 || (this.moan && this.now < this.moanEnd)) return;

    if (this.heaved) {
      this.draw('lightIn', lerp(1.05, 1.35, climb), undefined, lerp(1.02, 1.1, climb));
      this.heaved = false;

      return;
    }

    if (!jerked && this.wait > -TOO_LONG) return;

    this.moan = voices.play('strive', helmet.input, { group: Group.Rider, level: lerp(0.7, 1.1, climb), rate: lerp(0.98, 1.05, climb) * random.range(0.99, 1.01), vital: true });
    this.heaved = true;
    if (!this.moan) return;

    mist(0.9);
    this.moanRank = Cry.Wince;
    this.moanEnd = this.now + this.moan.length;
    this.wait = this.moan.length + lerp(0.1, 0.01, climb);
  }

  private jar(state: Readonly<RideState>, dt: number): void {
    const { impulse } = state.scrape;
    const rate = (state.position.y - this.height) / dt;
    const steady = dt < 0.06 && Math.abs(state.position.y - this.height) < 0.8;
    const fell = steady ? rate - this.sink : 0;
    const knocked = impulse > KNOCKED && this.impulse <= KNOCKED ? impulse : 0;
    this.height = state.position.y;
    this.sink = steady ? damp(this.sink, rate, 24, dt) : 0;
    this.impulse = impulse;
    if (state.mode !== RideMode.Riding || this.now < this.struckAt + 0.9) return;

    if (fell > FELL) this.hurt(fell > FELL + 2 ? Cry.Blow : Cry.Wince, clamp(0.6 + 0.12 * (fell - FELL), 0.6, 1));
    else if (knocked > 0) this.hurt(knocked > 0.85 ? Cry.Blow : Cry.Wince, clamp(0.55 + 0.4 * knocked, 0.55, 1));
  }

  private hold(sudden: boolean): void {
    const { voices } = this.graph;
    this.holding = true;
    this.leaked = false;
    this.air = lerp(HELD_LONG, HELD_SHORT, this.tension);

    if (this.moan) return;
    if (this.breath) voices.release(this.breath, 0.16);

    this.breath = null;

    if (this.now < this.gaspAt + GASP_AGAIN) {
      if (!this.inward) return;

      this.breath = voices.play('lightIn', this.graph.helmet.input, { group: Group.Rider, level: 0.75, vital: true });

      return;
    }

    this.gaspAt = this.now;
    this.breath = voices.play('gasp', this.graph.helmet.input, { group: Group.Rider, level: sudden ? 1 : 0.72, rate: this.graph.random.range(0.97, 1.04), vital: true });
  }

  private escape(): void {
    this.holding = false;
    this.tension = Math.max(this.tension, 0.95);
    this.relief = 1;
    this.stir = 1;
    this.follow();
    this.inward = this.moan !== null;
    this.wait = Math.max(this.moan ? this.moanEnd - this.now : 0, 0) + this.graph.random.range(0.16, 0.34);
  }

  private suffer(blow: Readonly<Blow>): void {
    const { struck, power } = blow;
    if (struck === Struck.Graze && power < FINGERTIP) this.flinch();
    else if (struck === Struck.Graze) this.hurt(Cry.Wince, 0.55 + 0.4 * power);
    else if (struck === Struck.Body) this.batter(power);
    else this.rattle(power);
  }

  private rattle(power: number): void {
    this.pain = Math.min(1.5, this.pain + 0.3 * power);
    this.hurt(Cry.Wince, 0.75 + 0.3 * power);
  }

  private batter(power: number): void {
    const again = this.pain > 0.2;
    this.pain = Math.min(1.5, this.pain + power);
    this.hurt(again && this.pain > UNBEARABLE ? Cry.Agony : Cry.Blow, 0.75 + 0.3 * power);
  }

  private flinch(): void {
    if (this.moan) return;

    const { voices, random, helmet } = this.graph;
    if (this.breath) voices.release(this.breath, 0.04);

    this.gaspAt = this.now;
    this.tension = Math.max(this.tension, 0.85);
    this.breath = voices.play('gasp', helmet.input, { group: Group.Rider, level: 0.85, rate: random.range(1, 1.06), delay: 0.07, vital: true });
    this.inward = false;
    this.wait = 0.7;
  }

  hurt(rank: Exclude<Cry, Cry.None>, level: number): void {
    const { voices, random, helmet, shade } = this.graph;
    if (this.breath) voices.release(this.breath, 0.022);

    this.breath = null;
    this.stir = Math.max(this.stir, rank === Cry.Wince ? 0.45 : 1);
    this.struckAt = this.now;
    this.tension = Math.max(this.tension, rank === Cry.Wince ? 0.6 : 0.9);
    this.wait = Math.max(this.wait, 0.3);

    if (this.moan && this.now < this.moanEnd) {
      if (rank <= this.moanRank) return;

      voices.release(this.moan, 0.04);
    } else if (this.now < this.quietUntil && rank < Cry.Spill) {
      this.inward = true;

      return;
    }

    this.moan = voices.play(CRIES[rank], helmet.input, { group: Group.Rider, level, rate: random.range(0.98, 1.02), delay: REFLEX * random.range(0.7, 1.3), vital: true });
    if (!this.moan) return;

    mist(rank >= Cry.Blow ? 1 : 0.7);
    if (rank >= Cry.Blow) shade.pulse('part', rank === Cry.Blow ? 0.8 : LOUDEST, this.moan.length * 0.6);
    this.moanRank = rank;
    this.moanEnd = this.now + REFLEX + this.moan.length;
    this.quietUntil = this.moanEnd + SPARE[rank];
    this.windedUntil = this.moanEnd + (rank >= Cry.Blow ? WINDED : WINDED / 3);
    this.inward = true;
    this.wait = this.moanEnd - this.now + (rank >= Cry.Blow ? random.range(0.3, 0.5) : random.range(0.18, 0.32));
    this.relief = Math.max(this.relief, 0.5);
  }

  endure(sound: 'mounted' | 'torn' | 'hauled'): void {
    const { voices, helmet } = this.graph;
    if (this.lungs === Lungs.Still) return;

    this.drop(0.06);
    this.enduring = true;
    this.ahead = 0;
    this.pace = 1;
    this.heard = this.now;
    this.breath = voices.play(sound, helmet.input, { group: Group.Rider, vital: true });
    this.wait = this.breath?.length ?? 0;
  }

  silence(seconds: number): void {
    this.drop(seconds);
    this.turn(Lungs.Still);
  }

  private keep(dt: number): void {
    if (!this.breath) return;

    this.ahead += (this.now - this.heard) * this.pace - dt;
    this.heard = this.now;
    const wanted = clamp(1 - this.ahead * CATCH_UP, SLOWEST, QUICKEST);
    if (Math.abs(wanted - this.pace) < 0.004) return;

    this.pace = wanted;
    this.breath.source.playbackRate.setTargetAtTime(wanted, this.now, 0.08);
  }

  private drop(seconds: number): void {
    const { voices } = this.graph;

    for (const voice of [this.breath, this.moan]) {
      if (voice && voices.has(voice)) voices.release(voice, seconds);
    }

    this.breath = null;
    this.moan = null;
    this.moanRank = Cry.None;
  }

  private voice(sound: Sound, level: number): void {
    const { voices, random, helmet } = this.graph;
    if (this.lungs === Lungs.Still || (this.moan && this.now < this.moanEnd - 0.05)) return;
    if (this.breath) voices.release(this.breath, 0.03);

    this.breath = null;
    this.moan = voices.play(sound, helmet.input, { group: Group.Rider, level, rate: random.range(0.98, 1.02), vital: true });
    if (!this.moan) return;

    this.moanRank = Cry.Wince;
    this.moanEnd = this.now + this.moan.length;
    this.inward = true;
    this.wait = this.moan.length + random.range(0.25, 0.4);
  }

  turn(lungs: Lungs): void {
    if (this.lungs === lungs) return;

    this.lungs = lungs;
    this.holding = false;
    this.wrestling = false;
    this.heaved = false;
    this.tension = Math.max(this.tension, 0.9);
    if (lungs !== Lungs.Still) return;

    if (this.breath) this.graph.voices.release(this.breath, 0.5);
    if (this.moan) this.graph.voices.release(this.moan, 0.3);
    this.breath = null;
    this.moan = null;
  }

  freeze(seconds: number): void {
    const { voices, random, helmet } = this.graph;
    if (this.lungs === Lungs.Still || this.enduring) return;
    if (this.breath) voices.release(this.breath, 0.06);

    this.breath = null;
    this.wait = seconds;
    this.inward = false;
    if (this.now < this.gaspAt + GASP_AGAIN) return;

    this.gaspAt = this.now;
    this.breath = voices.play('gasp', helmet.input, { group: Group.Rider, level: 0.8, rate: random.range(0.96, 1.04), vital: true });
  }

  private breathe(hunt: Readonly<HuntState>, dt: number): void {
    this.wait -= dt;

    if (this.holding) {
      this.air -= dt;
      const poised = hunt.phase === Phase.Winding || hunt.phase === Phase.Striking;
      if (this.air > 0 || poised || this.wait > 0) return;

      this.seep();

      return;
    }

    if (this.wait > 0) return;

    this.cycle();
    this.inward = !this.inward;
  }

  private seep(): void {
    const { random } = this.graph;
    this.draw(this.leaked ? 'lightIn' : 'lightOut', this.leaked ? 0.42 : 0.36);
    this.wait = random.range(0.3, 0.38);
    if (this.leaked) this.air = AGAIN * random.range(0.8, 1.2);
    this.leaked = !this.leaked;
  }

  private get wanted(): Manner {
    const { stir, tension, manner } = this;
    const held = (at: number, next: Manner): number => (manner >= next ? at - STEADY : at + STEADY);
    if (stir > held(0.55, Manner.Shaken)) return Manner.Shaken;
    if (stir > held(0.25, Manner.Light) || tension > held(0.54, Manner.Light)) return Manner.Light;
    if (tension > held(0.27, Manner.Tight)) return Manner.Tight;

    return Manner.Ease;
  }

  private get effort(): number {
    if (this.lungs === Lungs.Cowed) return STIFLED;

    return this.lungs === Lungs.Fighting ? LABOURED : lerp(1, HEAVED, this.relief * this.stir);
  }

  private follow(): void {
    const { voices, random } = this.graph;
    const { manner, wanted, kept } = this;
    const takes = voices.takesOf(BREATHING[manner].inhale);

    if (wanted === manner || (wanted < manner && kept < 2)) {
      this.kept++;
      this.beat = (this.beat + (random.next() < SKIP ? 2 : 1)) % takes;

      return;
    }

    this.manner = wanted > manner ? wanted : manner - 1;
    this.kept = 0;
    this.beat = Math.floor(random.next() * voices.takesOf(BREATHING[this.manner].inhale));
  }

  private cycle(): void {
    const { random } = this.graph;
    if (this.inward) this.follow();

    const { inward, tension, manner } = this;
    const { inhale, exhale, turn, rest } = BREATHING[manner];
    this.loudness = lerp(this.loudness, lerp(0.72, 1.2, tension), 0.4);
    const level = this.loudness * random.range(0.94, 1.06) * this.effort;

    if (this.down && this.phase !== Phase.Captured && !inward && random.next() < 0.4) {
      this.voice('ache', 0.9);
      this.inward = false;

      return;
    }

    if (!inward && this.relief > 0.12 && manner <= Manner.Tight && random.next() < 0.4) {
      this.draw('shakyOut', level);
      this.wait += random.range(...rest);

      return;
    }

    this.draw(inward ? inhale : exhale, level, this.beat, lerp(0.98, 1.04, tension) * random.range(0.985, 1.015));
    this.wait += random.range(...(inward ? turn : rest)) * lerp(1.25, 0.55, tension);
  }

  private draw(sound: Sound, level: number, take?: number, rate = 1): void {
    const { voices, helmet } = this.graph;
    if (this.breath && voices.has(this.breath)) voices.release(this.breath, 0.12);

    this.breath = voices.play(sound, helmet.input, { group: Group.Rider, level, rate, vital: true, take });
    if (this.breath && BREATHED_OUT.has(sound)) mist(level * MISTY);

    this.wait = this.breath ? this.breath.length * OVERLAP : 0.3;
  }
}
