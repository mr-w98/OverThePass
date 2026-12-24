import { Vector3 } from 'three';
import type { WeatherState } from '../core/types';
import { clamp, damp, lerp, noise2, saturate, smoothstep } from '../core/math';
import { type Course, ROAD } from '../road/course';
import { BIOMES } from '../road/coursePlan';
import { updateAtmosphere } from '../render/atmosphere';
import type { Climate } from './Climate';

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
  };

  readonly visualWind = new Vector3();
  readonly drift = new Vector3();

  private readonly biome = new Float32Array(BIOMES);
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

  private gustAt(time: number): number {
    const slow = noise2(time * 0.21, 4.2, 301);
    const fast = noise2(time * 0.83, 9.1, 302);

    return saturate((slow - 0.52) * 2.6 + (fast - 0.5) * 0.55);
  }

  update(dt: number, s: number, d: number, speed: number): void {
    const state = this.state;
    state.time += dt;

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
    state.fogDensity = dt === 0 ? this.fogAt(s, state.storm) : damp(state.fogDensity, this.fogAt(s, state.storm), 1.2, dt);
    state.canopy = this.course.canopyAt(s);

    const bay = this.course.nearestBay(s);
    const under = smoothstep(bay.shelterStart - 4, bay.shelterStart + 1, s) * (1 - smoothstep(bay.shelterEnd - 1, bay.shelterEnd + 4, s)) * smoothstep(-3.6, -4.8, d);
    state.shelter = damp(state.shelter, under, speed > 3 ? 5 : 2.5, Math.max(dt, 1e-4));
  }

  paint(): void {
    updateAtmosphere(this.state, this.visualWind, this.drift);
  }

  private compose(out: Vector3, base: number, gust: number, veer: number): void {
    const strength = base + gust * 7.5;
    out.copy(this.headwind).multiplyScalar(strength * Math.cos(veer));
    out.addScaledVector(this.cross, strength * Math.sin(veer) + gust * 4.5);
  }
}
