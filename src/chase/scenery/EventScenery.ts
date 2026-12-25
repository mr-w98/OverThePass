import { AdditiveBlending, BufferAttribute, BufferGeometry, GLSL3, Group, InstancedBufferAttribute, type IUniform, Mesh, type Object3D, type PerspectiveCamera, type ShaderMaterial, Vector3, Vector4 } from 'three';
import { Quality, type RideState, type Shiftable, type WeatherState } from '../../core/types';
import type { GroundTextures } from '../../game/WorldKit';
import { SkyMaterial, atmosphere } from '../../render/atmosphere';
import type { Course } from '../../road/course';
import type { RoadEventField } from '../../road/events/RoadEventField';
import { type RoadEvent, RoadEventKind } from '../../road/events/types';
import type { GroundTiles } from '../../road/roadJobs';
import type { WorldStream } from '../../stream/WorldStream';
import type { PropKit } from '../../world/props/PropKit';
import type { Flora } from '../../world/vegetation/Flora';
import { shareGeometry } from '../../world/vegetation/InstancePool';
import { Flares } from './Flares';
import { createLeafMaterials } from './Foliage';
import { GlowList, type SceneGlow } from './GlowList';
import { createLitterMaterial, sampleLitter } from './Litter';
import { PieceField } from './PieceField';
import { createSideMaterial, shareUniforms, tuneReflections } from './SideRoad';
import { Spatter } from './Spatter';
import { FLOOD_FRAGMENT, FLOOD_VERTEX } from './floodShader';
import { STREAK_FRAGMENT, STREAK_VERTEX } from './lightShaders';
import { Leafage, loadPieces } from './pieces';
import { FloodScene } from './scenes/FloodScene';
import { ForkScene } from './scenes/ForkScene';
import { RocksScene, studyRocks } from './scenes/RocksScene';
import type { EventScene, Moment, SceneTools } from './scenes/Scene';
import { TreeScene } from './scenes/TreeScene';
import { VanScene } from './scenes/VanScene';
import { TRACE_UNIFORMS } from './wetGlsl';

export interface SceneryKit {
  props: PropKit;
  flora: Flora;
  ground: GroundTextures;
  road: Record<string, IUniform>;
}

const MODEL_FILE = 'models/chase-scenery.glb';
const AHEAD = 720;
const BEHIND = 170;
const URGENT = 360;
const SURROUND = 24;
const AMBER = new Vector3(1, 0.4, 0.045);

const createWater = (kit: SceneryKit): ShaderMaterial => {
  return new SkyMaterial({
    glslVersion: GLSL3,
    vertexShader: FLOOD_VERTEX,
    fragmentShader: FLOOD_FRAGMENT,
    defines: { MARCH_STEPS: 18 },
    uniforms: { ...atmosphere, ...shareUniforms(kit, TRACE_UNIFORMS) },
    transparent: true,
    depthWrite: false,
  });
};

const createStreak = (): ShaderMaterial => {
  return new SkyMaterial({
    glslVersion: GLSL3,
    vertexShader: STREAK_VERTEX,
    fragmentShader: STREAK_FRAGMENT,
    uniforms: { ...atmosphere, uLights: { value: [new Vector4(), new Vector4()] }, uLightTint: { value: AMBER } },
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    premultipliedAlpha: true,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -8,
  });
};

const corner = (attributes: Readonly<Record<string, number>>): BufferGeometry => {
  const geometry = new BufferGeometry();

  for (const [name, width] of Object.entries(attributes)) {
    geometry.setAttribute(name, new BufferAttribute(new Float32Array(width * 3), width));
  }

  geometry.setIndex([0, 1, 2]);

  return geometry;
};

export class EventScenery implements Shiftable {
  readonly group = new Group();

  private readonly lights = new GlowList();
  private readonly scenes = new Map<number, EventScene>();
  private readonly grounds = new Map<number, boolean>();
  private readonly moment: { -readonly [K in keyof Moment]: Moment[K] };
  private tools: SceneTools | null = null;
  private streak: ShaderMaterial | null = null;
  private loading: Promise<void> | null = null;
  private quality = Quality.High;
  private center = 0;

  constructor(
    private readonly course: Course,
    private readonly field: RoadEventField,
    private readonly stream: WorldStream,
  ) {
    this.moment = { live: null, state: null as unknown as RideState, weather: null as unknown as WeatherState, dt: 0 };
  }

  get glows(): readonly SceneGlow[] {
    return this.lights.list;
  }

  get glowCount(): number {
    return this.lights.count;
  }

  load(kit?: SceneryKit): Promise<void> {
    if (!kit) return Promise.resolve();

    this.loading ??= this.assemble(kit).catch((error: unknown) => {
      this.loading = null;
      throw error;
    });

    return this.loading;
  }

  private async assemble(kit: SceneryKit): Promise<void> {
    const { solids, leaves } = await loadPieces(import.meta.env.BASE_URL + MODEL_FILE);
    studyRocks(solids);
    const { standing, hanging } = createLeafMaterials(kit.flora);
    const pieces = new PieceField(solids, kit.props.surface.material);
    const flares = new Flares();
    const spatter = new Spatter();
    this.streak = createStreak();
    this.tools = {
      course: this.course,
      pieces,
      solids,
      leaves,
      glows: this.lights,
      flares,
      spatter,
      side: createSideMaterial(kit),
      water: createWater(kit),
      standing,
      hanging,
      litter: createLitterMaterial(),
      shade: kit.props.materials.shade,
      createStreak,
      show: (node: Object3D) => {
        this.group.add(node);
      },
    };
    this.group.add(pieces.mesh, flares.mesh, spatter.mesh);
    this.setQuality(this.quality);
  }

  lampsNear(lamps: readonly Vector4[], _s: number): readonly Vector4[] {
    return lamps;
  }

  setQuality(quality: Quality): void {
    this.quality = quality;
    if (!this.tools) return;

    tuneReflections(this.tools.side, quality);
    tuneReflections(this.tools.water, quality);
  }

  samples(): Mesh[] {
    const { tools, streak } = this;
    if (!tools || !streak) return [];

    const leaf = (material: ShaderMaterial): Mesh => {
      const geometry = shareGeometry((tools.leaves.get(Leafage.TwigShort) as BufferGeometry).clone(), Infinity);

      for (const name of ['iPlace', 'iShape', 'iFade']) {
        geometry.setAttribute(name, new InstancedBufferAttribute(new Float32Array(4), 4));
      }

      geometry.instanceCount = 1;

      return new Mesh(geometry, material);
    };

    return [
      new Mesh(corner({ position: 3, normal: 3, aLane: 4, aRim: 4 }), tools.side),
      new Mesh(corner({ position: 3, normal: 3, aFlow: 4 }), tools.water),
      new Mesh(corner({ position: 3, normal: 3, aPlace: 4 }), streak),
      leaf(tools.standing),
      leaf(tools.hanging),
      sampleLitter(tools.litter),
      tools.flares.sample(),
      tools.spatter.sample(),
    ];
  }

  ready(): boolean {
    if (!this.tools) return true;

    for (const event of this.course.events) {
      if (event.from - this.center > URGENT || event.clear < this.center) continue;
      if (!this.scenes.get(event.id)?.ready) return false;
    }

    return true;
  }

  private open(event: RoadEvent, tools: SceneTools): EventScene {
    switch (event.kind) {
      case RoadEventKind.Van:
        return new VanScene(event, tools);
      case RoadEventKind.Tree:
        return new TreeScene(event, tools);
      case RoadEventKind.Rocks:
        return new RocksScene(event, tools);
      case RoadEventKind.Flood:
        return new FloodScene(event, tools);
      default:
        return new ForkScene(event, tools);
    }
  }

  private grounded(event: RoadEvent): boolean {
    const known = this.grounds.get(event.id);
    if (known !== undefined) return known;

    const { course, grounds } = this;
    const settle = (): void => {
      if (grounds.has(event.id)) grounds.set(event.id, true);
    };
    grounds.set(event.id, false);
    this.stream.run<GroundTiles>('ground', { from: event.from - SURROUND, to: event.to + SURROUND }, event.from - this.center).then(
      ({ keys, tiles }) => {
        keys.forEach((key, i) => {
          course.adoptTile(key, tiles[i]);
        });
        settle();
      },
      settle,
    );

    return false;
  }

  private gather(s: number, tools: SceneTools): void {
    for (const event of this.course.events) {
      if (event.from - s > AHEAD || s - event.to > BEHIND || this.scenes.has(event.id)) continue;
      if (!this.grounded(event)) continue;

      this.scenes.set(event.id, this.open(event, tools));
    }

    for (const [id, scene] of this.scenes) {
      if (s - scene.event.to <= BEHIND + 20 && scene.event.from - s <= AHEAD + 60) continue;

      scene.dispose();
      this.scenes.delete(id);
      this.grounds.delete(id);
    }
  }

  private build(s: number): void {
    let nearest: EventScene | null = null;

    for (const scene of this.scenes.values()) {
      if (!scene.ready && (!nearest || Math.abs(scene.event.from - s) < Math.abs(nearest.event.from - s))) nearest = scene;
    }

    nearest?.advance(false);
  }

  update(camera: PerspectiveCamera, state: Readonly<RideState>, weather: Readonly<WeatherState>, dt: number): void {
    const { tools, moment, lights } = this;
    this.center = state.s;
    lights.restart();
    if (!tools) return;

    this.gather(state.s, tools);
    this.build(state.s);
    tools.flares.restart();
    moment.state = state;
    moment.weather = weather;
    moment.dt = dt;

    for (const scene of this.scenes.values()) {
      moment.live = this.field.liveOf(scene.event);
      scene.update(moment);
    }

    tools.flares.flush();
    tools.spatter.update(dt);
    tools.pieces.update(camera.position);
  }

  shift(dx: number, dy: number, dz: number): void {
    this.tools?.pieces.shift(dx, dy, dz);
    this.tools?.spatter.shift(dx, dy, dz);

    for (const scene of this.scenes.values()) {
      scene.shift(dx, dy, dz);
    }
  }

  clear(): void {
    for (const scene of this.scenes.values()) {
      scene.dispose();
    }

    this.scenes.clear();
    this.grounds.clear();
    this.tools?.spatter.clear();
    this.lights.restart();
  }
}
