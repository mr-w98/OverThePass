import type { Vector3 } from 'three';
import { Random, clamp, lerp, saturate, smoothstep } from '../../core/math';
import { SurfaceKind, type SurfaceSample } from '../../core/types';
import type { Route, SurfaceMap } from '../../road/route';
import { createSurface } from '../../physics/rideState';
import { FOOTING, landingAt, widthAt } from '../creature/stance';
import type { Body } from './Body';
import { GAIT } from './tuning';
import { type HuntState, Limb } from './types';

export interface Steps {
  landed(limb: Limb, strength: number): void;
  slipped(aside: number, strength: number): void;
}

const LIMBS = [Limb.FootLeft, Limb.FootRight, Limb.Hand] as const;
const WRAPPED = 0.97;
const STILL = 0.35;
const WET_SLIP = 0.16;
const LOWERING = 0.24;

export const cadenceAt = (speed: number): number => {
  if (speed < GAIT.walkSpeed) return lerp(GAIT.slow, GAIT.walk, saturate(speed / GAIT.walkSpeed));

  return lerp(GAIT.walk, GAIT.sprint, saturate((speed - GAIT.walkSpeed) / (GAIT.sprintSpeed - GAIT.walkSpeed)));
};

export class Gait {
  film = 0.7;
  withheld = false;
  airborne = false;
  pace = 0;
  hurry = 1;
  inward = 0;
  onward = 0;

  private held = false;
  private skips = false;
  private arc = 0;
  private fate = new Random(1);
  private readonly ground: SurfaceSample = createSurface();

  constructor(
    private readonly route: Route,
    private readonly surface: SurfaceMap,
    private readonly steps: Steps,
  ) {}

  reset(seed: number, mine: HuntState, body: Body): void {
    this.fate = new Random((seed ^ 0x1b873593) >>> 0);
    this.withheld = false;
    this.held = false;
    this.stand(mine, body);
  }

  stand(mine: HuntState, body: Body): void {
    this.airborne = false;
    this.held = this.withheld;
    this.skips = false;
    this.arc = 0;
    this.pace = 0;
    this.hurry = 1;
    this.inward = 0;
    this.onward = 0;
    mine.stride = 0.36;
    mine.cadence = 0;

    for (const i of LIMBS) {
      const limb = mine.limbs[i];
      limb.planted = !this.withheld || i !== Limb.Hand;
      limb.withheld = this.withheld && i === Limb.Hand;
      limb.swing = limb.planted ? 1 : 0;
      this.point(i, body, 0, limb.at);
      limb.from.copy(limb.at);
    }
  }

  get period(): number {
    return this.pace > 0 ? 1 / this.pace : Infinity;
  }

  untilHand(mine: Readonly<HuntState>): number {
    return ((FOOTING[Limb.Hand].touch - mine.stride + 1) % 1) / Math.max(this.pace, 0.1);
  }

  leap(mine: HuntState, body: Body, seconds: number): void {
    this.airborne = true;

    for (const i of LIMBS) {
      const limb = mine.limbs[i];
      limb.planted = false;
      limb.swing = 0;
      limb.from.copy(limb.at);
      this.point(i, body, seconds, limb.at);
    }
  }

  step(mine: HuntState, body: Body, dt: number): void {
    if (this.airborne) return;

    const moving = body.speed > STILL;
    const wanted = moving ? cadenceAt(body.speed) * this.hurry : 0;
    this.pace = this.withheld && this.pace > 0 && moving && this.hurry === 1 ? this.pace : wanted;
    mine.cadence = this.pace;

    if (this.pace === 0) {
      if (this.withheld) this.raise(mine);

      return;
    }

    const before = mine.stride;
    const after = before + this.pace * dt;
    mine.stride = after % 1;

    if (this.held && !this.withheld) this.lower(mine);
    this.held = this.withheld;

    for (const i of LIMBS) {
      this.swing(i, mine, body, before, after);
    }
  }

  private raise(mine: HuntState): void {
    const limb = mine.limbs[Limb.Hand];
    this.held = true;
    limb.withheld = true;
    if (!limb.planted) return;

    limb.planted = false;
    limb.swing = 0;
    limb.from.copy(limb.at);
  }

  private lower(mine: HuntState): void {
    const limb = mine.limbs[Limb.Hand];
    if (limb.planted) return;

    const left = 1 - ((mine.stride - FOOTING[Limb.Hand].touch + 1) % 1);
    this.skips = left / this.pace < LOWERING;
    this.arc = left + (this.skips ? 1 : 0);
    limb.swing = 0;
    limb.from.copy(mine.hand);
  }

  private swing(which: Limb, mine: HuntState, body: Body, before: number, after: number): void {
    const { touch } = FOOTING[which];
    const limb = mine.limbs[which];
    const width = widthAt(which, body.speed, this.pace);
    const age = (mine.stride - touch + 1) % 1;
    const held = which === Limb.Hand && this.withheld;
    const lands = (before < touch && after >= touch) || after >= touch + 1;

    if (limb.planted) {
      if (!lands && (age < width || age > WRAPPED)) return;

      limb.planted = false;
      limb.swing = 0;
      limb.from.copy(limb.at);
    }

    limb.withheld = held;

    const lowering = which === Limb.Hand && this.arc > 0;

    if (lands && !held && lowering && this.skips) {
      this.skips = false;
    } else if (lands && !held) {
      if (lowering) this.arc = 0;
      this.land(which, mine, body);

      return;
    }

    const left = 1 - age + (lowering && this.skips ? 1 : 0);

    if (lowering && !held) {
      limb.swing = clamp(1 - left / this.arc, limb.swing, 1);
      this.point(which, body, left / this.pace, limb.at);

      return;
    }

    limb.swing = held && limb.swing > 0.98 ? limb.swing : clamp(1 - left / (1 - width), limb.swing, 1);
    this.point(which, body, left / this.pace, limb.at);
  }

  private land(which: Limb, mine: HuntState, body: Body): void {
    const limb = mine.limbs[which];
    this.point(which, body, 0, limb.at);
    limb.planted = true;
    limb.withheld = false;
    limb.swing = 1;
    this.feel(which, body);
    limb.surface = this.ground.kind === SurfaceKind.Asphalt && this.ground.gravel > 0.45 ? SurfaceKind.Gravel : this.ground.kind;
    limb.water = saturate(this.ground.water);
    const weight = which === Limb.Hand ? 0.85 : 1;
    this.steps.landed(which, saturate((0.35 + 0.65 * smoothstep(3, 26, body.speed)) * weight));

    const loose = saturate(limb.water * 0.8 + (limb.surface === SurfaceKind.Gravel ? 0.7 : 0)) * smoothstep(9, 24, body.speed);
    if (this.fate.next() > loose * WET_SLIP) return;

    this.steps.slipped(FOOTING[which].aside > 0 ? 1 : -1, loose);
  }

  private feel(which: Limb, body: Body): void {
    const { way } = body;
    this.surface.sample(body.s + way * this.reach(which, body), body.d + (FOOTING[which].aside + (which === Limb.Hand ? this.inward : 0)) * way, this.film, this.ground);
  }

  private reach(which: Limb, body: Body): number {
    return landingAt(which, body.speed, this.pace) + (which === Limb.Hand ? this.onward : 0);
  }

  private point(which: Limb, body: Body, seconds: number, out: Vector3): void {
    const { way } = body;
    const s = body.s + way * (body.speed * seconds + this.reach(which, body));
    const base = body.baseAt(s) - body.base;
    const inward = which === Limb.Hand ? this.inward : 0;
    this.route.toWorld(s, body.d + base + body.drift * seconds + (FOOTING[which].aside + inward) * way, out);
  }
}
