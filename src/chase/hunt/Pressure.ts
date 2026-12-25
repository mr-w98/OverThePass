import { type Random, lerp, saturate } from '../../core/math';
import { CROSS, FEINT, PRESSURE, SKILL } from './tuning';

export enum Threat {
  Swipe = 0,
  Paw = 1,
  Abreast = 2,
  Snatch = 3,
  Pounce = 4,
  Throw = 5,
  Cross = 6,
  Feint = 7,
}

const NEVER = 9;

export class Pressure {
  next = Threat.Abreast;
  wave = 0;
  met = 0;
  tide = 0;
  skill = 0;

  private left: number = PRESSURE.quota;
  private last = Threat.Paw;
  private finisher = Threat.Pounce;
  private apart = NEVER;
  private shown = false;
  private uncut = NEVER;

  reset(fate: Random): void {
    this.wave = 0;
    this.met = 0;
    this.tide = 0;
    this.skill = 0;
    this.left = PRESSURE.quota;
    this.last = Threat.Paw;
    this.finisher = fate.next() < 0.5 ? Threat.Pounce : Threat.Snatch;
    this.apart = NEVER;
    this.shown = false;
    this.uncut = NEVER;
    this.next = fate.next() < 0.5 ? Threat.Abreast : Threat.Swipe;
  }

  get heat(): number {
    return saturate(this.wave / PRESSURE.waves + SKILL.heat * this.skill);
  }

  learn(evaded: boolean): void {
    this.skill = saturate(this.skill + (evaded ? SKILL.evades : -SKILL.hurts));
  }

  ease(dt: number): void {
    this.skill = Math.max(0, this.skill - SKILL.fades * dt);
  }

  get spent(): boolean {
    return this.left <= 0 && (this.last === Threat.Pounce || this.last === Threat.Throw);
  }

  began(threat: Threat): void {
    this.last = threat;
    if (threat === Threat.Feint) return;

    this.uncut = threat === Threat.Cross ? 0 : this.uncut + 1;
    if (threat === Threat.Cross) return;

    this.met++;
    if (threat !== Threat.Paw && threat !== Threat.Abreast) this.left--;
    this.apart = threat === Threat.Abreast ? 0 : this.apart + 1;
    if (threat === Threat.Abreast) this.shown = true;
    if (threat === Threat.Pounce) this.finisher = Threat.Snatch;
    if (threat === Threat.Snatch) this.finisher = Threat.Pounce;
  }

  choose(time: number, fate: Random): void {
    this.next = this.pick(time, fate);
  }

  private pick(time: number, fate: Random): Threat {
    const { last, left, wave, met } = this;
    const calmer = 1 - PRESSURE.earnest * this.tide;
    if (!this.shown && (met > 1 || time > PRESSURE.overdue)) return Threat.Abreast;
    if (left <= 0) return this.finisher;
    if (last === Threat.Feint || last === Threat.Cross) return fate.next() < FEINT.strikes ? Threat.Swipe : Threat.Snatch;
    if (last === Threat.Abreast || last === Threat.Paw) return fate.next() < (met > 1 ? 0.6 - 0.2 * this.heat : 1) ? Threat.Swipe : Threat.Snatch;

    const weights: readonly (readonly [Threat, number])[] = [
      [Threat.Swipe, last === Threat.Swipe ? 0.55 : 1],
      [Threat.Paw, (0.36 + 0.2 * this.heat) * calmer],
      [Threat.Abreast, this.apart > 1 ? 0.5 * calmer : 0],
      [Threat.Cross, met > 0 && this.uncut > 1 ? CROSS.weight * calmer : 0],
      [Threat.Feint, time > FEINT.from && met > 2 ? FEINT.weight * (0.55 + this.skill) : 0],
      [Threat.Snatch, last === Threat.Snatch || (wave === 0 && met < 3) ? 0 : 0.4 + 0.7 * this.heat],
    ];
    let share = fate.next() * weights.reduce((sum, [, weight]) => sum + weight, 0);

    for (const [threat, weight] of weights) {
      share -= weight;
      if (share < 0) return threat;
    }

    return Threat.Swipe;
  }

  pressOn(fate: Random): void {
    if (this.left <= 0) this.next = this.finisher;
    else if (this.last === Threat.Snatch) this.next = Threat.Swipe;
    else this.next = fate.next() < PRESSURE.grasps ? Threat.Snatch : Threat.Swipe;
  }

  strikeAgain(fate: Random): void {
    this.next = fate.next() < 0.5 ? Threat.Snatch : this.wave > 0 || this.left <= 0 ? Threat.Pounce : Threat.Swipe;
  }

  swap(fate: Random): void {
    if (this.left <= 0) {
      this.next = Threat.Pounce;

      return;
    }

    const others = [Threat.Swipe, Threat.Paw, Threat.Snatch, Threat.Pounce].filter((threat) => threat !== this.next);
    this.next = others[Math.floor(fate.next() * others.length)];
  }

  pause(fate: Random): number {
    if (this.last === Threat.Abreast || this.last === Threat.Paw || this.last === Threat.Cross) return fate.range(...PRESSURE.after);

    const { heat } = this;

    return lerp(fate.range(...PRESSURE.pause), fate.range(...PRESSURE.brisk), heat) * (1 - SKILL.presses * this.skill);
  }

  breathe(time: number, fate: Random): number {
    const { heat, tide } = this;
    this.wave++;
    this.left = Math.min(PRESSURE.most, PRESSURE.quota + Math.round(this.wave * PRESSURE.growth)) + Math.round(PRESSURE.flood * tide);

    if (fate.next() < PRESSURE.posts) this.next = Threat.Throw;
    else this.choose(time, fate);

    const rest = lerp(lerp(fate.range(...PRESSURE.breather), fate.range(...PRESSURE.shortest), heat), fate.range(...PRESSURE.gasp), tide);

    return Math.max(PRESSURE.gasp[0], rest - SKILL.spares * this.skill);
  }
}
