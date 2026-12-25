import { Vector3 } from 'three';
import { smoothstep } from '../../../core/math';
import { closeup } from '../../../render/closeup';
import { lampUniforms } from '../../../render/lamps';
import type { HunterUniforms } from '../../creature/hunterMaterial';
import type { Frame } from '../frame';
import { Track } from '../track';
import { RIDE as R } from './beats';

const DASH = new Vector3(0.02, 1.13, -0.36);
const DASH_TINT = new Vector3(0.42, 1, 0.56);
const SKY_TINT = new Vector3(0.7, 0.83, 1);
const POST_TINT = new Vector3(1, 0.94, 0.86);
const EVERY = 1.18;
const DASH_POWER = new Track([[0, 0], [0.5, 0.05], [R.clamp, 0.05], [R.loom, 0.06], [R.stare, 0.13], [R.engulf, 0.13], [R.scrape, 0.06], [R.black, 0.05]]);
const HAND_POWER = new Track([[0.6, 0], [R.clamp, 0.13], [R.twist, 0.18], [R.rip, 0.25], [R.sever, 0.26], [R.surge, 0.42], [5.45, 0.42], [5.75, 0.24], [6.15, 0.24], [R.loom, 0.14], [R.stare, 0.1], [R.engulf, 0.12], [R.scrape, 0.24], [R.black, 0.24]]);
const POST_POWER = new Track([[0.4, 0], [1, 0.5], [R.loom, 0.5], [R.stare, 0.62], [R.engulf, 0.5], [R.scrape, 0.08], [R.swallow, 0.04], [R.black, 0.03]]);
const NEAREST = 0.006;

const spot = new Vector3();

export class Lamps {
  shine(time: number, stage: Frame, wound: Vector3, stump: Vector3, hand: number, dash: number): void {
    closeup.near = NEAREST;
    const { uCloseAt, uCloseTint } = lampUniforms;
    const put = (slot: number, at: Vector3, tint: Vector3, power: number): void => {
      stage.out(at, at);
      uCloseAt.value[slot].set(at.x, at.y, at.z, power);
      uCloseTint.value[slot].copy(tint);
    };

    put(0, spot.copy(DASH), DASH_TINT, DASH_POWER.at(time) * dash);
    put(1, spot.copy(wound).lerp(stump, smoothstep(5.45, 5.75, time) * (1 - smoothstep(6.15, R.loom + 0.1, time)) * 0.6).add(OVER).addScaledVector(TOWARD, smoothstep(R.sever + 0.15, 4.85, time) * (1 - smoothstep(5.45, 5.7, time))), SKY_TINT, HAND_POWER.at(time) * hand);

    const phase = (time / EVERY + 0.3) % 1;
    const passing = smoothstep(0.1, 0.42, phase) * smoothstep(0.82, 0.56, phase);
    const side = Math.floor(time / EVERY + 0.3) % 2 === 0 ? 1 : -1;
    put(2, spot.set(0.95 * side, 1.42, -1.15 + phase * 1.7), POST_TINT, POST_POWER.at(time) * passing);
  }

  face(time: number, stage: Frame, skull: Vector3, facing: Vector3, uniforms: HunterUniforms): void {
    const { uGlimAt, uGlimColor } = uniforms;
    const power = 0.34 * smoothstep(R.loom + 0.1, R.stare, time);
    uGlimAt.value.copy(facing).multiplyScalar(0.2).add(skull);
    uGlimAt.value.x += 0.13;
    uGlimAt.value.y -= 0.16;
    stage.out(uGlimAt.value, uGlimAt.value);
    uGlimColor.value.copy(SKY_TINT).multiplyScalar(power);
  }

  dim(): void {
    closeup.near = 0;

    for (const at of lampUniforms.uCloseAt.value) {
      at.w = 0;
    }
  }
}

const OVER = new Vector3(-0.17, 0.2, -0.02);
const TOWARD = new Vector3(-0.06, 0, -0.12);
