import { Group, type Object3D, type PerspectiveCamera, Vector2, Vector3, type WebGLRenderer } from 'three';
import { type Quality, RideMode, type RideState, type Shiftable, type WeatherState } from '../core/types';
import { atmosphere } from '../render/atmosphere';
import type { Route, SurfaceMap } from '../road/route';
import { BallisticPool } from './BallisticPool';
import { BikeSplash } from './BikeSplash';
import { DebrisField, type LoosePart, type ShardKind } from './DebrisField';
import { type EffectsView, byQuality, createFxUniforms, loadSprite } from './fxShared';
import { GroundMist } from './GroundMist';
import { ImpactEffects } from './ImpactEffects';
import { LeafDrift } from './LeafDrift';
import { LensRain } from './LensRain';
import { CANOPY_DRIPS, COCKPIT_RAIN, FAR_RAIN, MIDDLE_RAIN, NEAR_RAIN, RainShellMesh } from './RainField';
import { RainVeil } from './RainVeil';
import { ScrapeGlow } from './ScrapeGlow';
import { ShelterRoof } from './shelterRoof';
import { SkidMarks } from './SkidMarks';
import { SplashField } from './SplashField';
import { WheelSpray } from './WheelSpray';

const FALL_SPEED = 7.8;
const CLOCK_WRAP = 1024;
const PARTICLES = 2600;
const COCKPIT_REACH = 2.3;

export class WeatherEffects implements Shiftable {
  readonly effectsGroup = new Group();
  readonly worldGroup = new Group();
  readonly cockpitGroup = new Group();
  readonly lens: LensRain;
  readonly spray: WheelSpray;
  readonly debris: DebrisField;

  private readonly shared = createFxUniforms();
  private readonly cockpitShared;
  private readonly roof: ShelterRoof;
  private readonly pool: BallisticPool;
  private readonly nearRain: RainShellMesh;
  private readonly middleRain: RainShellMesh;
  private readonly drips: RainShellMesh;
  private readonly visorRain: RainShellMesh;
  private readonly farRain: RainShellMesh;
  private readonly veil: RainVeil;
  private readonly splashes: SplashField;
  private readonly mist: GroundMist;
  private readonly leaves: LeafDrift;
  private readonly marks: SkidMarks;
  private readonly glow: ScrapeGlow;
  private readonly impacts: ImpactEffects;
  private readonly tank: BikeSplash;
  private readonly gauge: BikeSplash;
  private debrisSource: (() => LoosePart[]) | null = null;

  private readonly fall = new Vector3();
  private readonly carry = new Vector3();
  private readonly still = new Vector3();
  private readonly velocity = new Vector3();
  private readonly lastEye = new Vector3();
  private readonly headPosition = new Vector3();
  private readonly headDirection = new Vector3();
  private headPower = 1;
  private headBound = false;
  private hasEye = false;

  constructor(course: Route, roadMap: SurfaceMap, quality: Quality, private readonly view: EffectsView) {
    const { shared } = this;
    const puffs = loadSprite('puffs');
    const sheets = loadSprite('sheets');
    this.cockpitShared = { ...shared, uViewport: { value: new Vector2(1920, 1080) } };

    this.roof = new ShelterRoof(course);
    this.pool = new BallisticPool(PARTICLES, shared, this.cockpitShared, puffs, sheets);
    this.nearRain = new RainShellMesh(NEAR_RAIN, 901, this.roof, shared, 41);
    this.middleRain = new RainShellMesh(MIDDLE_RAIN, 932, this.roof, shared, 40);
    this.drips = new RainShellMesh(CANOPY_DRIPS, 963, this.roof, shared, 39);
    this.visorRain = new RainShellMesh(COCKPIT_RAIN, 877, this.roof, this.cockpitShared, 64);
    this.farRain = new RainShellMesh(FAR_RAIN, 818, this.roof, shared, 38);
    this.veil = new RainVeil(shared);
    this.splashes = new SplashField(course, roadMap, this.roof, shared);
    this.mist = new GroundMist(course, shared, puffs);
    this.leaves = new LeafDrift(course, shared);
    this.marks = new SkidMarks(course, shared);
    this.glow = new ScrapeGlow(shared);
    this.debris = new DebrisField(course);
    this.spray = new WheelSpray(this.pool);
    this.impacts = new ImpactEffects(course, roadMap, this.pool, this.debris, this.marks, this.glow);
    this.lens = new LensRain(quality);
    this.tank = new BikeSplash(30);
    this.gauge = new BikeSplash(9);

    this.effectsGroup.add(this.veil.mesh, this.farRain.mesh, this.mist.mesh, this.leaves.flying, this.splashes.mesh, this.glow.mesh, this.pool.far, this.drips.mesh, this.middleRain.mesh, this.nearRain.mesh);
    this.worldGroup.add(this.marks.mesh, this.leaves.resting, this.debris.group);
    this.cockpitGroup.add(this.pool.near, this.visorRain.mesh);
    this.setQuality(quality);
  }

  setQuality(quality: Quality): void {
    const share = byQuality(quality, 0.26, 0.55, 0.82, 1);
    this.nearRain.setShare(share);
    this.middleRain.setShare(byQuality(quality, 0.2, 0.48, 0.78, 1));
    this.drips.setShare(byQuality(quality, 0.35, 0.65, 1, 1));
    this.visorRain.setShare(byQuality(quality, 0.4, 0.7, 1, 1));
    this.farRain.setShare(byQuality(quality, 0.2, 0.5, 0.8, 1));
    this.splashes.setShare(byQuality(quality, 0.2, 0.45, 0.76, 1));
    this.leaves.setShare(byQuality(quality, 0.3, 0.6, 0.9, 1));
    this.pool.setLimit(PARTICLES * byQuality(quality, 0.22, 0.45, 0.75, 1));
    this.spray.share = byQuality(quality, 0.4, 0.65, 1, 1.3);
    this.impacts.share = byQuality(quality, 0.45, 0.7, 1, 1.3);
    this.lens.setQuality(quality);
  }

  setMist(quality: Quality): void {
    this.mist.setShare(byQuality(quality, 0, 0.45, 0.75, 1));
  }

  setDebrisSource(source: () => LoosePart[]): void {
    this.debrisSource = source;
  }

  setHeadlight(position: Vector3, direction: Vector3, power: number): void {
    this.headBound = true;
    this.headPosition.copy(position);
    this.headDirection.copy(direction).normalize();
    this.headPower = power;
  }

  shatter(kind: ShardKind, position: Vector3, velocity: Vector3, hint: number, amount = 1): void {
    this.impacts.shatter(kind, position, velocity, hint, amount);
  }

  bindBike(renderer: WebGLRenderer, chassis: Object3D, steering: Object3D): void {
    const wasVisible = steering.visible;
    steering.traverse((node) => {
      node.userData.fxVisible = node.visible;
      node.visible = false;
    });
    this.tank.bind(renderer, chassis, chassis, { minX: -0.24, maxX: 0.24, minY: 0.72, maxY: 1.06, minZ: -0.36, maxZ: 0.2 });
    steering.traverse((node) => {
      node.visible = node.userData.fxVisible as boolean;
      delete node.userData.fxVisible;
    });
    steering.visible = wasVisible;

    this.gauge.bind(renderer, steering, chassis, { minX: -0.16, maxX: 0.16, minY: 0.98, maxY: 1.24, minZ: -0.62, maxZ: -0.34 });
    chassis.add(this.tank.group);
    steering.add(this.gauge.group);
  }

  update(renderer: WebGLRenderer, camera: PerspectiveCamera, state: RideState, weather: WeatherState, dt: number): void {
    const { shared, view, fall } = this;
    const riding = state.mode === RideMode.Riding;
    const wind = atmosphere.uWind.value;
    const eye = camera.position;
    this.advance(dt);

    shared.uViewport.value.copy(view.renderSize);
    this.cockpitShared.uViewport.value.copy(view.outputSize);
    shared.uSoft.value = view.soft.value;
    this.carry.copy(wind).multiplyScalar(0.72);
    fall.set(this.carry.x, -FALL_SPEED, this.carry.z);
    shared.uFall.value.copy(fall);
    this.trackEye(eye, state, dt);
    this.aimHeadlight(state);
    this.roof.follow(state.s);

    const open = weather.rain * (1 - 0.5 * weather.canopy);
    this.nearRain.update(camera, this.carry, open, dt);
    this.middleRain.update(camera, this.carry, open, dt);
    this.farRain.update(camera, this.carry, open, dt);
    this.visorRain.update(camera, this.carry, riding ? open : open * 0.6, dt);
    this.drips.update(camera, this.still, weather.canopy * (0.25 + 0.75 * weather.film) * 0.9, dt);
    this.veil.update(weather.rain * (1 - 0.6 * weather.canopy) * (1 - 0.7 * weather.shelter));
    this.splashes.update(eye, state, weather, fall);
    this.mist.update(state, weather, wind, dt);
    this.leaves.update(eye, state, weather, wind, dt);

    if (this.debrisSource && dt > 0) this.debris.add(this.debrisSource());

    this.pool.breeze(wind.x, wind.z);
    this.pool.setSplit(riding ? COCKPIT_REACH : 0);

    if (riding) {
      this.spray.update(state, weather, dt);
    } else {
      this.spray.clear();
    }

    this.impacts.update(state, weather, dt);
    this.debris.update(eye, state.s, dt);
    this.glow.update(dt);
    this.pool.flush();

    if (this.impacts.soil > 0.02) this.lens.soil(this.impacts.soil);

    if (view.settings.lensDrops > 0) this.lens.update(renderer, state, weather, view.outputSize, dt, this.spray.splash);

    if (!riding) return;

    this.tank.update(weather, view.outputSize, dt);
    this.gauge.update(weather, view.outputSize, dt);
  }

  private advance(dt: number): void {
    const clock = this.shared.uClock;
    clock.value += dt;

    if (clock.value < CLOCK_WRAP * 2) return;

    clock.value -= CLOCK_WRAP;
    this.pool.rebase(CLOCK_WRAP);
    this.marks.rebase(CLOCK_WRAP);
  }

  private trackEye(eye: Vector3, state: RideState, dt: number): void {
    const { velocity, lastEye } = this;

    if (dt > 0) {
      const flat = Math.cos(state.pitch);
      const sin = Math.sin(state.yaw);
      const cos = Math.cos(state.yaw);
      const moved = this.hasEye ? eye.distanceTo(lastEye) / dt : Infinity;

      if (moved < 90) {
        const ease = 1 - Math.exp(-dt * 30);
        velocity.x += ((eye.x - lastEye.x) / dt - velocity.x) * ease;
        velocity.y += ((eye.y - lastEye.y) / dt - velocity.y) * ease;
        velocity.z += ((eye.z - lastEye.z) / dt - velocity.z) * ease;
      } else {
        velocity.set(-sin * flat * state.speed - cos * state.slide, Math.sin(state.pitch) * state.speed, -cos * flat * state.speed + sin * state.slide);
      }

      lastEye.copy(eye);
      this.hasEye = true;
    }

    this.shared.uEyeVelocity.value.copy(velocity);
  }

  private aimHeadlight(state: RideState): void {
    const { headPosition, headDirection } = this;

    if (!this.headBound) {
      const sin = Math.sin(state.yaw);
      const cos = Math.cos(state.yaw);
      const tilt = Math.sin(state.pitch - 0.045);
      headPosition.set(state.position.x - sin * 0.74, state.position.y + 0.94, state.position.z - cos * 0.74);
      headDirection.set(-sin, tilt, -cos).normalize();
      this.headPower = state.mode === RideMode.Riding ? 1 - state.damage.headlight : 0;
    }

    this.shared.uHeadPosition.value.copy(headPosition);
    this.shared.uHeadDirection.value.set(headDirection.x, headDirection.y, headDirection.z, this.headPower);
  }

  shift(dx: number, dy: number, dz: number): void {
    this.pool.shift(dx, dy, dz);
    this.splashes.shift(dx, dy, dz);
    this.mist.shift(dx, dy, dz);
    this.leaves.shift(dx, dy, dz);
    this.marks.shift(dx, dy, dz);
    this.debris.shift(dx, dy, dz);
    this.glow.shift(dx, dy, dz);
    this.roof.shift(dx, dy, dz);
    this.lastEye.x += dx;
    this.lastEye.y += dy;
    this.lastEye.z += dz;
    this.headPosition.x += dx;
    this.headPosition.y += dy;
    this.headPosition.z += dz;
  }

  clear(): void {
    this.pool.clear();
    this.splashes.clear();
    this.mist.clear();
    this.leaves.clear();
    this.marks.clear();
    this.debris.clear();
    this.glow.clear();
    this.impacts.clear();
    this.spray.clear();
    this.roof.forget();
    this.lens.clear();
    this.tank.clear();
    this.gauge.clear();
    this.hasEye = false;
  }

  get activity(): { particles: number; debris: number; drops: number } {
    return { particles: this.pool.alive, debris: this.debris.count, drops: this.lens.count };
  }

  dispose(): void {
    for (const part of [this.pool, this.nearRain, this.middleRain, this.drips, this.visorRain, this.farRain, this.veil, this.splashes, this.mist, this.leaves, this.marks, this.debris, this.glow, this.lens, this.tank, this.gauge]) {
      part.dispose();
    }
  }
}
