import { Vector3 } from 'three';
import { clamp, damp, lerp, noise2, saturate, smoothstep } from '../../core/math';
import type { RideState } from '../../core/types';
import { atmosphere } from '../../render/atmosphere';
import { closeup } from '../../render/closeup';
import { lampUniforms } from '../../render/lamps';
import { REACHES } from '../creature/holds';
import { dread, lungs } from '../dread';
import { type HuntState, Phase } from '../hunt/types';
import { felt, loosen } from './felt';

const TAU = Math.PI * 2;
const UNHEARD = 3.4;
const SLOW_BREATH = 0.3;
const QUICK_BREATH = 1.15;
const HUM = 0.0021;
const TREMOR = 0.02;
const QUAKE = 0.0042;
const TUGGED = 0.013;
const CLOCK = 4096;
const LETTING_GO = 7;
const NIGHT_LAMPS = 3.5;
const FACE_FAR = 1.7;
const FACE_NEAR = 0.62;
const FACE_TURN = 0.37;
const FACE_TILT = -0.09;
const GLANCE = 0.21;
const LOOK_UNTIL = 1.25;
const WAIST = REACHES[0][1];
const SHOULDER = REACHES[1][1];
const BRUSH_WITHIN = 3.1;
const BRUSH_GAP = 3.6;
const BRUSH_TIME = 0.5;

const LAMPS = [
  { at: new Vector3(0, 1.24, -0.3), tint: new Vector3(0.78, 1, 0.84), power: 0.05 },
  { at: new Vector3(0, 0.95, -1.35), tint: new Vector3(0.92, 0.97, 1), power: 0.34 },
];

const wave = (clock: number, pace: number, shift: number): number => {
  return Math.sin(clock * pace * TAU + shift) * (0.45 + 0.9 * noise2(clock * 1.9, shift, 733));
};

export class Nerves {
  hair = 0;
  sway = 0;

  private clock = 0;
  private breath = 0;
  private heard = 0;
  private unheard = UNHEARD;
  private wetness = 0;
  private puff = 0;
  private heave = 0;
  private relaxed = 0;
  private drag = 0;
  private lurch = 0;
  private present = 1;
  private brushed = 0;
  private wait = BRUSH_GAP;
  private caught = 0;
  private pane = 0;

  reset(): void {
    this.release();
    this.breath = 0;
    this.heard = lungs.serial;
    this.unheard = UNHEARD;
    this.wetness = 0;
    this.puff = 0;
    this.heave = 0;
    this.relaxed = 0;
    this.drag = 0;
    this.lurch = 0;
    this.present = 1;
    this.hair = 0;
    this.brushed = BRUSH_TIME;
    this.wait = BRUSH_GAP;
    this.caught = 0;
    this.pane = 0;
    closeup.face = 0;
    lampUniforms.uBeside.value = 0;
  }

  update(hunt: Readonly<HuntState>, state: Readonly<RideState>, riding: boolean, ease: number, dt: number): void {
    const { level, chase, hush, relief } = dread;
    if (hunt.phase === Phase.Captured) {
      this.release();
      loosen(Math.exp(-LETTING_GO * dt));

      return;
    }

    this.present = damp(this.present, riding ? 1 : 0, 5, dt);
    const live = this.present < 0.004 ? 0 : this.present;
    const frozen = (1 - saturate(hush * 1.25)) ** 2;
    this.clock = (this.clock + dt) % CLOCK;
    this.breathe(level, hush, relief, state.speed, dt);
    this.drape(hunt, riding, state.speed, dt);
    this.haul(hunt, state, riding, ease, dt);

    const shaken = smoothstep(0.18, 0.95, level) * frozen * live;
    const { clock } = this;
    const hum = HUM * shaken * ease * (0.65 + 0.35 * chase);
    felt.hum.set(hum * (wave(clock, 13.1, 0.4) * 0.7 + wave(clock, 7.3, 2.6) * 0.5), hum * 0.55 * wave(clock, 11.3, 4.1), hum * 0.8 * wave(clock, 9.1, 5.7));

    const loose = lerp(0.4, 1, ease);
    const seized = this.drag;
    const grip = Math.max(shaken, seized * 0.9 * live);
    felt.tremor[0] = TREMOR * grip * loose * (wave(clock, 8.7, 1.1) + 0.6 * wave(clock, 12.3, 3.3));
    felt.tremor[1] = TREMOR * grip * loose * (wave(clock, 9.4, 6.2) + 0.6 * wave(clock, 11.7, 8.8));
    felt.quake = loose * (QUAKE * shaken * wave(clock, 8.9, 7.4) + TUGGED * seized * (0.5 + this.lurch) * live * (wave(clock, 6.7, 9.9) + 0.5 * wave(clock, 10.6, 11.2)));

    this.relaxed = damp(this.relaxed, relief, relief > this.relaxed ? 2.4 : 0.9, dt);
    felt.crouch = live * saturate(smoothstep(0.1, 0.9, level) * (0.72 + 0.28 * chase) + 0.18 * hush) * (1 - 0.7 * this.relaxed);
    felt.clench = live * (saturate(smoothstep(0.12, 0.8, level) * 0.8 + 0.45 * hush) - 0.4 * this.relaxed);
    felt.heave = live * this.heave * (1 - saturate(hush * 1.3));
    felt.surge = live * ease * (saturate(smoothstep(0.2, 1, level) * 0.6 + chase * 0.55) * (1 - hush) - 0.62 * hush * smoothstep(0.2, 0.7, level));
    felt.fog = live * saturate(this.wetness);
    felt.pinch = live * saturate(smoothstep(0.14, 0.95, level) * 0.78 + 0.22 * hush * level) * (1 - 0.5 * this.relaxed);
  }

  private release(): void {
    if (this.present === 0) return;

    this.present = 0;
    this.hair = 0;
    closeup.face = 0;
    lampUniforms.uBeside.value = 0;
    LAMPS.forEach((_, i) => {
      lampUniforms.uCloseAt.value[i].w = 0;
    });
  }

  private breathe(level: number, hush: number, relief: number, speed: number, dt: number): void {
    this.unheard += dt;

    if (lungs.serial !== this.heard) {
      this.heard = lungs.serial;
      this.unheard = 0;
      this.breathOut(lungs.strength);
    }

    if (this.unheard > UNHEARD && hush < 0.45) {
      const pace = lerp(SLOW_BREATH, QUICK_BREATH, smoothstep(0.1, 0.9, level)) * (1 - 0.35 * relief);
      this.breath += dt * pace;

      if (this.breath >= 1) {
        this.breath %= 1;
        this.breathOut(lerp(0.3, 1, Math.max(smoothstep(0.1, 0.85, level), relief)));
      }
    }

    const drying = lerp(0.34, 0.8, smoothstep(4, 26, speed)) * lerp(1.25, 0.8, level);
    this.wetness = damp(this.wetness, 0, drying, dt) + this.puff * 1.25 * dt;
    this.puff = damp(this.puff, 0, 3.6, dt);
    const drawn = Math.sin(Math.PI * clamp(this.breath, 0, 1)) * smoothstep(0.1, 0.8, level);
    this.heave = damp(this.heave, this.unheard > UNHEARD ? drawn : saturate(1 - this.puff), 9, dt);
  }

  private breathOut(strength: number): void {
    this.puff = Math.max(this.puff, strength);
  }

  private drape(hunt: Readonly<HuntState>, riding: boolean, speed: number, dt: number): void {
    const beside = riding && hunt.phase === Phase.Flanking && hunt.range < BRUSH_WITHIN;
    const climbing = riding && hunt.phase === Phase.Gripping && !hunt.fallen ? smoothstep(SHOULDER - 0.06, SHOULDER + 0.22, hunt.climb) : 0;
    this.wait -= beside ? dt : 0;
    this.brushed += dt;

    if (this.wait <= 0) {
      this.brushed = 0;
      felt.nudges++;
      this.wait = BRUSH_GAP * (1 + noise2(this.clock, 4.7, 211));
    }

    const brush = this.brushed < BRUSH_TIME ? Math.sin((Math.PI * this.brushed) / BRUSH_TIME) * 0.55 : 0;
    const wanted = Math.max(climbing, brush);
    this.hair = damp(this.hair, wanted, wanted > this.hair ? 12 : 7, dt);
    if (this.hair < 0.003) this.hair = 0;
    this.sway = (this.sway + dt * lerp(0.7, 1.5, smoothstep(4, 24, speed))) % 512;
  }

  private dash(state: Readonly<RideState>, held: boolean): void {
    const { uCloseAt, uCloseTint, uFront } = lampUniforms;
    const cos = Math.cos(state.yaw);
    const sin = Math.sin(state.yaw);
    const night = lerp(NIGHT_LAMPS, 1, smoothstep(0.028, 0.075, atmosphere.uAmbientSky.value.y));
    const share = this.present * (0.6 + 0.4 * dread.level) * (held ? 1.25 : 1) * night;

    LAMPS.forEach(({ at, tint, power }, i) => {
      const x = at.x * cos + at.z * sin;
      const z = -at.x * sin + at.z * cos;
      const lit = i === 0 ? 1 : Math.min(1, uFront.value.w);
      uCloseAt.value[i].set(state.position.x + x, state.position.y + at.y, state.position.z + z, power * share * lit);
      uCloseTint.value[i].copy(tint);
    });
  }

  private surviving(hunt: Readonly<HuntState>, state: Readonly<RideState>): number {
    const { mirrorLeft, mirrorRight, leverLeft, leverRight } = state.damage;
    const left = mirrorLeft < 0.9 && leverLeft < 0.5;
    const right = mirrorRight < 0.9 && leverRight < 0.5;
    if (left && right) return hunt.side >= 0 ? 1 : -1;

    return left ? 1 : right ? -1 : 0;
  }

  private loom(held: boolean, hunt: Readonly<HuntState>): void {
    if (!held || this.pane === 0 || hunt.climb > SHOULDER) {
      closeup.face = 0;

      return;
    }

    closeup.face = lerp(FACE_FAR, FACE_NEAR, smoothstep(0, SHOULDER, hunt.climb) ** 0.7);
    closeup.turn = this.pane * FACE_TURN;
    closeup.tilt = FACE_TILT;
  }

  private haul(hunt: Readonly<HuntState>, state: Readonly<RideState>, riding: boolean, ease: number, dt: number): void {
    const held = riding && hunt.phase === Phase.Gripping && !hunt.fallen;
    const pulled = held ? 0.42 + 0.58 * hunt.pull : 0;
    this.drag = damp(this.drag, held ? 1 : 0, held ? 14 : 3.2, dt);
    this.lurch = damp(this.lurch, pulled, pulled > this.lurch ? 17 : 5, dt);
    felt.squat = this.lurch;
    felt.climb = held ? hunt.climb : damp(felt.climb, 0, 5, dt);
    felt.climber = hunt.side >= 0 ? 1 : -1;
    this.dash(state, held);
    lampUniforms.uBeside.value = riding ? Math.max(hunt.leer, held ? lerp(0.6, 0.34, smoothstep(WAIST, SHOULDER, hunt.climb)) : 0) : 0;
    this.caught = held ? this.caught + dt : 0;
    if (held && this.pane === 0) this.pane = this.surviving(hunt, state);
    if (!held) this.pane = 0;
    this.loom(held, hunt);
    const looking = smoothstep(0.12, 0.42, this.caught) * (1 - smoothstep(LOOK_UNTIL, LOOK_UNTIL + 0.6, this.caught));
    felt.glance = damp(felt.glance, this.pane * GLANCE * looking * ease, 14, dt);
  }
}
