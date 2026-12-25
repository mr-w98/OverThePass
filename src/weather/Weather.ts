import { Vector3 } from 'three';
import type { WeatherState } from '../core/types';
import { clamp, damp, hash2, lerp, noise2, saturate, smoothstep } from '../core/math';
import { type Course, createFrame, ROAD } from '../road/course';
import { BIOMES } from '../road/coursePlan';
import { atmosphere, updateAtmosphere } from '../render/atmosphere';
import { bolt } from '../render/bolt';
import { darken } from '../render/gloom';
import type { Climate } from './Climate';
import { findEventRoof, underEventRoof } from './eventRoof';

const STORM_KNOTS: [number, number][] = [
  [0, 0.34],
  [430, 0.42],
  [900, 0.52],
  [1400, 0.5],
  [1750, 0.72],
  [2150, 0.95],
  [2700, 0.9],
  [3050, 0.74],
  [3300, 0.5],
  [3600, 0.42],
  [3800, 0.42],
];

const FOG_KNOTS: [number, number][] = [
  [0, 0.0085],
  [430, 0.0125],
  [900, 0.0165],
  [1400, 0.0145],
  [1750, 0.021],
  [2150, 0.0275],
  [2700, 0.0245],
  [3050, 0.0225],
  [3350, 0.0185],
  [3600, 0.015],
  [3800, 0.015],
];

const along = (knots: [number, number][], s: number): number => {
  for (let i = 1; i < knots.length; i++) {
    if (s <= knots[i][0]) {
      return lerp(knots[i - 1][1], knots[i][1], smoothstep(knots[i - 1][0], knots[i][0], s));
    }
  }

  return knots[knots.length - 1][1];
};

const JOURNEY_START = 3700;
const BIOME_FOG = [0.0085, 0.0145, 0.0105, 0.0175, 0.0195];
const NIGHT_FOG = [0.0068, 0.0081, 0.0078, 0.0098, 0.0091];
const SETTLED = 0.002;
const DUSK_LEFT = 120;
const NIGHT_FALLEN = 1000;
const FLASH_EVERY = 47;
const FLASH_CHANCE = 0.6;
const FLASH_RISE = 0.16;
const FLASH_FALL = 0.62;
const FLASH_REST = [0.55, 0.3, 0.8, 1, 0.85];
const BOLT_SKY = 0.5;

const journeyStorm = (s: number): number => {
  const slow = noise2(s * 0.00042, 2.6, 611);
  const fast = noise2(s * 0.0017, 5.2, 612);

  return clamp(0.5 + (slow - 0.5) * 1.9 + (fast - 0.5) * 0.4, 0.04, 1);
};

const journeyClearing = (s: number): number => {
  return smoothstep(0.3, 0.1, journeyStorm(s)) * smoothstep(0.35, 0.6, noise2(s * 0.0006, 9.4, 613) + 0.18);
};

export class Weather implements Climate {
  readonly state: WeatherState = {
    time: 0,
    storm: 0.35,
    rain: 0.4,
    film: 0.58,
    wind: new Vector3(),
    gust: 0,
    gustLead: 0,
    fogDensity: 0.009,
    canopy: 0,
    shelter: 0,
    clearing: 0,
    dusk: 0,
    gloom: 0,
    flash: 0,
  };

  mood = 0;
  gentle = matchMedia('(prefers-reduced-motion: reduce)').matches;

  nightfall = 0;

  readonly visualWind = new Vector3();
  readonly drift = new Vector3();

  private readonly biome = new Float32Array(BIOMES);
  private readonly place = new Float32Array(BIOMES);
  private readonly flashAim = new Vector3(0, 1, 0);
  private readonly frame = createFrame();
  private readonly headwind = new Vector3();
  private readonly cross = new Vector3();

  constructor(private readonly course: Course) {
    this.headwind.set(Math.sin(0.62), 0, Math.cos(0.62));
    this.cross.set(this.headwind.z, 0, -this.headwind.x);
    this.reset(ROAD.start);
  }

  reset(s: number): void {
    const state = this.state;
    state.time = 0;
    state.storm = this.stormAt(s);
    state.rain = state.storm;
    state.film = 0.6;
    state.shelter = 0;
    state.fogDensity = this.fogAt(s, state.storm);
    this.update(0, s, -1.6, 0);
  }

  private stormAt(s: number): number {
    return lerp(along(STORM_KNOTS, s), journeyStorm(s), smoothstep(JOURNEY_START, JOURNEY_START + 900, s));
  }

  private fogAt(s: number, storm: number): number {
    const start = along(FOG_KNOTS, s) * (0.86 + 0.34 * (storm - 0.3));

    if (s < JOURNEY_START) return start;

    this.course.biomeAt(s, this.biome);
    let base = 0;

    for (let i = 0; i < BIOMES; i++) {
      base += this.biome[i] * BIOME_FOG[i];
    }

    const journey = Math.max(0.0068, base) * lerp(0.5, 1.5, storm) * lerp(1, 0.5, journeyClearing(s));

    return lerp(start, journey, smoothstep(JOURNEY_START, JOURNEY_START + 900, s));
  }

  private nightFog(storm: number): number {
    let base = 0;
    let total = 0;

    for (let i = 0; i < BIOMES; i++) {
      base += this.place[i] * NIGHT_FOG[i];
      total += this.place[i];
    }

    return (base / Math.max(total, 1e-3)) * lerp(0.88, 1.12, storm);
  }

  private haunt(s: number): void {
    const { state, frame, place } = this;
    this.course.biomeAt(s, place);
    const ahead = this.course.frameAt(s + 60, frame).y;
    const { y } = this.course.frameAt(s, frame);
    const slope = (ahead - y) / 60;
    atmosphere.uLowland.value.set(y, -Math.sin(frame.yaw) * slope, -Math.cos(frame.yaw) * slope, atmosphere.uLowland.value.w);
    if (this.mood === 1) state.flash = this.flashAt(state.time);
    this.nightfall = this.mood === 1 ? smoothstep(ROAD.start + DUSK_LEFT, ROAD.start + NIGHT_FALLEN, s) : 0;
  }

  private flashAt(time: number): number {
    const turn = Math.floor(time / FLASH_EVERY);
    const since = time - (turn + 0.25 + 0.7 * hash2(turn, 3, 907)) * FLASH_EVERY;
    if (since < 0 || since > FLASH_FALL * 6 || hash2(turn, 11, 907) > FLASH_CHANCE) return 0;

    const bearing = hash2(turn, 7, 907) * Math.PI * 2;
    this.flashAim.set(Math.sin(bearing), 0.42, Math.cos(bearing)).normalize();
    let open = 0;

    for (let i = 0; i < BIOMES; i++) {
      open += this.place[i] * FLASH_REST[i];
    }

    const rise = smoothstep(0, FLASH_RISE, since);
    const fall = Math.exp(-Math.max(0, since - FLASH_RISE) / FLASH_FALL);

    return rise * fall * open * lerp(0.55, 1, hash2(turn, 19, 907)) * (this.gentle ? 0.22 : 0.8);
  }

  private gustAt(time: number): number {
    const slow = noise2(time * 0.21, 4.2, 301);
    const fast = noise2(time * 0.83, 9.1, 302);

    return saturate((slow - 0.52) * 2.6 + (fast - 0.5) * 0.55);
  }

  update(dt: number, s: number, d: number, speed: number): void {
    const state = this.state;
    state.time += dt;
    state.gloom = dt === 0 || Math.abs(state.gloom - this.mood) < SETTLED ? this.mood : damp(state.gloom, this.mood, 2.4, dt);
    state.flash = 0;
    if (state.gloom > 0) this.haunt(s);

    const swing = Math.sin((state.time * Math.PI * 2) / 58) * 0.13 + Math.sin((state.time * Math.PI * 2) / 33 + 1.9) * 0.08;
    const target = clamp(this.stormAt(s) + swing * lerp(0.4, 1, this.stormAt(s)), 0.05, 1);
    state.storm = dt === 0 ? target : damp(state.storm, target, 0.22, dt);
    state.rain = damp(state.rain, saturate(state.storm * 1.08 - 0.05), 0.35, dt);

    const wetter = state.rain * 0.92 + 0.08;
    state.film = damp(state.film, wetter, wetter > state.film ? 0.075 : 0.014, dt);

    const exposure = lerp(0.22, 1, this.course.exposureAt(s)) * (1 - 0.45 * this.course.canopyAt(s));
    state.gust = this.gustAt(state.time) * exposure * lerp(0.35, 1, state.storm);
    state.gustLead = this.gustAt(state.time + 0.9) * exposure * lerp(0.35, 1, state.storm);

    const base = (2.2 + 8.5 * state.storm) * exposure;
    const veer = (noise2(state.time * 0.09, 1.3, 303) - 0.5) * 1.1;
    this.compose(state.wind, base, state.gust, veer);
    this.compose(this.visualWind, base, state.gustLead, veer);
    this.drift.addScaledVector(this.visualWind, dt);

    const clearing = s > JOURNEY_START ? journeyClearing(s) : 0;
    state.clearing = dt === 0 ? clearing : damp(state.clearing, clearing, 0.12, dt);
    const fog = state.gloom > 0 ? lerp(this.fogAt(s, state.storm), this.nightFog(state.storm), state.gloom) : this.fogAt(s, state.storm);
    state.fogDensity = dt === 0 ? fog : damp(state.fogDensity, fog, 1.2, dt);
    state.canopy = this.course.canopyAt(s);

    const bay = this.course.nearestBay(s);
    const under = smoothstep(bay.shelterStart - 4, bay.shelterStart + 1, s) * (1 - smoothstep(bay.shelterEnd - 1, bay.shelterEnd + 4, s)) * smoothstep(-3.6, -4.8, d);
    const covered = Math.max(under, underEventRoof(findEventRoof(this.course, s), s, d));
    state.shelter = damp(state.shelter, covered, speed > 3 ? 5 : 2.5, Math.max(dt, 1e-4));
  }

  paint(): void {
    if (this.mood === 1) this.kindle();
    updateAtmosphere(this.state, this.visualWind, this.drift);
    if (this.state.gloom > 0) darken(this.state, this.place, bolt.flash > 0 ? bolt.aim : this.flashAim, this.nightfall);
  }

  private kindle(): void {
    const { state } = this;
    bolt.gentle = this.gentle;
    if (bolt.flash > 0 || bolt.hold > 0) state.flash = 0;
    bolt.sheet = state.flash;
    if (bolt.flash > 0) state.flash = bolt.flash * BOLT_SKY;
  }

  private compose(out: Vector3, base: number, gust: number, veer: number): void {
    const strength = base + gust * 7.5;
    out.copy(this.headwind).multiplyScalar(strength * Math.cos(veer));
    out.addScaledVector(this.cross, strength * Math.sin(veer) + gust * 4.5);
  }
}
