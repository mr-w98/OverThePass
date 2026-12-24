import { Quaternion, Vector3 } from 'three';
import { RideMode, type RideState, SurfaceKind, type SurfaceSample, type WeatherState } from '../core/types';
import { clamp, saturate, smoothstep } from '../core/math';
import type { Surroundings } from './Surroundings';
import { Control } from './worklet/controls';

export interface Volumes {
  master: number;
  engine: number;
  weather: number;
}

const finite = (value: number | undefined): number => (value !== undefined && Number.isFinite(value) ? value : 0);

const STEEP = 0.24;

const looseness = ({ kind, gravel }: SurfaceSample): number => {
  if (kind === SurfaceKind.Grass) return Math.max(0, finite(gravel) - 0.03);

  return kind === SurfaceKind.Stone ? Math.max(0.35, finite(gravel)) : finite(gravel);
};

const standing = ({ kind, water }: SurfaceSample): number => finite(water) * (kind === SurfaceKind.Asphalt ? 1 : 0.05);

const share = (front: SurfaceSample, rear: SurfaceSample, measure: (surface: SurfaceSample) => number): number => (measure(front) + measure(rear)) / 2;

export class SoundControls {
  readonly values = new Float32Array(Control.Count);
  private previousRpm = 0;
  private readonly toBike = new Vector3();
  private readonly facing = new Quaternion();

  constructor() {
    this.setVolumes(1, 1);
  }

  setVolumes(engine: number, weather: number): void {
    this.values[Control.VolumeEngine] = engine;
    this.values[Control.VolumeWeather] = weather;
  }

  clear(): void {
    const engine = this.values[Control.VolumeEngine];
    const weather = this.values[Control.VolumeWeather];
    this.values.fill(0);
    this.setVolumes(engine, weather);
    this.previousRpm = 0;
  }

  private set(control: Control, value: number | undefined, low = 0, high = 1): void {
    this.values[control] = clamp(finite(value), low, high);
  }

  read(state: RideState, weather: WeatherState, surroundings: Surroundings | null): Float32Array {
    this.readEngine(state);
    this.readAir(state, weather);
    this.readRoad(state);
    this.readCrash(state);
    this.set(Control.EchoLeft, surroundings?.echoLeft);
    this.set(Control.EchoRight, surroundings?.echoRight);
    this.set(Control.Stream, surroundings?.stream);
    this.set(Control.StreamPan, surroundings?.streamPan, -1, 1);
    this.set(Control.Dusk, weather.dusk);

    return this.values;
  }

  private readEngine(state: RideState): void {
    const speed = Math.abs(finite(state.speed));
    const phase = 1 - saturate(finite(state.shifting));
    const shifting = state.shifting > 0;
    const blipping = shifting && state.throttle < 0.12 && state.rpm > this.previousRpm + 4;
    const driven = smoothstep(1, 3, speed) * smoothstep(0.05, 0.22, finite(state.throttle));
    this.previousRpm = finite(state.rpm);

    this.set(Control.Mode, state.mode, 0, 2);
    this.set(Control.Rpm, state.rpm, 0, 14000);
    this.set(Control.Throttle, blipping ? 0.36 : state.throttle);
    this.set(Control.Load, blipping ? 0.26 : state.engineLoad, -1, 1);
    this.set(Control.Cut, shifting && !blipping ? driven * smoothstep(0, 0.1, phase) * (1 - smoothstep(0.5, 0.82, phase)) : 0);
    this.set(Control.Speed, speed, 0, 90);
    this.set(Control.Gear, state.gear, 0, 8);
    this.set(Control.Traction, state.traction);
    this.set(Control.EngineDamage, state.damage?.engine);
    this.set(Control.Damage, state.damage?.total);
    this.set(Control.Climb, finite(state.pitch) / STEEP, -1, 1);
  }

  private readAir(state: RideState, weather: WeatherState): void {
    const speed = state.mode === RideMode.Riding ? Math.abs(finite(state.speed)) : 0;
    const sin = Math.sin(finite(state.yaw));
    const cos = Math.cos(finite(state.yaw));
    const windX = finite(weather.wind.x);
    const windZ = finite(weather.wind.z);

    this.set(Control.Rain, weather.rain);
    this.set(Control.Film, weather.film);
    this.set(Control.Storm, weather.storm);
    this.set(Control.Gust, weather.gust, 0, 1.5);
    this.set(Control.GustLead, weather.gustLead, 0, 1.5);
    this.set(Control.Canopy, weather.canopy);
    this.set(Control.Shelter, weather.shelter);
    this.set(Control.Clearing, weather.clearing);
    this.set(Control.AirForward, speed + windX * sin + windZ * cos, -60, 110);
    this.set(Control.AirLeft, windX * cos - windZ * sin, -60, 60);
    this.set(Control.Tuck, state.tuck);
    this.set(Control.HeadYaw, finite(state.yawRate) * 0.9, -0.6, 0.6);
  }

  private readRoad(state: RideState): void {
    const front = state.front.surface;
    const rear = state.rear.surface;

    this.set(Control.WaterFront, standing(front));
    this.set(Control.WaterRear, standing(rear));
    this.set(Control.GravelFront, looseness(front));
    this.set(Control.GravelRear, looseness(rear));
    this.set(Control.Grass, share(front, rear, ({ grass }) => finite(grass)));
    this.set(Control.Dust, share(front, rear, ({ dust }) => finite(dust)));
    this.set(Control.Tarmac, share(front, rear, ({ kind }) => Number(kind === SurfaceKind.Asphalt)));
    this.set(Control.Soil, share(front, rear, ({ kind }) => Number(kind === SurfaceKind.Grass || kind === SurfaceKind.Dirt) + 0.45 * Number(kind === SurfaceKind.Gravel)));
    this.set(Control.Packed, share(front, rear, ({ kind, packed }) => (kind === SurfaceKind.Dirt ? finite(packed) : 0)));
    this.set(Control.Stone, share(front, rear, ({ kind }) => Number(kind === SurfaceKind.Stone)));
    this.set(Control.GripUse, state.gripUse, 0, 3);
    this.set(Control.SlipFront, Math.abs(finite(state.front.slip)), 0, 3);
    this.set(Control.SlipRear, Math.abs(finite(state.rear.slip)), 0, 3);
    this.set(Control.ImpactFront, state.front.impact, 0, 4);
    this.set(Control.ImpactRear, state.rear.impact, 0, 4);
    this.set(Control.BrakeFront, state.brakeFront ?? state.brake);
    this.set(Control.BrakeRear, state.brakeRear);
    this.set(Control.Abs, state.abs);
    this.set(Control.Wobble, state.wobble);
  }

  private readCrash(state: RideState): void {
    const { scrape, crash, damage } = state;
    const velocity = scrape?.velocity;
    this.set(Control.Scrape, scrape?.intensity, 0, 1.4);
    this.set(Control.ScrapeImpulse, scrape?.impulse, 0, 2);
    this.set(Control.ScrapeHardness, scrape?.hardness);
    this.set(Control.ScrapePan, -finite(scrape?.side) * 0.75, -1, 1);
    this.set(Control.ScrapeSpeed, velocity ? Math.hypot(finite(velocity.x), finite(velocity.y), finite(velocity.z)) : 0, 0, 80);
    this.set(Control.Glass, finite(damage?.gauge) + finite(damage?.headlight), 0, 4);
    this.set(Control.Plastic, finite(damage?.indicatorLeft) + finite(damage?.indicatorRight) + finite(damage?.leverLeft) + finite(damage?.leverRight), 0, 8);

    if (!crash || state.mode === RideMode.Riding) {
      this.set(Control.BikeDistance, 0);
      this.set(Control.BikePan, 0);
      this.set(Control.CrashImpact, 0);
      this.set(Control.BikeScrape, 0);
      this.set(Control.RiderScrape, 0);

      return;
    }

    this.toBike.copy(crash.bike.position).sub(crash.head.position);
    const distance = finite(this.toBike.length());
    this.facing.copy(crash.head.quaternion).invert();
    this.toBike.applyQuaternion(this.facing);
    this.set(Control.CrashSeverity, crash.severity);
    this.set(Control.CrashImpact, crash.impact, 0, 2);
    this.set(Control.BikeScrape, crash.bikeScrape, 0, 1.4);
    this.set(Control.RiderScrape, crash.riderScrape, 0, 1.4);
    this.set(Control.BikeDistance, distance, 0, 80);
    this.set(Control.BikePan, distance > 0.05 ? (this.toBike.x / distance) * smoothstep(0, 2, distance) * 0.85 : 0, -1, 1);
  }
}
