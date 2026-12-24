import { Vector3 } from 'three';
import { BIKE } from '../bike/dimensions';
import { Random, saturate } from '../core/math';
import { RAGDOLL_JOINTS, RagdollJoint, type RideState, RideMode, SurfaceKind, type SurfaceSample, type WeatherState, type WheelContact } from '../core/types';
import { createSurface } from '../physics/rideState';
import type { CoursePoint } from '../road/course';
import type { Route, SurfaceMap } from '../road/route';
import { type BallisticPool, ParticleKind } from './BallisticPool';
import { type DebrisField, ShardKind } from './DebrisField';
import type { ScrapeGlow } from './ScrapeGlow';
import { MarkKind, MarkTrack, type SkidMarks } from './SkidMarks';

const TOUCH_POINTS = [
  [-0.44, 1.08, -0.27],
  [0.44, 1.08, -0.27],
  [-0.36, 0.36, 0.14],
  [0.36, 0.36, 0.14],
  [-0.26, 0.42, -0.04],
  [0.26, 0.42, -0.04],
  [0.29, 0.52, 0.6],
  [0, 0.86, 0.72],
  [0, 0.95, -0.7],
  [-0.17, 0.95, -0.1],
  [0.17, 0.95, -0.1],
] as const;

const STEAM_TIME = 48;
const HALF_BASE = BIKE.wheelbase / 2;

export class ImpactEffects {
  share = 1;
  soil = 0;

  private readonly random = new Random(5077);
  private readonly touch = new Vector3();
  private readonly second = new Vector3();
  private readonly probe = new Vector3();
  private readonly point: CoursePoint = { s: 0, d: 0 };
  private readonly surface: SurfaceSample = createSurface();
  private readonly debts = new Float32Array(8);
  private lastImpulse = 0;
  private lastImpact = 0;
  private lastTouch = 0;
  private wrecked = false;
  private heat = 0;
  private floor = 0;

  constructor(
    private readonly course: Route,
    private readonly roadMap: SurfaceMap,
    private readonly pool: BallisticPool,
    private readonly debris: DebrisField,
    private readonly marks: SkidMarks,
    private readonly glow: ScrapeGlow,
  ) {}

  update(state: RideState, weather: WeatherState, dt: number): void {
    this.soil = 0;

    if (dt <= 0) return;

    if (state.mode === RideMode.Riding) {
      this.wrecked = false;
      this.tyreMark(state, MarkTrack.FrontTyre, state.front, -HALF_BASE, 0.075);
      this.tyreMark(state, MarkTrack.RearTyre, state.rear, HALF_BASE, 0.105);
      this.scrape(state, weather, dt);
      this.idleSteam(state, weather, dt);
      this.lastImpact = 0;

      return;
    }

    this.crash(state, weather, dt);
  }

  private due(index: number, rate: number, dt: number): number {
    this.debts[index] = Math.min(this.debts[index] + rate * this.share * dt, 60);
    const count = Math.floor(this.debts[index]);
    this.debts[index] -= count;

    return count;
  }

  private ground(x: number, z: number, hint: number, film: number): void {
    this.course.project(x, z, hint, this.point);
    this.roadMap.sample(this.point.s, this.point.d, film, this.surface);
    this.floor = this.course.groundHeight(x, z, hint);
  }

  private tyreMark(state: RideState, track: MarkTrack, contact: WheelContact, ahead: number, width: number): void {
    const slip = saturate((Math.abs(contact.slip) - 0.07) * 5);
    const loose = contact.surface.kind !== SurfaceKind.Asphalt;

    if (this.course.open || state.speed <= 1 || (slip <= 0.02 && !(loose && state.speed > 2))) {
      this.marks.release(track);

      return;
    }

    const strength = loose ? 0.4 + 0.4 * slip : slip * 0.75;
    const x = state.position.x + Math.sin(state.yaw) * ahead;
    const z = state.position.z + Math.cos(state.yaw) * ahead;
    this.marks.mark(track, loose ? MarkKind.Mud : MarkKind.Rubber, x, z, state.s, width * (1 + slip * 0.35), strength);
  }

  private scrape(state: RideState, weather: WeatherState, dt: number): void {
    const { scrape } = state;
    const fresh = scrape.impulse > this.lastImpulse + 0.04 ? scrape.impulse - this.lastImpulse : 0;
    this.lastImpulse = scrape.impulse > this.lastImpulse ? scrape.impulse : Math.max(scrape.impulse, this.lastImpulse - dt * 3);

    if (scrape.intensity < 0.02 && fresh === 0) return;

    const { point, normal, velocity, hardness } = scrape;
    const pace = saturate(velocity.length() / 16);
    this.ground(point.x, point.z, state.s, weather.film);

    if (hardness > 0.5) {
      const sparks = this.due(0, scrape.intensity * (120 + 420 * pace) * (1 - weather.film * 0.35), dt) + Math.round(fresh * 70 * this.share);
      this.sparks(point, velocity, normal, sparks, 0.5 + pace);
      this.glow.ignite(0, point.x, point.y, point.z, saturate(scrape.intensity * (0.5 + pace)));
      this.shards(ShardKind.Plastic, point, velocity, normal, this.due(1, scrape.intensity * pace * 7, dt) + Math.round(fresh * 7), 0.012);
      this.shards(ShardKind.Metal, point, velocity, normal, this.due(2, scrape.intensity * pace * 2.4, dt) + Math.round(fresh * 2), 0.01);
    } else if (hardness > 0.28) {
      this.shards(ShardKind.Wood, point, velocity, normal, this.due(1, scrape.intensity * pace * 16, dt) + Math.round(fresh * 10), 0.026);
    } else {
      this.earth(point, velocity, normal, this.due(1, scrape.intensity * pace * 60, dt) + Math.round(fresh * 26), 0.4 + pace);
    }

    this.wash(point, velocity, normal, this.due(3, scrape.intensity * weather.film * 120, dt) + Math.round(fresh * 40 * weather.film), 0.5 + pace * 0.6);
  }

  private crash(state: RideState, weather: WeatherState, dt: number): void {
    const { crash } = state;

    if (!this.wrecked) {
      this.wrecked = true;
      this.heat = 1;
      this.soil = 0.35 + crash.severity * 0.65;
      this.lastTouch = -1;
      this.marks.release(MarkTrack.FrontTyre);
      this.marks.release(MarkTrack.RearTyre);
    }

    this.findTouch(state);
    this.ground(this.touch.x, this.touch.z, state.s, weather.film);
    const paved = this.surface.kind === SurfaceKind.Asphalt;
    const low = this.touch.y < this.floor + 0.16;
    const pace = saturate(crash.bikeVelocity.length() / 15);
    const jolt = crash.impact > this.lastImpact + 0.1 ? crash.impact - this.lastImpact : 0;
    this.lastImpact = crash.impact > this.lastImpact ? crash.impact : Math.max(crash.impact, this.lastImpact - dt * 4);

    if (jolt > 0 && crash.time - this.lastTouch > 0.08) {
      this.lastTouch = crash.time;
      this.smash(crash.bikeVelocity, weather, saturate(jolt), paved);
    }

    if (low && crash.bikeScrape > 0.02) this.slide(state, weather, dt, pace, paved);
    else this.marks.release(MarkTrack.Bike);

    this.riderSlide(state, weather, dt);
    this.wreckSteam(state, weather, dt);
  }

  private findTouch(state: RideState): void {
    const { position, quaternion } = state.crash.bike;
    let lowest = Infinity;
    let next = Infinity;

    for (const entry of TOUCH_POINTS) {
      this.probe.set(entry[0], entry[1], entry[2]).applyQuaternion(quaternion).add(position);

      if (this.probe.y < lowest) {
        next = lowest;
        lowest = this.probe.y;
        this.second.copy(this.touch);
        this.touch.copy(this.probe);
      } else if (this.probe.y < next) {
        next = this.probe.y;
        this.second.copy(this.probe);
      }
    }
  }

  private smash(velocity: Vector3, weather: WeatherState, force: number, paved: boolean): void {
    const up = this.probe.set(0, 1, 0);
    const count = (amount: number): number => Math.round(amount * force * this.share);

    if (paved) {
      this.sparks(this.touch, velocity, up, count(130), 0.8 + force);
      this.glow.ignite(1, this.touch.x, this.touch.y, this.touch.z, 0.5 + force);
    } else {
      this.earth(this.touch, velocity, up, count(90), 0.7 + force);
    }

    this.shards(ShardKind.Plastic, this.touch, velocity, up, count(14), 0.026);
    this.shards(ShardKind.Metal, this.touch, velocity, up, count(6), 0.016);
    this.shards(ShardKind.Glass, this.touch, velocity, up, count(16), 0.009);
    this.wash(this.touch, velocity, up, count(150) * (paved ? weather.film : weather.film * 0.5), 0.6 + force);
  }

  private slide(state: RideState, weather: WeatherState, dt: number, pace: number, paved: boolean): void {
    const { crash } = state;
    const up = this.probe.set(0, 1, 0);
    const scrape = saturate(crash.bikeScrape);

    if (paved) {
      this.sparks(this.touch, crash.bikeVelocity, up, this.due(0, scrape * pace * 520 * (1 - weather.film * 0.3), dt), 0.45 + pace);
      this.glow.ignite(1, this.touch.x, this.touch.y, this.touch.z, scrape * pace * 0.9);
      this.shards(ShardKind.Plastic, this.touch, crash.bikeVelocity, up, this.due(1, scrape * pace * 6, dt), 0.013);
      this.marks.mark(MarkTrack.Bike, MarkKind.Gouge, this.touch.x, this.touch.z, state.s, 0.16, saturate(scrape * 1.4) * 0.9);
      this.marks.mark(MarkTrack.BikeSecond, MarkKind.Gouge, this.second.x, this.second.z, state.s, 0.09, saturate(scrape * 1.2) * 0.7);
      this.wash(this.touch, crash.bikeVelocity, up, this.due(3, scrape * pace * (220 * weather.film + 260 * this.surface.water), dt), 0.5 + pace);
    } else {
      this.earth(this.touch, crash.bikeVelocity, up, this.due(4, scrape * pace * 150, dt), 0.5 + pace);
      this.shards(ShardKind.Clod, this.touch, crash.bikeVelocity, up, this.due(5, scrape * pace * 14, dt), 0.026);
      this.marks.mark(MarkTrack.Bike, MarkKind.Mud, this.touch.x, this.touch.z, state.s, 0.5, 0.85 * scrape);
      this.wash(this.touch, crash.bikeVelocity, up, this.due(3, scrape * pace * 60 * weather.film, dt), 0.4 + pace * 0.6);
    }
  }

  private riderSlide(state: RideState, weather: WeatherState, dt: number): void {
    const { crash } = state;
    const scrape = saturate(crash.riderScrape);

    if (scrape < 0.03 || crash.joints.length < RAGDOLL_JOINTS) {
      this.marks.release(MarkTrack.Rider);

      return;
    }

    const body = crash.joints[RagdollJoint.Pelvis].y < crash.joints[RagdollJoint.Chest].y ? crash.joints[RagdollJoint.Pelvis] : crash.joints[RagdollJoint.Chest];
    this.ground(body.x, body.z, state.s, weather.film);
    const paved = this.surface.kind === SurfaceKind.Asphalt;
    this.second.set(body.x, this.floor + 0.04, body.z);
    const up = this.probe.set(0, 1, 0);
    const wet = paved ? 170 * weather.film + 200 * this.surface.water : 40 * weather.film;
    this.wash(this.second, crash.bikeVelocity, up, this.due(6, scrape * wet, dt), 0.45);

    if (!paved) this.earth(this.second, crash.bikeVelocity, up, this.due(7, scrape * 60, dt), 0.4);

    this.marks.mark(MarkTrack.Rider, paved ? MarkKind.Smear : MarkKind.Mud, body.x, body.z, state.s, 0.42, scrape * 0.7);
    if (crash.head.position.y < this.floor + 0.32) this.soil = Math.max(this.soil, scrape * dt * (paved ? 0.5 : 2.2));
  }

  private wreckSteam(state: RideState, weather: WeatherState, dt: number): void {
    const { crash } = state;
    this.heat = Math.max(0, this.heat - dt / STEAM_TIME);
    const rate = this.heat * saturate(crash.time * 1.4 - 0.5) * (12 + 20 * weather.rain);
    const puffs = this.due(2, rate, dt);

    for (let i = 0; i < puffs; i++) {
      const { random } = this;
      this.probe.set(random.range(-0.2, 0.2), random.range(0.35, 0.62), random.range(-0.3, 0.12)).applyQuaternion(crash.bike.quaternion).add(crash.bike.position);
      this.pool.spawn(ParticleKind.Smoke, this.probe.x, this.probe.y, this.probe.z, random.range(-0.12, 0.12), random.range(0.45, 1.25), random.range(-0.12, 0.12), this.probe.y - 0.6, random.range(0.03, 0.075), random.range(0.07, 0.17) * (0.3 + 0.7 * this.heat), random.range(1.1, 2.7), random.range(0.22, 0.62), 0);
    }
  }

  private idleSteam(state: RideState, weather: WeatherState, dt: number): void {
    const calm = saturate(1 - state.speed / 1.6) * weather.rain * (1 - weather.shelter * 0.5);

    if (calm < 0.05) return;

    const sin = Math.sin(state.yaw);
    const cos = Math.cos(state.yaw);

    for (let i = this.due(2, calm * 5, dt); i > 0; i--) {
      const { random } = this;
      const side = random.next() < 0.5 ? -1 : 1;
      const across = side * random.range(0.17, 0.27);
      const ahead = random.range(-0.42, 0.05);
      this.pool.spawn(ParticleKind.Smoke, state.position.x + sin * ahead + cos * across, state.position.y + random.range(0.42, 0.66), state.position.z + cos * ahead - sin * across, random.range(-0.06, 0.06), random.range(0.2, 0.5), random.range(-0.06, 0.06), state.position.y, random.range(0.03, 0.06), random.range(0.035, 0.08), random.range(1, 2), random.range(0.2, 0.42), 0.05);
    }
  }

  private sparks(at: Vector3, velocity: Vector3, normal: Vector3, count: number, vigor: number): void {
    const { random } = this;

    for (let i = 0; i < count; i++) {
      const carry = random.range(0.25, 0.95);
      const kick = random.range(0.4, 3.4) * vigor;
      const spread = 1.1 + vigor;
      const vx = velocity.x * carry + normal.x * kick + random.range(-spread, spread);
      const vy = velocity.y * carry + normal.y * kick * 0.8 + random.range(0.1, 2.3) * vigor;
      const vz = velocity.z * carry + normal.z * kick + random.range(-spread, spread);
      const size = 0.0011 + 0.0016 * random.next() ** 3;
      this.pool.spawn(ParticleKind.Spark, at.x + random.range(-0.03, 0.03), at.y + random.range(0, 0.03), at.z + random.range(-0.03, 0.03), vx, vy, vz, this.floor + 0.006, size, random.range(0.6, 1), 0.12 + 0.6 * random.next() ** 2, 0, 0, random.next() * 0.012);
    }
  }

  private shards(kind: ShardKind, at: Vector3, velocity: Vector3, normal: Vector3, count: number, size: number): void {
    const { random } = this;

    for (let i = 0; i < count; i++) {
      const carry = random.range(0.3, 0.9);
      const kick = random.range(0.4, 2.6);
      this.debris.shard(
        kind,
        at.x + random.range(-0.06, 0.06),
        Math.max(at.y, this.floor + 0.03) + random.range(0, 0.06),
        at.z + random.range(-0.06, 0.06),
        velocity.x * carry + normal.x * kick + random.range(-1.4, 1.4),
        velocity.y * 0.3 + random.range(0.6, 3.2),
        velocity.z * carry + normal.z * kick + random.range(-1.4, 1.4),
        size * random.range(0.5, 1.5),
      );
    }
  }

  private earth(at: Vector3, velocity: Vector3, normal: Vector3, count: number, vigor: number): void {
    const { random } = this;

    for (let i = 0; i < count; i++) {
      const carry = random.range(0.2, 0.85);
      const kick = random.range(0.2, 1.8);
      const stone = random.next() < 0.25;
      this.pool.spawn(
        stone ? ParticleKind.Grit : ParticleKind.Clod,
        at.x + random.range(-0.18, 0.18),
        Math.max(at.y, this.floor) + random.range(0, 0.08),
        at.z + random.range(-0.18, 0.18),
        velocity.x * carry + normal.x * kick + random.range(-1.6, 1.6),
        random.range(0.5, 3.6) * vigor,
        velocity.z * carry + normal.z * kick + random.range(-1.6, 1.6),
        this.floor,
        stone ? random.range(0.003, 0.008) : 0.005 + 0.021 * random.next() ** 2,
        1,
        random.range(0.5, 1.3),
        0,
        stone ? 0.8 : 0,
      );
    }
  }

  private wash(at: Vector3, velocity: Vector3, normal: Vector3, count: number, vigor: number): void {
    const { random } = this;
    const y = Math.max(at.y, this.floor + 0.02);

    for (let i = 0; i < count; i++) {
      const carry = random.range(0.35, 1);
      const spread = 2.2 * vigor;
      const vx = velocity.x * carry + normal.x * random.range(0, 1.4) + random.range(-spread, spread);
      const vz = velocity.z * carry + normal.z * random.range(0, 1.4) + random.range(-spread, spread);
      const rise = random.range(0.5, 3) * vigor;
      const pick = i % 9;
      const x = at.x + random.range(-0.16, 0.16);
      const z = at.z + random.range(-0.16, 0.16);

      if (pick === 0) {
        this.pool.spawn(ParticleKind.Mist, x, y + 0.08, z, vx * 0.75, rise * 0.6, vz * 0.75, this.floor, random.range(0.05, 0.12), random.range(0.05, 0.14), random.range(0.4, 1), random.range(0.4, 0.95));
      } else if (pick === 1) {
        this.pool.spawn(ParticleKind.Sheet, x, y, z, vx, rise, vz, this.floor, random.range(0.05, 0.11) * (0.6 + vigor * 0.6), random.range(0.3, 0.6), random.range(0.14, 0.32), random.range(0.4, 1));
      } else {
        this.pool.spawn(ParticleKind.Droplet, x, y, z, vx, rise * 1.15, vz, this.floor, 0.0014 + 0.0045 * random.next() ** 2, random.range(0.45, 0.9), random.range(0.3, 0.9));
      }
    }
  }

  shatter(kind: ShardKind, position: Vector3, velocity: Vector3, hint: number, amount = 1): void {
    const up = this.probe.set(0, 0.6, 0);
    this.floor = this.course.groundHeight(position.x, position.z, hint);
    const size = kind === ShardKind.Wood ? 0.05 : 0.026;
    this.shards(kind, position, velocity, up, Math.round(14 * amount * this.share), size);

    if (kind === ShardKind.Metal) this.sparks(position, velocity, up, Math.round(36 * amount * this.share), 1);

    this.wash(position, velocity, up, Math.round(30 * amount * this.share), 0.6);
  }

  clear(): void {
    this.debts.fill(0);
    this.lastImpulse = 0;
    this.lastImpact = 0;
    this.wrecked = false;
    this.heat = 0;
    this.soil = 0;
  }
}
