import { type DirectionalLight, type Object3D, type Scene, Vector3 } from 'three';
import { lerp, smoothstep } from '../../../core/math';
import { atmosphere } from '../../../render/atmosphere';
import { closeup } from '../../../render/closeup';
import { lampUniforms } from '../../../render/lamps';
import type { Vehicle } from '../../../game/Vehicle';

const DEEPEST = 0.02;

const UP = new Vector3(0, 1, 0);
const DAWN = {
  horizon: new Vector3(0.105, 0.135, 0.165),
  zenith: new Vector3(0.034, 0.05, 0.072),
  glow: new Vector3(0.05, 0.046, 0.044),
  sky: new Vector3(0.026, 0.034, 0.044),
  ground: new Vector3(0.008, 0.009, 0.009),
} as const;

export class Night {
  readonly aim = new Vector3(0, 0, -1);
  readonly side = new Vector3(1, 0, 0);
  readonly rise = new Vector3(0, 1, 0);

  darken(vehicle: Vehicle, share: number): number {
    const { uHorizon, uZenith, uSunColor, uAmbientSky, uAmbientGround } = atmosphere;
    const scale = lerp(1, Math.min(1, DEEPEST / Math.max(uAmbientSky.value.y, 1e-4)), share);

    for (const { value } of [uHorizon, uZenith, uSunColor, uAmbientSky, uAmbientGround]) {
      value.multiplyScalar(scale);
    }

    for (const scene of [vehicle.outside, vehicle.cabin]) {
      if (!scene) continue;

      scene.environmentIntensity *= scale;
      this.dim(scene, scale);
    }

    return scale;
  }

  daybreak(vehicle: Vehicle, share: number): void {
    const { uHorizon, uZenith, uSunColor, uAmbientSky, uAmbientGround } = atmosphere;
    uHorizon.value.addScaledVector(DAWN.horizon, share);
    uZenith.value.addScaledVector(DAWN.zenith, share);
    uSunColor.value.addScaledVector(DAWN.glow, share);
    uAmbientSky.value.addScaledVector(DAWN.sky, share);
    uAmbientGround.value.addScaledVector(DAWN.ground, share);

    for (const scene of [vehicle.outside, vehicle.cabin]) {
      if (scene) scene.environmentIntensity *= 1 + 2.2 * share;
    }
  }

  private dim(scene: Scene, scale: number): void {
    for (const node of scene.children as Object3D[]) {
      const light = node as DirectionalLight;
      if (light.isDirectionalLight) light.intensity *= scale;
    }
  }

  beam(from: Vector3, goal: Vector3, power: number): void {
    const { uFront, uFrontAim, uFrontSide, uFrontUp, uFar } = lampUniforms;
    const { aim, side, rise } = this;
    aim.subVectors(goal, from).normalize();
    side.crossVectors(aim, UP).normalize();
    uFront.value.set(from.x, from.y, from.z, power);
    uFrontAim.value.copy(aim);
    uFrontSide.value.copy(side);
    rise.crossVectors(side, aim);
    uFrontUp.value.copy(rise);
    uFar.value.copy(aim);
  }

  close(slot: number, at: Vector3, tint: readonly [number, number, number], power: number): void {
    const { uCloseAt, uCloseTint } = lampUniforms;
    uCloseAt.value[slot].set(at.x, at.y, at.z, power);
    uCloseTint.value[slot].set(...tint);
  }

  flash(aimAt: Vector3, power: number): void {
    const { uFlash } = atmosphere;
    if (power <= uFlash.value.w) return;

    uFlash.value.set(aimAt.x, aimAt.y, aimAt.z, power);
  }

  soak(share: number): void {
    lampUniforms.uFrontSoak.value = share;
  }

  near(distance: number): void {
    closeup.near = distance;
  }

  clear(): void {
    closeup.near = 0;
    lampUniforms.uFrontSoak.value = 1;

    for (const at of lampUniforms.uCloseAt.value) {
      at.w = 0;
    }
  }
}

export const strike = (time: number, at: number): number => {
  const since = time - at;
  if (since < 0) return 0;

  return smoothstep(0, 0.03, since) * Math.exp(-since * 5) + 0.7 * smoothstep(0.11, 0.14, since) * Math.exp(-Math.max(0, since - 0.12) * 4);
};
