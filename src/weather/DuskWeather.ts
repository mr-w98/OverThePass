import { Vector3 } from 'three';
import { damp, lerp, noise2, saturate } from '../core/math';
import type { WeatherState } from '../core/types';
import { duskAtmosphere } from '../render/atmosphere';
import { SUN } from '../world/ridge/ridgePlan';
import type { Climate } from './Climate';

const HAZE = 0.000098;
const EXPOSED = 150;

export class DuskWeather implements Climate {
  readonly state: WeatherState = {
    time: 0,
    storm: 0,
    rain: 0,
    film: 0,
    wind: new Vector3(),
    gust: 0,
    gustLead: 0,
    fogDensity: HAZE,
    canopy: 0,
    shelter: 0,
    clearing: 1,
    dusk: 1,
    gloom: 0,
    flash: 0,
  };

  readonly visualWind = new Vector3();
  readonly drift = new Vector3();
  readonly sun = new Vector3(Math.sin(SUN.bearing) * Math.cos(SUN.height), Math.sin(SUN.height), -Math.cos(SUN.bearing) * Math.cos(SUN.height));

  private readonly along = new Vector3(Math.sin(0.92), 0, Math.cos(0.92)).normalize();
  private readonly across = new Vector3(this.along.z, 0, -this.along.x);
  private exposure = 0.7;

  constructor(private readonly heightAt: (s: number, d: number) => number) {}

  reset(s: number, d: number): void {
    this.state.time = 0;
    this.exposure = this.exposed(s, d);
    this.update(0, s, d);
  }

  private exposed(s: number, d: number): number {
    return lerp(0.55, 1, saturate(this.heightAt(s, d) / EXPOSED));
  }

  private gustAt(time: number): number {
    const slow = noise2(time * 0.13, 4.2, 811);
    const fast = noise2(time * 0.61, 9.1, 812);

    return saturate((slow - 0.46) * 2.5 + (fast - 0.5) * 0.4);
  }

  update(dt: number, s: number, d: number): void {
    const { state } = this;
    state.time += dt;
    this.exposure = damp(this.exposure, this.exposed(s, d), 0.6, dt);
    state.gust = this.gustAt(state.time) * this.exposure;
    state.gustLead = this.gustAt(state.time + 0.8) * this.exposure;
    const base = 2.6 * this.exposure;
    const veer = (noise2(state.time * 0.07, 1.3, 813) - 0.5) * 0.9;
    this.compose(state.wind, base, state.gust, veer);
    this.compose(this.visualWind, base, state.gustLead, veer);
    this.drift.addScaledVector(this.visualWind, dt);
  }

  private compose(out: Vector3, base: number, gust: number, veer: number): void {
    const strength = base + gust * 4.6;
    out.copy(this.along).multiplyScalar(strength * Math.cos(veer));
    out.addScaledVector(this.across, strength * Math.sin(veer));
  }

  paint(): void {
    duskAtmosphere(this.state, this.visualWind, this.drift, this.sun);
  }
}
