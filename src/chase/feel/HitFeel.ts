import { type Object3D, Vector3 } from 'three';
import { BIKE, LEVER, RIDER } from '../../bike/dimensions';
import { clamp, damp, saturate, smoothstep } from '../../core/math';
import { RideMode, type RideState } from '../../core/types';
import { BLIND } from '../../render/Pipeline';
import { Attack, type Blow, BikePiece, type HuntState, Limb, Phase, Struck } from '../hunt/types';
import { SHATTERING } from './breakage';
import { EyeShine } from './EyeShine';
import { felt, forget, Spill } from './felt';
import { Locks } from './Locks';
import { Muscle } from './muscles';
import { Nerves } from './Nerves';
import { Grit, Splinters } from './Splinters';
import { Tempest } from './Tempest';

interface Force {
  readonly shift: number;
  readonly roll: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly shoulder: number;
  readonly flinch: number;
  readonly wrench: number;
  readonly rattle: number;
  readonly shiver: number;
  readonly focus: number;
  readonly dim: number;
}

const FORCES: Record<Struck, Force> = {
  [Struck.Graze]: { shift: 0.003, roll: 0.005, yaw: 0.002, pitch: 0.001, shoulder: 0.03, flinch: 0.13, wrench: 0.005, rattle: 0, shiver: 0.0016, focus: 0, dim: 0 },
  [Struck.Body]: { shift: 0.052, roll: 0.12, yaw: 0.05, pitch: 0.075, shoulder: 0.085, flinch: 0.1, wrench: 0.05, rattle: 0.3, shiver: 0.004, focus: 1, dim: 0.36 },
  [Struck.Part]: { shift: 0.007, roll: 0.012, yaw: 0.004, pitch: 0.012, shoulder: 0.022, flinch: 0.04, wrench: 0.085, rattle: 1, shiver: 0.012, focus: 0.07, dim: 0 },
};

const SPOTS: Record<BikePiece, Vector3> = {
  [BikePiece.None]: BIKE.gripCenter,
  [BikePiece.MirrorLeft]: BIKE.mirrorCenter,
  [BikePiece.MirrorRight]: BIKE.mirrorCenter,
  [BikePiece.LeverLeft]: LEVER.bladeTo,
  [BikePiece.LeverRight]: LEVER.bladeTo,
  [BikePiece.Gauge]: BIKE.gaugeCenter,
  [BikePiece.Tail]: new Vector3(0.2, 0.8, 0.7),
};

const TAIL_SHOVE = 0.022;
const TAIL_NOD = 0.03;
const REDUCED = 0.2;
const BARE_BARS = 0.4;
const SLACK_FADE = 9;
const DIM_HOLD = 0.1;
const DIM_RISE = 34;
const DIM_FALL = 5.2;
const DIM_GAP = 0.5;
const CLEAR_BY = 0.24;
const CLEAR_AGAIN = 0.6;
const GHOST = 0.03;
const WATER_RATE = 90;
const FLECK_EVERY = 5;
const DRIP_REACH = 3.2;
const NUDGE_NOD = 0.03;
const NUDGE_SHOVE = 0.012;
const SLAP_REACH = 4.6;
const SLAP_DROPS = 9;
const BREATH_AFTER = 0.7;
const BREATH_REARM = 6.5;
const BREATH_DEPTH = 0.62;

const NEARBY = new Set([Phase.Chasing, Phase.Flanking, Phase.Winding, Phase.Striking, Phase.Abreast]);

const way = new Vector3();
const from = new Vector3();
const pace = new Vector3();

export class HitFeel {
  motion = 1;
  readonly splinters = new Splinters();
  readonly eyes = new EyeShine();
  readonly tempest = new Tempest();
  readonly nerves = new Nerves();
  readonly locks = new Locks();

  private readonly calmer = matchMedia('(prefers-reduced-motion: reduce)');
  private readonly head = {
    x: new Muscle(2.5, 0.5, 0.075, 1.5),
    y: new Muscle(2.8, 0.55, 0.04, 1.7),
    z: new Muscle(2.4, 0.55, 0.075, 1.5),
    pitch: new Muscle(2.6, 0.5, 0.11, 1.6),
    yaw: new Muscle(2.3, 0.58, 0.075, 1.5),
    roll: new Muscle(2.4, 0.5, 0.16, 1.4),
  };

  private readonly arms = [0, 1].map(() => ({ x: new Muscle(2.7, 0.62, 0.09, 1.7), y: new Muscle(2.7, 0.62, 0.05, 1.7), z: new Muscle(2.7, 0.62, 0.11, 1.7) }));
  private readonly flinches = [new Muscle(7.2, 0.34, 0.15), new Muscle(7.2, 0.34, 0.15)];
  private readonly bars = new Muscle(4.4, 0.26, 0.12);
  private readonly stems = [new Muscle(11, 0.055, 0.018), new Muscle(11.7, 0.055, 0.018)];
  private readonly focus = new Muscle(0.92, 0.74, 1.15);
  private readonly drift = new Vector3(1, 0, 0);
  private slack = 0;
  private rattle = 0;
  private dimming = 0;
  private dimmed = Infinity;
  private hazed = 0;
  private struckFor = Infinity;
  private clearFrom = 0;
  private owed = 0;
  private flecks = 0;
  private hidden = 0;
  private slapped = true;
  private nudged = 0;
  private breathed = false;
  private last = -1;

  enter(cockpit: Object3D): void {
    cockpit.add(this.splinters.root, this.locks.mesh);
    this.reset();
  }

  leave(): void {
    this.splinters.root.removeFromParent();
    this.locks.mesh.removeFromParent();
    this.reset();
  }

  reset(): void {
    for (const muscle of [...Object.values(this.head), ...this.arms.flatMap((arm) => Object.values(arm)), ...this.flinches, this.bars, ...this.stems, this.focus]) {
      muscle.rest();
    }

    this.splinters.clear();
    this.slack = 0;
    this.rattle = 0;
    this.dimming = 0;
    this.dimmed = Infinity;
    this.hazed = 0;
    this.struckFor = Infinity;
    this.clearFrom = 0;
    this.owed = 0;
    this.hidden = 0;
    this.breathed = false;
    this.last = -1;
    this.tempest.reset();
    this.nerves.reset();
    this.locks.hang(0, 1, 0);
    forget();
  }

  update(blows: readonly Readonly<Blow>[], hunt: Readonly<HuntState>, state: Readonly<RideState>, dt: number): void {
    felt.spills.length = 0;
    if (dt <= 0) return;

    const riding = state.mode === RideMode.Riding;

    for (const blow of blows) {
      if (blow.id <= this.last) continue;

      this.last = blow.id;
      if (riding) this.take(blow, state);
    }

    this.tempest.update(hunt, state, dt);
    this.nerves.update(hunt, state, riding, saturate(this.motion) * (this.calmer.matches ? REDUCED : 1), dt);
    this.locks.hang(this.nerves.hair, felt.climber, this.nerves.sway);
    this.nudge(hunt);
    this.settle(dt);
    if (riding) this.foreshadow(hunt, state, dt);
    this.slap(hunt, state, riding);
    this.cloud(hunt, riding, dt);
    this.splinters.update(state.position, state.yaw, RIDER.eye, state.speed, dt);
  }

  private nudge(hunt: Readonly<HuntState>): void {
    if (this.nudged === felt.nudges) return;

    this.nudged = felt.nudges;
    this.head.pitch.kick(-NUDGE_NOD);
    this.head.z.kick(-NUDGE_SHOVE);
    this.head.roll.kick((hunt.side >= 0 ? -1 : 1) * NUDGE_NOD * 0.7);
  }

  private take(blow: Readonly<Blow>, state: Readonly<RideState>): void {
    const { head, arms, stems } = this;
    const force = FORCES[blow.struck];
    const power = 0.62 + 0.38 * saturate(blow.power);
    const side = blow.side >= 0 ? 1 : -1;
    way.copy(blow.push);
    if (way.lengthSq() < 1e-6) way.set(side, 0.1, -0.6);
    way.normalize();

    head.x.kick(way.x * force.shift * power);
    head.y.kick((way.y * 0.5 - 0.22) * force.shift * power);
    head.z.kick(way.z * force.shift * power);
    head.roll.kick(-way.x * force.roll * power);
    head.yaw.kick(-way.x * force.yaw * power);
    head.pitch.kick((way.z * 0.85 - Math.abs(way.x) * 0.25) * force.pitch * power);

    if (blow.piece === BikePiece.Tail) {
      head.z.kick(-TAIL_SHOVE * power);
      head.pitch.kick(TAIL_NOD * power);
    }

    arms.forEach((arm, i) => {
      const near = (i === 0 ? 1 : -1) === side ? 1 : 0.36;
      arm.x.kick(way.x * force.shoulder * 0.75 * power * near);
      arm.y.kick(-force.shoulder * 0.3 * power * near);
      arm.z.kick((way.z - 0.25) * force.shoulder * power * near);
      if (near === 1) this.flinches[i].kick(force.flinch * power);
    });

    this.bars.kick(-side * force.wrench * power);
    this.rattle = Math.max(this.rattle, force.rattle * power);
    stems.forEach((stem, i) => {
      const near = (i === 0 ? 1 : -1) === side ? 1 : 0.4;
      stem.kick((i === 0 ? 1 : -1) * force.shiver * power * near);
    });

    if (blow.struck === Struck.Body) {
      this.slack = 1;
      this.stun(power, force);
    } else if (force.focus > 0) {
      this.focus.value = Math.max(this.focus.value, force.focus);
    }

    if (blow.struck !== Struck.Part) felt.spills.push({ kind: blow.struck === Struck.Body ? Spill.Burst : Spill.Brush, side, lift: clamp(way.y, -0.4, 0.6), power });
    this.scatter(blow, side, power, state);
  }

  private stun(power: number, force: Force): void {
    this.drift.set(-way.x, way.z * 0.35 + way.y * 0.4, 0);
    if (this.drift.lengthSq() < 0.02) this.drift.set(0.5, -0.4, 0);
    this.drift.normalize();
    this.clearFrom = this.struckFor < CLEAR_AGAIN ? 0.6 * smoothstep(0, CLEAR_AGAIN, CLEAR_AGAIN - this.struckFor) : 0;
    this.struckFor = 0;
    this.focus.value = Math.max(this.focus.value, force.focus * power);
    this.focus.velocity = 0;

    if (this.dimmed < DIM_GAP) return;

    this.dimmed = 0;
    this.dimming = force.dim * power;
  }

  private settle(dt: number): void {
    const { head, arms, stems, motion } = this;
    const ease = saturate(motion) * (this.calmer.matches ? REDUCED : 1);
    const loose = BARE_BARS + (1 - BARE_BARS) * ease;
    this.slack = damp(this.slack, 0, SLACK_FADE, dt);
    this.rattle = damp(this.rattle, 0, 7.5, dt);
    this.struckFor += dt;
    this.dimmed += dt;

    felt.shift.set(head.x.update(this.slack, dt), head.y.update(this.slack, dt), head.z.update(this.slack, dt)).multiplyScalar(ease);
    felt.turn.set(head.pitch.update(this.slack, dt), head.yaw.update(this.slack, dt), head.roll.update(this.slack, dt)).multiplyScalar(ease);
    arms.forEach((arm, i) => {
      felt.shoulders[i].set(arm.x.update(this.slack, dt), arm.y.update(this.slack, dt), arm.z.update(this.slack, dt)).multiplyScalar(loose);
    });
    this.flinches.forEach((flinch, i) => {
      felt.flinch[i] = flinch.update(0, dt) * loose;
    });
    felt.wrench = this.bars.update(0, dt) * loose;
    felt.rattle = this.rattle * loose;
    stems.forEach((stem, i) => {
      felt.shiver[i] = stem.update(0, dt) * loose;
    });

    const blurred = this.focus.update(0, dt);
    felt.ghost.set(this.drift.x * blurred * GHOST * ease, this.drift.y * blurred * GHOST * ease, Math.abs(blurred));
    felt.clear = Math.max(this.clearFrom, smoothstep(0.03, CLEAR_BY, this.struckFor));
    if (this.dimmed > DIM_HOLD) this.dimming = damp(this.dimming, 0, DIM_FALL, dt);
    this.hazed = damp(this.hazed, this.dimming, DIM_RISE, dt);
    felt.dim = this.hazed < 0.002 ? 0 : this.hazed;
  }

  private scatter(blow: Readonly<Blow>, side: number, power: number, state: Readonly<RideState>): void {
    const { splinters } = this;

    if (blow.struck !== Struck.Part) {
      const body = blow.struck === Struck.Body;
      from.set(-side * 0.3, 1.3, 0.02);

      for (let i = 0; i < (body ? 26 : 9) * power; i++) {
        pace.copy(way).multiplyScalar(body ? 3.4 : 1.6);
        pace.y += 1.1;
        pace.z -= state.speed * 0.12;
        splinters.throw(Grit.Water, from, pace, 1.7, 0.0032 + 0.0034 * ((i * 0.618) % 1), 0.07);
      }

      return;
    }

    const { piece } = blow;
    const mirror = piece === BikePiece.MirrorLeft || piece === BikePiece.MirrorRight;
    const lever = piece === BikePiece.LeverLeft || piece === BikePiece.LeverRight;
    const gauge = piece === BikePiece.Gauge;
    const inward = gauge ? 0 : side * 2.1;
    const whole = blow.power < SHATTERING;
    const thrown = 0.7 + 0.5 * power;
    from.copy(SPOTS[piece]);
    from.x *= gauge ? 1 : -side;

    const lots = [
      [Grit.Glass, mirror ? (whole ? 9 : 30) : gauge ? 14 : 0, 0.0045, 0.0125],
      [Grit.Plastic, piece === BikePiece.Tail ? 14 : whole ? 3 : 9, 0.005, 0.013],
      [Grit.Metal, lever ? 14 : 2, 0.004, 0.01],
    ] as const;

    for (const [kind, many, least, most] of lots) {
      for (let i = 0; i < many; i++) {
        const share = (i * 0.618) % 1;
        pace.set(inward * (0.35 + 1.1 * share), 1.1 + 1.1 * share, -1.6 - 1.4 * share).multiplyScalar(thrown);
        splinters.throw(kind, from, pace, 1.15, least + (most - least) * share * share, 0.035);
      }
    }
  }

  private foreshadow(hunt: Readonly<HuntState>, state: Readonly<RideState>, dt: number): void {
    const poised = (hunt.phase === Phase.Winding || hunt.phase === Phase.Striking) && (hunt.attack === Attack.Swipe || hunt.attack === Attack.Pounce);
    const near = poised ? 1 - smoothstep(1.2, DRIP_REACH, hunt.range) : 0;
    const flung = near * smoothstep(0.35, 0.9, hunt.wind);
    this.owed = flung > 0.02 ? this.owed + dt * WATER_RATE * flung : 0;
    if (this.owed < 1) return;

    from.subVectors(hunt.hand, state.position);
    const cos = Math.cos(state.yaw);
    const sin = Math.sin(state.yaw);
    from.set(clamp(from.x * cos - from.z * sin, -1.1, 1.1), clamp(from.y, 1.1, 1.9), clamp(from.x * sin + from.z * cos, -0.1, 0.5));
    const side = hunt.side >= 0 ? 1 : -1;

    for (; this.owed >= 1; this.owed--) {
      this.flecks++;
      const grain = (this.flecks * 0.618) % 1;
      pace.set(side * (0.5 + 1.6 * grain), -0.3, -5.2 - state.speed * 0.12);
      this.splinters.throw(Grit.Water, from, pace, 1.3, 0.0045 + 0.006 * grain, 0.12);
      if (this.flecks % FLECK_EVERY === 0) felt.spills.push({ kind: Spill.Fleck, side, lift: 0, power: flung });
    }
  }

  private slap(hunt: Readonly<HuntState>, state: Readonly<RideState>, riding: boolean): void {
    const { planted, at } = hunt.limbs[Limb.Hand];
    const fresh = planted && !this.slapped;
    this.slapped = planted;
    if (!fresh || !riding || hunt.range > SLAP_REACH || !NEARBY.has(hunt.phase)) return;

    const near = 1 - smoothstep(1.6, SLAP_REACH, hunt.range);
    const cos = Math.cos(state.yaw);
    const sin = Math.sin(state.yaw);
    way.subVectors(at, state.position);
    const side = way.x * cos - way.z * sin >= 0 ? 1 : -1;
    from.set(side * clamp(Math.abs(way.x * cos - way.z * sin), 0.5, 1.2), 0.55, clamp(way.x * sin + way.z * cos, -0.9, 0.55));

    for (let i = 0; i < SLAP_DROPS * near; i++) {
      const grain = (this.flecks++ * 0.618) % 1;
      pace.set(-side * (0.2 + 0.9 * grain), 2.1 + 1.5 * grain, -2.4 - 2.6 * grain);
      this.splinters.throw(Grit.Water, from, pace, 1.5, 0.0035 + 0.005 * grain, 0.16);
    }

    if (near > 0.35) felt.spills.push({ kind: Spill.Fleck, side: -side, lift: 0, power: near });
  }

  private cloud(hunt: Readonly<HuntState>, riding: boolean, dt: number): void {
    const close = riding && hunt.range < BLIND && NEARBY.has(hunt.phase);
    const near = hunt.side >= 0 ? 0 : 1;
    this.hidden = close ? this.hidden + dt : 0;
    if (hunt.range > BREATH_REARM) this.breathed = false;
    const due = !this.breathed && this.hidden > BREATH_AFTER;

    felt.breath.forEach((depth, i) => {
      felt.breath[i] = due && i === near ? damp(depth, 1, 5, dt) : damp(depth, 0, 1.3, dt);
    });
    if (due && felt.breath[near] > BREATH_DEPTH) this.breathed = true;
  }
}
