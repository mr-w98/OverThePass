import { Vector3, Vector4 } from 'three';
import { felt } from '../chase/feel/felt';
import { clamp, damp, saturate, smoothstep } from '../core/math';
import { RideMode, type RideState } from '../core/types';
import type { Vehicle } from '../game/Vehicle';
import type { Route } from '../road/route';
import type { StreetLamp } from '../world/props/StreetLamps';
import { GLOWS, lampUniforms } from './lamps';

const HEAD_POWER = 2.6;
const HEAD_DIP = 0.075;
const HEAD_LEAST = 0.34;
const HAULED = 0.54;
const HAULED_FAR = 0.34;
const SHAKEN = 3.5;
const HEAD_EASE = 3.2;
const TAIL = new Vector3(0, 0.825, 0.83);
const TAIL_POWER = 0.06;
const STOP_POWER = 1.9;
const LOOK = 13;
const TURN_LIMIT = 0.3;
const LEVELLING = 0.72;
const FAR_LOOK = 48;
const FAR_SECONDS = 1.6;
const FAR_RISE = 0.9;
const FAR_TURN = 0.55;
const EAVE = new Vector3(1, 0.64, 0.34);
const STREET = new Vector3(0.62, 0.8, 0.82);
const EAVE_POWER = 0.42;
const EAVE_SPREAD = 0.45;
const STREET_POWER = 2.1;
const LURE_POWER = 3.6;
const SIGHT = 150;
const URGENT = 8;
const HANDOVER = 0.4;

export interface EventGlow {
  readonly place: Vector4;
  readonly tint: Vector3;
  readonly round?: number;
}

export interface PathAhead {
  lineAhead(s: number, d: number, ahead: number): number;
}

export class NightLamps {
  private turn = 0;
  private stop = 0;
  private beam = 1;
  private readonly up = new Vector3();
  private readonly raised = new Vector3();
  private readonly target = new Vector3();
  private readonly weights = new Float32Array(GLOWS + 1);
  private readonly spots = Array.from({ length: GLOWS + 1 }, () => new Vector4());
  private readonly tints = Array.from({ length: GLOWS + 1 }, () => new Vector4());

  aim(state: Readonly<RideState>, vehicle: Vehicle, dt: number): void {
    const { headlight, chassis } = vehicle.bike;
    const { uFront, uFrontAim, uFrontSide, uFrontUp, uTail, uTailAim } = lampUniforms;
    const riding = state.mode === RideMode.Riding;
    const bend = riding ? clamp((state.yawRate / Math.max(state.speed, 6)) * LOOK, -TURN_LIMIT, TURN_LIMIT) : 0;
    this.turn = dt > 0 ? damp(this.turn, bend, 5, dt) : this.turn;

    this.up.set(0, 1, 0).transformDirection(chassis.matrixWorld);
    this.up.lerp(this.raised.set(0, 1, 0), riding ? LEVELLING : 0).normalize();
    uFrontAim.value.copy(headlight.direction).addScaledVector(this.up, HEAD_DIP + felt.squat * Math.sqrt(felt.squat) * HAULED).applyAxisAngle(this.up, this.turn + felt.quake * SHAKEN).normalize();
    uFrontSide.value.crossVectors(uFrontAim.value, this.up).normalize();
    uFrontUp.value.crossVectors(uFrontSide.value, uFrontAim.value);
    const wanted = riding ? Math.max(HEAD_LEAST, headlight.power) : headlight.power;
    this.beam = dt > 0 ? damp(this.beam, wanted, HEAD_EASE, dt) : this.beam;
    uFront.value.set(headlight.position.x, headlight.position.y, headlight.position.z, this.beam * HEAD_POWER);

    const braking = riding && Math.max(state.brake, state.brakeFront, state.brakeRear) > 0.03 ? 1 : 0;
    this.stop = dt > 0 ? damp(this.stop, braking, 34, dt) : this.stop;
    const whole = 1 - 0.5 * smoothstep(0.7, 1, state.damage.total);
    this.raised.copy(TAIL).applyMatrix4(chassis.matrixWorld);
    uTail.value.set(this.raised.x, this.raised.y, this.raised.z, (TAIL_POWER + this.stop * STOP_POWER) * whole);
    uTailAim.value.set(0, 0, 1).transformDirection(chassis.matrixWorld);
  }

  scout(state: Readonly<RideState>, route: Route, path: PathAhead, dt: number): void {
    const { uFront, uFrontAim, uFrontUp, uFar } = lampUniforms;
    const { target } = this;
    const ahead = FAR_LOOK + state.speed * FAR_SECONDS;
    const aim = uFrontAim.value;
    route.toWorld(state.s + ahead, path.lineAhead(state.s, state.d, ahead), target);
    target.set(target.x - uFront.value.x, target.y + FAR_RISE - uFront.value.y, target.z - uFront.value.z).normalize();
    const turn = Math.atan2(aim.x * target.z - aim.z * target.x, aim.x * target.x + aim.z * target.z);
    if (state.mode !== RideMode.Riding || Math.abs(turn) > FAR_TURN) target.copy(aim);
    if (felt.squat > 0) target.addScaledVector(uFrontUp.value, felt.squat * HAULED_FAR).normalize();

    if (dt > 0) {
      uFar.value.lerp(target, 1 - Math.exp(-4 * dt)).normalize();
    } else if (uFar.value.dot(target) < 0.5) {
      uFar.value.copy(target);
    }
  }

  gather(eye: Readonly<Vector3>, events: readonly EventGlow[], eventCount: number, eaves: readonly Vector4[], street: readonly StreetLamp[]): void {
    const { uGlows, uGlowTints } = lampUniforms;
    const { weights, spots, tints } = this;
    weights.fill(0);

    for (const spot of spots) {
      spot.w = 0;
    }

    for (let i = 0; i < eventCount; i++) {
      const { place, tint, round } = events[i];
      if (place.w > 0) this.offer(eye, place.x, place.y, place.z, place.w, tint, round ?? 0, URGENT);
    }

    for (const lamp of eaves) {
      if (lamp.w > 0) this.offer(eye, lamp.x, lamp.y, lamp.z, lamp.w * EAVE_POWER, EAVE, EAVE_SPREAD, 1);
    }

    for (const { at, power, lure } of street) {
      if (power > 0.02) this.offer(eye, at.x, at.y, at.z, power * (lure ? LURE_POWER : STREET_POWER), STREET, 0, lure ? URGENT : 1);
    }

    const last = GLOWS - 1;
    if (weights[last] > 0) spots[last].w *= saturate((weights[last] - weights[GLOWS]) / (weights[last] * HANDOVER));

    for (let i = 0; i < GLOWS; i++) {
      uGlows.value[i].copy(spots[i]);
      uGlowTints.value[i].copy(tints[i]);
    }
  }

  private offer(eye: Readonly<Vector3>, x: number, y: number, z: number, power: number, tint: Readonly<Vector3>, round: number, rank: number): void {
    const { weights, spots, tints } = this;
    const range = Math.hypot(x - eye.x, y - eye.y, z - eye.z);
    const sight = rank > 1 ? SIGHT * 1.6 : SIGHT;
    const shown = power * (1 - smoothstep(sight * 0.7, sight, range));
    const weight = (rank * shown) / (1 + range * range * 0.004);
    let slot = GLOWS;
    if (weight <= weights[slot]) return;

    while (slot > 0 && weights[slot - 1] < weight) {
      weights[slot] = weights[slot - 1];
      spots[slot].copy(spots[slot - 1]);
      tints[slot].copy(tints[slot - 1]);
      slot--;
    }

    weights[slot] = weight;
    spots[slot].set(x, y, z, shown);
    tints[slot].set(tint.x, tint.y, tint.z, round);
  }

  shift(dx: number, dy: number, dz: number): void {
    const { uFront, uTail, uGlows } = lampUniforms;

    for (const spot of [uFront.value, uTail.value, ...uGlows.value]) {
      spot.x += dx;
      spot.y += dy;
      spot.z += dz;
    }
  }
}
