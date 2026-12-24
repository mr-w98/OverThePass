import type { Mesh, Object3D, PerspectiveCamera, Texture, Vector3 } from 'three';
import type { GraphicsSettings } from '../../core/settings';
import { damp, smoothstep } from '../../core/math';
import { MapId, Quality, RideMode, type RideState } from '../../core/types';
import type { MirrorStage, Pipeline } from '../../render/Pipeline';
import { atmosphere } from '../../render/atmosphere';
import { DUSK_LOOK } from '../../render/look';
import type { WorldStream } from '../../stream/WorldStream';
import { DuskWeather } from '../../weather/DuskWeather';
import { PropChunks } from '../../world/props';
import type { PropChunkData } from '../../world/props/propJobs';
import { RidgeCourse, RidgeRules } from '../../world/ridge/RidgeCourse';
import { RidgeCover } from '../../world/ridge/RidgeCover';
import { RidgeField } from '../../world/ridge/RidgeField';
import { RidgeTerrain } from '../../world/ridge/RidgeTerrain';
import { SunShadow } from '../../world/ridge/SunShadow';
import { GATE, OUTLOOK, RIDGE_SEED, START, YARD } from '../../world/ridge/ridgePlan';
import { ceilingAt, insideNear } from '../../world/ridge/ridgeSample';
import { PROP_BAND, PROP_BANDS, type RidgePropParams } from '../../world/ridge/ridgeVillage';
import type { Vehicle } from '../Vehicle';
import type { WorldKit } from '../WorldKit';
import type { ObstacleSink, Stage, Track } from './Stage';

const SIGHT = 26000;
const REACH = 16000;
const BACKLIT_DETAIL = 1.25;
const PROP_REACH = 3600;
const HALF_BASE = 0.7;
const SUN_RATE = 7.7;
const SKY_FILL = 0.5;
const GUIDE_RANGE = 95;
const TOLERANCE: Record<Quality, number> = {
  [Quality.Low]: 1.3,
  [Quality.Medium]: 0.85,
  [Quality.High]: 0.55,
  [Quality.Ultra]: 0.3,
};

export class RidgeStage implements Stage {
  readonly id = MapId.Ridge;
  readonly route = new RidgeCourse();
  readonly surface = this.route;
  readonly rules = new RidgeRules(this.route);
  readonly climate = new DuskWeather((s, d) => this.route.crossHeight(s, d));
  readonly look = DUSK_LOOK;
  readonly mirror: MirrorStage = {
    enter: (camera) => {
      this.kit.flora.enter(camera);
      if (!this.terrain) return;

      this.terrain.selectBehind(camera);
      this.terrain.ahead.mesh.visible = false;
      this.terrain.behind.mesh.visible = true;
    },
    leave: () => {
      this.kit.flora.leave();
      if (!this.terrain) return;

      this.terrain.ahead.mesh.visible = true;
      this.terrain.behind.mesh.visible = false;
    },
  };

  private readonly shadow = new SunShadow();
  private kit!: WorldKit;
  private field!: RidgeField;
  private chunks: PropChunkData[] = [];
  private terrain: RidgeTerrain | null = null;
  private cover: RidgeCover | null = null;
  private props!: PropChunks;
  private sunlit = 1;
  loaded = false;

  constructor(
    private readonly stream: WorldStream,
    private readonly pipeline: Pipeline,
  ) {}


  get scenery(): readonly Object3D[] {
    return this.terrain ? [this.terrain.ahead.mesh, this.terrain.behind.mesh, this.kit.flora.group, this.props.group] : [];
  }

  get textures(): readonly Texture[] {
    return this.terrain?.textures ?? [];
  }

  async load(kit: Promise<WorldKit>, track: Track): Promise<void> {
    if (this.loaded) return;

    this.kit = await kit;
    this.stream.reseed(RIDGE_SEED, this.id);
    this.field = await track(RidgeField.build(this.stream));
    this.route.attach(this.field);
    this.chunks = await track(
      Promise.all(
        Array.from({ length: PROP_BANDS }, (_, i) => {
          const params: RidgePropParams = { from: i * PROP_BAND, to: (i + 1) * PROP_BAND, height: this.field.skin.height };

          return this.stream.run<PropChunkData>('ridgeProps', params);
        }),
      ),
    );
    this.props = new PropChunks(this.route, this.kit.props);
    this.loaded = true;
  }

  enter(sink: ObstacleSink): void {
    const { flora, ground } = this.kit;
    const { scenery } = this.field.skin;
    this.stream.reseed(RIDGE_SEED, this.id);
    this.route.recentre();
    this.terrain = new RidgeTerrain(this.field, ground, this.route.origin);
    this.cover = new RidgeCover(this.terrain.uniforms);
    this.terrain.bindCeiling();
    flora.origin = this.route.origin;
    flora.clear();

    for (const { key, x, z, plants, rocks, obstacles } of scenery.stands) {
      flora.addStand('ridge:' + key, x, z, plants, rocks, true);
      sink('ridge:' + key, obstacles);
    }

    scenery.woods.forEach(({ x, z, trees }, i) => {
      flora.addWood('ridge:' + i, x, z, trees, true);
    });

    this.props.enter();
    this.props.onObstacles = sink;
    this.chunks.forEach((chunk, i) => {
      this.props.attach(i, chunk);
    });
  }

  leave(): void {
    this.kit.flora.clear();
    this.props.empty();
    this.shadow.rest();
    this.cover?.dispose();
    this.terrain?.dispose();
    this.cover = null;
    this.terrain = null;
  }

  renew(fresh: boolean): void {
    if (fresh) this.cover?.forget();
    this.climate.reset(START.north, -START.east);
  }

  configure({ vegetation, viewDistance, anisotropy }: Readonly<GraphicsSettings>): void {
    this.kit.flora.setQuality(vegetation, viewDistance, anisotropy, REACH, BACKLIT_DETAIL);
    this.kit.props.field.configure(TOLERANCE[vegetation], PROP_REACH * Math.max(0.8, viewDistance), anisotropy);
    this.terrain?.setQuality(vegetation);
    this.cover?.setDetail(vegetation === Quality.Low ? 512 : 1024);
    this.shadow.setQuality(vegetation);
  }

  setViewport(width: number, height: number): void {
    this.kit.flora.setViewport(width, height);
    this.props.setViewport(width, height);
  }

  ready(): boolean {
    return this.terrain !== null;
  }

  samples(): Mesh[] {
    return this.props.samples();
  }

  follow(state: RideState): void {
    this.press(state);
  }

  private press(state: RideState): void {
    const { front, rear, position, yaw, speed } = state;
    const planted = Math.max(front.load, rear.load) > 0.15;

    if (!this.cover || !planted || state.mode !== RideMode.Riding) {
      this.cover?.lift();

      return;
    }

    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    const weight = Math.min(0.94, 0.64 + rear.slip * 0.4 + Math.min(speed, 12) * 0.006);
    this.cover.press(position.x + sin * HALF_BASE, position.z + cos * HALF_BASE, -sin, -cos, weight);
  }

  update(camera: PerspectiveCamera, state: RideState, dt: number): void {
    const { terrain, cover, kit, pipeline } = this;
    if (!terrain || !cover) return;

    terrain.update(camera);
    cover.update(pipeline.renderer, camera.position.x, camera.position.y, camera.position.z);
    kit.flora.sight = SIGHT;
    kit.flora.update(camera, state, false, dt);
    kit.props.field.update(camera, kit.props.height, dt);
    kit.props.breakage.update(Math.min(dt, 0.05));
    kit.props.sharpen();
    this.shadow.update(pipeline.renderer, kit.flora, kit.props.field.mesh, camera.position, state.yaw);
  }

  light(state: RideState, _vehicle: Vehicle, dt: number): void {
    const { pipeline } = this;
    const { position } = state;
    const east = position.x + this.route.origin.x;
    const { s } = this.route.locate(position.x, position.z);
    const gap = insideNear(east, s) ? position.y + 1.1 - ceilingAt(this.field.skin.ceiling, east, s) : 9;
    const reach = smoothstep(-0.35, 0.6, gap);
    this.sunlit = pipeline.fresh ? reach : damp(this.sunlit, reach, SUN_RATE, dt);
    atmosphere.uSunlit.value = this.sunlit;
    pipeline.world.environmentIntensity = SKY_FILL;
    pipeline.cockpit.environmentIntensity = SKY_FILL;
    pipeline.sunlight = this.sunlit;
  }

  breakProp(id: number, velocity: Vector3, time: number): void {
    this.props.breakProp(id, velocity, time);
  }

  shift(dx: number, dy: number, dz: number): void {
    this.route.shift(dx, dy, dz);
    this.kit.flora.shift(dx, dz);
    this.props.shift(dx, dy, dz);
    this.cover?.shift(dx, dz);
    this.shadow.shift(dx, dz);
    this.terrain?.bindCeiling();
  }

  overlooks(state: RideState): boolean {
    return Math.hypot(-state.d - OUTLOOK.east, state.s - OUTLOOK.north) < OUTLOOK.radius;
  }

  nearing(state: RideState): boolean {
    return Math.hypot(-state.d - GATE.east, state.s - GATE.north) < GUIDE_RANGE;
  }

  arrived(state: RideState): boolean {
    return Math.hypot(-state.d - YARD.east, state.s - YARD.north) < YARD.radius;
  }
}
