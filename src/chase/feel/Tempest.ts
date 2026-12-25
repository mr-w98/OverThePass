import { Vector3 } from 'three';
import { clamp, damp, hash2, lerp, noise2, saturate, smoothstep } from '../../core/math';
import { RideMode, type RideState } from '../../core/types';
import { bolt, quench } from '../../render/bolt';
import { lampUniforms } from '../../render/lamps';
import { MOUNT } from '../creature/holds';
import { dread } from '../dread';
import { Attack, type HuntState, Limb, Phase } from '../hunt/types';

const LEAST_GAP = 8.5;
const CLOSE_GAP: readonly [number, number] = [12, 19];
const FIRST_GAP = 4;
const WITHIN = 11;
const OPENLY = 4.6;
const RAISED = 1;
const REACHES_TO = 7.8;
const HAND_SPAN = 3.7;
const BODY_SPAN = 5;
const APART = 1.3;
const OPEN_SIDE = 2.6;
const VERGE_SIDE = 1.7;
const LOWEST = 1.7;
const HIGHEST = 4.6;
const LASTS = 2.4;
const SOFT_LASTS = 2.8;
const QUIET = 7;
const BLIND_FROM = 0.55;
const BLIND_LEAVES = 0.9;
const BLINDED = 0.27;
const SEED = 4409;

const GLIMMER = 0.03;
const GLIMMER_VEIL = 0.8;
const GLIMMER_LANDS = 8.6;
const GLIMMER_SPAN = 5.6;
const GLIMMER_BESIDE = 0.45;
const GLIMMER_FOLLOWS = 8;
const GLIMMER_LASTS: readonly [number, number] = [1.7, 2.5];
const GLIMMER_REST: readonly [number, number] = [3.4, 5.2];
const LONG_HIDDEN = 4.8;
const EASED = 0.55;
const BOLT_VEIL = 0.3;
const GLIMMER_WITHIN = 9;
const LAMP_NEAR = 5;
const LAMP_FAR = 46;
const LAMP_GLOW = 0.04;
const LAMP_LEAST = 4;

const mark = new Vector3();
const goal = new Vector3();
const flat = new Vector3();
const ahead = new Vector3();
const left = new Vector3();
const up = new Vector3();

const stroke = (t: number): number => {
  const first = Math.exp(-Math.max(0, t - 0.09) / 0.17);
  const second = 0.84 * smoothstep(0.3, 0.35, t) * Math.exp(-Math.max(0, t - 0.44) / 0.34);

  return smoothstep(0, 0.045, t) * Math.max(first, second) * (1 - smoothstep(LASTS - 0.5, LASTS, t));
};

const swell = (t: number): number => {
  return 0.3 * smoothstep(0, 0.32, t) * Math.exp(-Math.max(0, t - 0.42) / 0.55) * (1 - smoothstep(SOFT_LASTS - 0.5, SOFT_LASTS, t));
};

const frame = (state: Readonly<RideState>): void => {
  const cos = Math.cos(state.yaw);
  const sin = Math.sin(state.yaw);
  const level = Math.cos(state.pitch);
  ahead.set(-sin * level, Math.sin(state.pitch), -cos * level);
  left.set(-cos, 0, sin);
  up.crossVectors(ahead, left).normalize();
  if (up.y < 0) up.negate();
};

export class Tempest {
  private since = Infinity;
  private rested = 0;
  private wait = 0;
  private power = 1;
  private judged = -1;
  private glimmer = Infinity;
  private lasts = 0;
  private hidden = 0;
  private spare = 0;
  private lit = 0;
  private readonly offset = new Vector3();

  constructor() {
    this.reset();
  }

  reset(): void {
    this.since = Infinity;
    this.rested = LEAST_GAP - FIRST_GAP;
    this.wait = LEAST_GAP;
    this.judged = -1;
    this.glimmer = Infinity;
    this.hidden = 0;
    this.spare = GLIMMER_REST[0];
    this.lit = 0;
    quench();
    bolt.hold = 0;
    bolt.blind = 0;
  }

  update(hunt: Readonly<HuntState>, state: Readonly<RideState>, dt: number): void {
    this.rested += dt;
    this.since += dt;
    this.glimmer += dt;
    frame(state);

    if (this.due(hunt, state)) {
      this.strike(hunt, state);
    } else if (this.dim(hunt, state, dt)) {
      this.smoulder(hunt, state);
    }

    this.burn(hunt, state, dt);
  }

  private due(hunt: Readonly<HuntState>, state: Readonly<RideState>): boolean {
    const { phase, attack, attackId, wind, strike, climb, leer, range } = hunt;
    if (this.rested < LEAST_GAP || !this.haunting(hunt, state, WITHIN)) return false;

    if (phase === Phase.Gripping) return attack === Attack.Snatch && climb > MOUNT + 0.06 && this.choose(attackId, 0.7);
    if (phase === Phase.Abreast) return leer > 0.35 && this.choose(Math.round(hunt.time - hunt.since), 0.75);
    if (phase === Phase.Winding && attack === Attack.Swipe) return wind > 0.45 && this.choose(attackId, 0.6);
    if (phase === Phase.Striking && attack === Attack.Pounce) return strike > 0.04 && strike < 0.3 && this.choose(attackId, 0.45);
    if (phase === Phase.Winding || phase === Phase.Striking) return false;

    return this.rested > this.wait && range < OPENLY && this.reaching(hunt);
  }

  private haunting(hunt: Readonly<HuntState>, state: Readonly<RideState>, within: number): boolean {
    const { phase, range, fallen } = hunt;
    if (state.mode !== RideMode.Riding || fallen || bolt.sheet > 0.03 || dread.relief > EASED || range > within) return false;

    return phase !== Phase.Dormant && phase !== Phase.Reeling && phase !== Phase.Captured;
  }

  private reaching(hunt: Readonly<HuntState>): boolean {
    const hand = hunt.limbs[Limb.Hand];

    return !hand.planted && hand.swing > 0.5 && hand.swing < 0.86 && bolt.hand.y - hunt.position.y > RAISED;
  }

  private dim(hunt: Readonly<HuntState>, state: Readonly<RideState>, dt: number): boolean {
    const shown = this.since < 1.4 || this.glimmer < this.lasts || hunt.phase === Phase.Abreast || hunt.phase === Phase.Gripping;
    const near = this.haunting(hunt, state, GLIMMER_WITHIN);
    const poised = hunt.phase === Phase.Winding || hunt.phase === Phase.Striking;
    this.hidden = shown || dread.relief > EASED ? 0 : this.hidden + dt;

    return near && !shown && this.hidden > (poised ? LONG_HIDDEN : this.spare);
  }

  private choose(id: number, chance: number): boolean {
    if (this.judged === id) return false;
    if (hash2(id, bolt.serial, SEED) < chance) return true;

    this.judged = id;

    return false;
  }

  strike(hunt: Readonly<HuntState>, state: Readonly<RideState>): void {
    bolt.serial++;
    this.since = 0;
    this.rested = 0;
    this.glimmer = Infinity;
    this.wait = lerp(CLOSE_GAP[0], CLOSE_GAP[1], hash2(bolt.serial, 5, SEED));
    this.power = lerp(0.88, 1.08, hash2(bolt.serial, 9, SEED));
    this.aim(hunt, state);

    bolt.near = 1 - smoothstep(4, WITHIN, hunt.range);
    bolt.pan = -clamp(this.offset.x / 9, -1, 1);
  }

  private smoulder(hunt: Readonly<HuntState>, state: Readonly<RideState>): void {
    const turn = Math.round(hunt.time * 7);
    this.glimmer = 0;
    this.lasts = lerp(GLIMMER_LASTS[0], GLIMMER_LASTS[1], hash2(turn, 3, SEED));
    this.spare = lerp(GLIMMER_REST[0], GLIMMER_REST[1], hash2(turn, 7, SEED));
    if (this.lit === 0) this.stalk(hunt, state, 1);
  }

  private stalk(hunt: Readonly<HuntState>, state: Readonly<RideState>, share: number): void {
    mark.copy(bolt.crown);
    if (mark.distanceTo(hunt.position) > 4) mark.copy(hunt.position).addScaledVector(up, 1.4);

    mark.sub(state.position);
    const behind = clamp(-mark.dot(ahead), -3, WITHIN);
    const aside = clamp(mark.dot(left), -4, 4);
    const spread = GLIMMER_SPAN / (GLIMMER_LANDS + Math.max(0, behind));
    const side = Math.abs(aside) > 0.3 ? Math.sign(aside) : 1;
    goal.set(aside + (aside - side * GLIMMER_BESIDE) * spread, clamp(mark.dot(up) * (1 + spread), 1.5, HIGHEST), behind + GLIMMER_SPAN);
    this.offset.lerp(goal, share);
  }

  private aim(hunt: Readonly<HuntState>, state: Readonly<RideState>): void {
    frame(state);
    const raised = bolt.hand.y - hunt.position.y > RAISED - 0.2;
    mark.copy(raised ? bolt.hand : bolt.crown);
    if (mark.distanceTo(hunt.position) > 4) mark.copy(hunt.position).addScaledVector(up, 1.4);

    this.solve(state, raised ? HAND_SPAN : BODY_SPAN);
  }

  private solve(state: Readonly<RideState>, span: number): void {
    mark.sub(state.position);
    const behind = clamp(-mark.dot(ahead), -3, WITHIN);
    const aside = clamp(mark.dot(left), -4, 4);
    const high = Math.max(1, mark.dot(up));
    const lands = Math.max(REACHES_TO, 7 - behind);
    const share = span / (lands + behind);
    const mine = REACHES_TO / Math.max(2, behind + span);
    const side = Math.abs(aside) > 0.45 ? Math.sign(aside) : 1;
    const wanted = (side * APART - aside * (1 + share) * mine) / Math.max(0.3, 1 - share * mine);
    const beside = side * clamp(side * wanted, 0.4, side > 0 ? OPEN_SIDE : VERGE_SIDE);
    this.offset.set(aside + (aside - beside) * share, clamp(high * (1 + share), LOWEST, HIGHEST), behind + span);
  }

  private burn(hunt: Readonly<HuntState>, state: Readonly<RideState>, dt: number): void {
    const { since, offset } = this;
    bolt.hold = 1 - smoothstep(QUIET - 1, QUIET, since);
    bolt.blind = since < QUIET ? (bolt.gentle ? 0.3 : 1) * BLINDED * smoothstep(BLIND_FROM, BLIND_FROM + 0.55, since) * Math.exp(-Math.max(0, since - BLIND_FROM - 0.7) * BLIND_LEAVES) : 0;

    if (since < SOFT_LASTS) {
      bolt.flash = saturate(bolt.gentle ? swell(since) : stroke(since)) * this.power;
      bolt.cast = 1;
      bolt.alone = false;
      bolt.veil = BOLT_VEIL;
      bolt.from.copy(state.position).addScaledVector(ahead, -offset.z).addScaledVector(left, offset.x).addScaledVector(up, offset.y);
      this.lit = 0;
      this.face(state);

      return;
    }

    const alive = this.glimmer < this.lasts && this.haunting(hunt, state, GLIMMER_WITHIN + 3);
    const lamp = alive ? 0 : this.passing(hunt, state);
    const breathing = 0.84 + 0.32 * noise2(hunt.time * 1.7, 8.1, SEED);
    const wanted = alive ? GLIMMER * breathing * (1 - smoothstep(this.lasts - 0.8, this.lasts - 0.1, this.glimmer)) : lamp;
    this.lit = damp(this.lit, wanted * (bolt.gentle ? 0.6 : 1), 4.2, dt);

    if (this.lit < 0.001) {
      this.lit = 0;
      if (bolt.flash > 0) quench();

      return;
    }

    bolt.flash = this.lit;
    bolt.cast = 1;
    bolt.alone = true;
    bolt.veil = GLIMMER_VEIL * Math.min(1, this.lit / GLIMMER);
    if (alive) this.stalk(hunt, state, 1 - Math.exp(-GLIMMER_FOLLOWS * dt));
    if (lamp === 0) bolt.from.copy(state.position).addScaledVector(ahead, -offset.z).addScaledVector(left, offset.x).addScaledVector(up, offset.y);
    this.face(state);
  }

  private passing(hunt: Readonly<HuntState>, state: Readonly<RideState>): number {
    if (!this.haunting(hunt, state, WITHIN) || hunt.phase === Phase.Abreast) return 0;

    const { uGlows, uGlowTints } = lampUniforms;
    let best = 0;

    uGlows.value.forEach((spot, i) => {
      if (spot.w <= 0.3 || uGlowTints.value[i].w > 0) return;

      mark.set(spot.x, spot.y, spot.z).sub(state.position);
      const behind = -mark.dot(ahead);
      if (mark.y < LAMP_LEAST || behind < LAMP_NEAR || behind > LAMP_FAR) return;

      const glow = LAMP_GLOW * smoothstep(LAMP_NEAR, LAMP_NEAR + 6, behind) * (1 - smoothstep(LAMP_FAR - 16, LAMP_FAR, behind));
      if (glow <= best) return;

      best = glow;
      bolt.from.set(spot.x, spot.y, spot.z);
    });

    return best;
  }

  private face(state: Readonly<RideState>): void {
    flat.subVectors(bolt.from, state.position).setY(0).normalize();
    bolt.aim.set(flat.x, 0.24, flat.z).normalize();
  }
}
