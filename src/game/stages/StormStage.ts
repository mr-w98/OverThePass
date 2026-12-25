import type { Mesh, Object3D, PerspectiveCamera, Texture, Vector3 } from 'three';
import type { GraphicsSettings } from '../../core/settings';
import { MapId, type RideState, type Shiftable } from '../../core/types';
import type { MirrorStage, Pipeline } from '../../render/Pipeline';
import { CHASE_LOOK, STORM_LOOK, type SceneLook } from '../../render/look';
import { type EventGlow, NightLamps } from '../../render/NightLamps';
import { atmosphere, turnSky } from '../../render/atmosphere';
import { EventScenery } from '../../chase/scenery/EventScenery';
import { RoadEventField } from '../../road/events/RoadEventField';
import { RoadSurface } from '../../road/RoadSurface';
import { Course, ROAD } from '../../road/course';
import { RoadMap } from '../../road/roadMap';
import { RoadRules } from '../../road/roadRules';
import type { WorldStream } from '../../stream/WorldStream';
import { Weather } from '../../weather/Weather';
import type { StandingProp } from '../../world/props/PropChunks';
import type { PropField } from '../../world/props/PropField';
import { StreetLamps } from '../../world/props/StreetLamps';
import { Terrain } from '../../world/terrain/Terrain';
import { Vegetation } from '../../world/vegetation/Vegetation';
import type { Vehicle } from '../Vehicle';
import type { WorldKit } from '../WorldKit';
import type { ObstacleSink, Stage, Track } from './Stage';

export const freshSeed = (): number => Math.floor(Math.random() * 2 ** 31);

export class StormStage implements Stage {
  readonly id = MapId.Storm;
  readonly route: Course;
  readonly surface: RoadMap;
  readonly rules: RoadRules;
  readonly climate: Weather;
  readonly events: RoadEventField;
  look: SceneLook = STORM_LOOK;

  private road!: RoadSurface;
  private terrain!: Terrain;
  private vegetation!: Vegetation;
  private props!: StreetLamps;
  private kit!: WorldKit;
  private haunted = false;
  private vehicle: Vehicle | null = null;
  private readonly lamps = new NightLamps();
  private readonly remnants: EventScenery;
  loaded = false;

  constructor(
    seed: number,
    private readonly stream: WorldStream,
    private readonly pipeline: Pipeline,
  ) {
    this.route = new Course(seed);
    this.surface = new RoadMap(this.route);
    this.rules = new RoadRules(this.route);
    this.climate = new Weather(this.route);
    this.events = new RoadEventField(this.route);
    this.remnants = new EventScenery(this.route, this.events, stream);
  }

  private get layers(): [Terrain, Vegetation, StreetLamps] {
    return [this.terrain, this.vegetation, this.props];
  }

  get scenery(): readonly Object3D[] {
    return [this.road.group, ...this.layers.map((layer) => layer.group), ...(this.haunted ? [this.remnants.group] : [])];
  }

  get textures(): readonly Texture[] {
    return this.layers.flatMap((layer) => layer.textures);
  }

  get mirror(): MirrorStage {
    return this.kit.flora;
  }

  async load(kit: Promise<WorldKit>, track: Track): Promise<void> {
    if (this.loaded) return;

    [this.road, this.kit] = await Promise.all([track(RoadSurface.load(this.route, this.surface, this.pipeline, this.stream)), kit]);
    this.terrain = new Terrain(this.route, this.stream, this.kit.ground);
    this.vegetation = new Vegetation(this.route, this.stream, this.kit.flora);
    this.props = new StreetLamps(this.route, this.stream, this.kit.props);
    this.loaded = true;
  }

  loadEvents(): Promise<void> {
    return this.remnants.load({ props: this.kit.props, flora: this.kit.flora, ground: this.kit.ground, road: this.road.material.uniforms });
  }

  get chased(): boolean {
    return this.haunted;
  }

  tease(mood: number): void {
    if (!this.haunted) this.climate.mood = mood;
  }

  haunt(haunted: boolean): void {
    this.haunted = haunted;
    this.look = haunted ? CHASE_LOOK : STORM_LOOK;
    this.climate.mood = haunted ? 1 : 0;
  }

  enter(sink: ObstacleSink): void {
    this.stream.reseed(this.route.seed, this.id, this.route.trial);
    this.kit.flora.origin = this.route.origin;
    this.kit.flora.clear();
    this.props.enter();
    this.vegetation.onObstacles = sink;
    this.props.onObstacles = sink;
    this.events.onObstacles = sink;
  }

  leave(): void {
    this.clear();
  }

  private clear(): void {
    this.road.clear();
    this.events.reset();
    this.remnants.clear();

    for (const layer of this.layers) {
      layer.clear();
    }
  }

  renew(fresh: boolean): void {
    if (fresh) {
      const seed = freshSeed();
      const trial = this.haunted ? 1 + freshSeed() : 0;
      this.route.reset(seed, trial);
      this.stream.reseed(seed, this.id, trial);
      this.surface.forget();
      this.clear();
    }

    this.route.ensure(0, ROAD.start + 1500);
    this.climate.reset(ROAD.start);
  }

  configure(graphics: Readonly<GraphicsSettings>, before: Readonly<GraphicsSettings> | null): void {
    this.remnants.setQuality(graphics.reflections);

    if (!before || before.reflections !== graphics.reflections || before.anisotropy !== graphics.anisotropy) {
      this.road.setQuality(graphics.reflections, graphics.anisotropy);
    }

    if (before && before.vegetation === graphics.vegetation && before.viewDistance === graphics.viewDistance && before.anisotropy === graphics.anisotropy) return;

    for (const layer of this.layers) {
      layer.setQuality(graphics.vegetation, graphics.viewDistance, graphics.anisotropy);
    }

    if (this.haunted) turnSky(false, true);
  }

  setViewport(width: number, height: number): void {
    this.vegetation.setViewport(width, height);
    this.props.setViewport(width, height);
  }

  ready(): boolean {
    return this.road.ready() && this.layers.every((layer) => layer.ready()) && (!this.haunted || this.remnants.ready());
  }

  samples(): Mesh[] {
    return [...this.terrain.samples(), ...this.props.samples(), ...(this.haunted ? this.remnants.samples() : [])];
  }

  follow(state: RideState): void {
    this.route.ensure(Math.max(0, state.s - 800), state.s + 1900);
  }

  update(camera: PerspectiveCamera, state: RideState, dt: number, unlimited: boolean): void {
    const weather = this.climate.state;
    this.props.kindle(weather.gloom, weather.time);
    if (this.haunted) this.shine(camera, state, dt);
    this.road.update(state, weather, unlimited);

    for (const layer of this.layers) {
      layer.update(camera, state, weather, dt);
    }

    if (this.haunted) this.remnants.update(camera, state, weather, dt);
    this.road.setLamps(this.haunted ? this.remnants.lampsNear(this.props.lamps, state.s) : this.props.lamps);
  }

  private shine(camera: PerspectiveCamera, state: RideState, dt: number): void {
    const { glows, glowCount } = this.remnants as Partial<{ glows: readonly EventGlow[]; glowCount: number }>;

    if (this.vehicle) {
      this.lamps.aim(state, this.vehicle, dt);
      this.lamps.scout(state, this.route, this.events, dt);
    }

    this.lamps.gather(camera.position, glows ?? [], glowCount ?? 0, this.props.eaves, this.props.street);
  }

  light(_state: RideState, vehicle: Vehicle): void {
    const weather = this.climate.state;
    this.vehicle = vehicle;
    const sky = (1.08 - weather.storm * 0.2) * (1 + weather.flash * 0.5);
    this.pipeline.world.environmentIntensity = sky * (1 - weather.canopy * 0.28);
    this.pipeline.cockpit.environmentIntensity = sky * (1 - weather.canopy * 0.24) * (1 - weather.shelter * 0.4);
    this.pipeline.sunlight = 1;
    const { headlight } = vehicle.bike;
    this.road.setBeam(headlight.position, headlight.direction, headlight.power * (0.35 + 0.65 * atmosphere.uStorm.value));
  }

  breakProp(id: number, velocity: Vector3, time: number): void {
    this.props.breakProp(id, velocity, time);
  }

  get propField(): PropField {
    return this.kit.props.field;
  }

  standing(s: number, side: number, reach: number): StandingProp | null {
    return this.props.standing('delineator', s, side, reach);
  }

  uproot(id: number): void {
    this.props.uproot(id);
  }

  shift(dx: number, dy: number, dz: number): void {
    const parts: Shiftable[] = [this.route, this.road, ...this.layers, this.events, this.remnants, this.lamps];

    for (const part of parts) {
      part.shift(dx, dy, dz);
    }
  }
}
