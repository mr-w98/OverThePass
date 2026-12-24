import { BufferAttribute, BufferGeometry, GLSL3, Group, LinearMipmapLinearFilter, Mesh, RepeatWrapping, ShaderMaterial, Sphere, type Texture, TextureLoader, Vector3, Vector4 } from 'three';
import { Quality, type RideState, type Shiftable, type WeatherState } from '../core/types';
import { ATMOSPHERE_FUNCTIONS, ATMOSPHERE_PARS, atmosphere, SkyMaterial } from '../render/atmosphere';
import type { Pipeline } from '../render/Pipeline';
import { ChunkStream } from '../stream/ChunkStream';
import type { WorldStream } from '../stream/WorldStream';
import { type Course, ROAD } from './course';
import { RoadLettering } from './RoadLettering';
import { LETTER_FIELD } from './letteringField';
import { type GroundTiles, ROAD_CHUNK, ROAD_COLUMNS, type RoadChunkData } from './roadJobs';
import { ROAD_MAP, type RoadLayer, type RoadMap, SEAM_PAGE, TRACK } from './roadMap';
import { ROAD_FRAGMENT, ROAD_VERTEX } from './roadShader';

const MARCH: Record<Quality, number> = {
  [Quality.Low]: 0,
  [Quality.Medium]: 14,
  [Quality.High]: 22,
  [Quality.Ultra]: 34,
};

const LAMPS = 4;
const PAINT_DEPTH = 0.0016;

interface Segment {
  mesh: Mesh<BufferGeometry, ShaderMaterial>;
  x: number;
  y: number;
  z: number;
}

const sharedIndex = (): BufferAttribute => {
  const width = ROAD_COLUMNS.length;
  const index = new Uint16Array(ROAD_CHUNK * (width - 1) * 6);
  let at = 0;

  for (let i = 0; i < ROAD_CHUNK; i++) {
    for (let k = 0; k < width - 1; k++) {
      const a = i * width + k;
      index.set([a, a + width, a + 1, a + 1, a + width, a + width + 1], at);
      at += 6;
    }
  }

  return new BufferAttribute(index, 1);
};

export class RoadSurface implements Shiftable {
  readonly group = new Group();
  readonly material: ShaderMaterial;

  private readonly segments = new Map<number, Segment>();
  private readonly chunks: ChunkStream<RoadChunkData>;
  private readonly layers: ChunkStream<RoadLayer>;
  private readonly ground: ChunkStream<GroundTiles>;
  private readonly index = sharedIndex();
  private readonly lettering: RoadLettering;

  static async load(course: Course, roadMap: RoadMap, pipeline: Pipeline, stream: WorldStream): Promise<RoadSurface> {
    const loader = new TextureLoader();
    const base = import.meta.env.BASE_URL + 'textures/road/';
    const names = ['road_cracked_dhr', 'road_cracked_n', 'road_aggregate_dhr', 'road_aggregate_n'];
    const textures = await Promise.all(names.map((name) => loader.loadAsync(base + name + '.webp')));

    for (const texture of textures) {
      texture.wrapS = RepeatWrapping;
      texture.wrapT = RepeatWrapping;
      texture.minFilter = LinearMipmapLinearFilter;
    }

    return new RoadSurface(course, roadMap, pipeline, stream, textures);
  }

  private constructor(private readonly course: Course, roadMap: RoadMap, pipeline: Pipeline, stream: WorldStream, private readonly textures: Texture[]) {
    this.lettering = new RoadLettering((mark) => stream.run('lettering', { from: 0, to: 0, mark } as never, 40));
    this.material = new SkyMaterial({
      glslVersion: GLSL3,
      vertexShader: ROAD_VERTEX,
      fragmentShader: ROAD_FRAGMENT.replace('__ATMOSPHERE__', ATMOSPHERE_PARS + ATMOSPHERE_FUNCTIONS),
      defines: {
        MARCH_STEPS: MARCH[Quality.High],
        RIPPLES: 1,
        MAP_WIDTH: ROAD_MAP.width.toFixed(1),
        MAP_SPAN: ROAD_MAP.span.toFixed(1),
        MAP_MARGIN: ROAD_MAP.margin.toFixed(1),
        MAP_TEXEL: ROAD_MAP.texel.toFixed(3),
        MAP_HALF: ROAD_MAP.halfWidth.toFixed(1),
        MAP_CROSS: ROAD_MAP.cross.toFixed(1),
        MAP_HEIGHT: ROAD_MAP.height.toFixed(1),
        MAP_LAYERS: ROAD_MAP.layers.toFixed(1),
        SEAM_PAGE,
        TRACK_GAUGE: TRACK.gauge.toFixed(3),
        TRACK_SHIFT: TRACK.shift.toFixed(3),
        TRACK_NARROW: TRACK.narrow.toFixed(3),
        TRACK_WIDE: TRACK.wide.toFixed(3),
        LETTER_RANGE: LETTER_FIELD.range.toFixed(4),
        PAINT_DEPTH: PAINT_DEPTH.toFixed(5),
        HALF_LANE: (ROAD.laneWidth / 2).toFixed(3),
        HALF_LINE: ROAD.halfLine.toFixed(3),
        HALF_PAVED: ROAD.halfPaved.toFixed(3),
        BAY_OUTER: ROAD.bayOuter.toFixed(2),
        BAY_INNER: ROAD.bayInner.toFixed(2),
        LAMP_COUNT: LAMPS,
      },
      uniforms: {
        ...atmosphere,
        uCracked: { value: textures[0] },
        uCrackedNormal: { value: textures[1] },
        uAggregate: { value: textures[2] },
        uAggregateNormal: { value: textures[3] },
        uRoadMap: { value: roadMap.texture },
        uSeams: { value: roadMap.seamTexture },
        uSoft: pipeline.soft,
        uSoftMatrix: pipeline.softMatrix,
        uSoftView: pipeline.softView,
        uSoftReady: pipeline.softReady,
        uFrame: pipeline.frameIndex,
        uLettering: { value: this.lettering.texture },
        uLetters: { value: this.lettering.place },
        uBay: { value: new Vector4(-1e4, -1e4, -1e4, -1e4) },
        uBike: { value: new Vector4() },
        uBikeAxis: { value: new Vector3() },
        uBeam: { value: new Vector4() },
        uBeamAxis: { value: new Vector3() },
        uLamps: { value: Array.from({ length: LAMPS }, () => new Vector4()) },
        uLampColor: { value: new Vector3(1, 0.6, 0.28) },
      },
    });

    this.chunks = new ChunkStream<RoadChunkData>({
      size: ROAD_CHUNK,
      behind: 240,
      ahead: 700,
      attachPerFrame: 2,
      load: (index, priority) => stream.run('road', { from: index * ROAD_CHUNK, to: (index + 1) * ROAD_CHUNK, index } as never, priority),
      attach: (index, data) => {
        this.attach(index, data);
      },
      detach: (index) => {
        this.detach(index);
      },
    });
    this.layers = new ChunkStream<RoadLayer>({
      size: ROAD_MAP.span,
      behind: 260,
      ahead: 1100,
      attachPerFrame: 1,
      load: (layer, priority) => stream.run('roadLayer', { from: layer * ROAD_MAP.span, to: (layer + 1) * ROAD_MAP.span, layer } as never, priority * 0.5),
      attach: (layer, data) => {
        roadMap.place(layer, data);
      },
      detach: () => undefined,
    });
    this.ground = new ChunkStream<GroundTiles>({
      size: 120,
      behind: 120,
      ahead: 420,
      attachPerFrame: 1,
      load: (index, priority) => stream.run('ground', { from: index * 120, to: (index + 1) * 120 }, priority + 60),
      attach: (_index, data) => {
        data.keys.forEach((key, i) => {
          course.adoptTile(key, data.tiles[i]);
        });
      },
      detach: () => undefined,
    });
  }

  private attach(index: number, data: RoadChunkData): void {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(data.positions, 3));
    geometry.setAttribute('normal', new BufferAttribute(data.normals, 3));
    geometry.setAttribute('road', new BufferAttribute(data.coords, 4));
    geometry.setIndex(this.index);
    geometry.boundingSphere = new Sphere(new Vector3(), data.radius);

    const mesh = new Mesh(geometry, this.material);
    mesh.renderOrder = 2;
    mesh.position.set(data.originX - this.course.origin.x, data.originY, data.originZ - this.course.origin.z);
    this.group.add(mesh);
    this.segments.set(index, { mesh, x: data.originX, y: data.originY, z: data.originZ });
  }

  private detach(index: number): void {
    const segment = this.segments.get(index);

    if (!segment) return;

    this.group.remove(segment.mesh);
    segment.mesh.geometry.dispose();
    this.segments.delete(index);
  }

  setQuality(reflections: Quality, anisotropy: number): void {
    const steps = MARCH[reflections];

    if (this.material.defines.MARCH_STEPS !== steps) {
      this.material.defines.MARCH_STEPS = steps;
      this.material.defines.RIPPLES = reflections === Quality.Low ? 0 : 1;
      this.material.needsUpdate = true;
    }

    for (const texture of [...this.textures, this.lettering.texture]) {
      if (texture.anisotropy === anisotropy) continue;

      texture.anisotropy = anisotropy;
      texture.needsUpdate = true;
    }
  }

  setLamps(lamps: readonly Vector4[]): void {
    const target = this.material.uniforms.uLamps.value as Vector4[];

    for (let i = 0; i < target.length; i++) {
      if (lamps[i]) {
        target[i].copy(lamps[i]);
      } else {
        target[i].set(0, 0, 0, 0);
      }
    }
  }

  setBeam(position: Vector3, direction: Vector3, power: number): void {
    this.material.uniforms.uBeam.value.set(position.x, position.y, position.z, power);
    this.material.uniforms.uBeamAxis.value.copy(direction);
  }

  shift(): void {
    for (const segment of this.segments.values()) {
      segment.mesh.position.set(segment.x - this.course.origin.x, segment.y, segment.z - this.course.origin.z);
    }
  }

  ready(): boolean {
    return this.chunks.ready(420) && this.layers.ready(500) && this.lettering.ready();
  }

  clear(): void {
    this.chunks.clear();
    this.layers.clear();
    this.ground.clear();
    this.lettering.forget();
  }

  update(state: RideState, weather: WeatherState, unlimited = false): void {
    this.layers.update(state.s, unlimited);
    this.chunks.update(state.s, unlimited);
    this.ground.update(state.s, unlimited);
    this.lettering.follow(state.s);

    const reach = 80 + 3.8 / Math.max(0.005, weather.fogDensity);

    for (const [index, { mesh }] of this.segments) {
      const start = index * ROAD_CHUNK;
      mesh.visible = start + ROAD_CHUNK > state.s - 230 && start < state.s + reach;
    }

    const bay = this.course.nearestBay(state.s);
    const local = (s: number): number => (Math.floor(bay.start) % ROAD_MAP.period) + (s - Math.floor(bay.start));
    this.material.uniforms.uBay.value.set(local(bay.start), local(bay.end), local(bay.shelterStart), local(bay.shelterEnd));
    this.material.uniforms.uBike.value.set(state.position.x, state.position.y, state.position.z, state.lean);
    this.material.uniforms.uBikeAxis.value.set(-Math.sin(state.yaw), 0, -Math.cos(state.yaw));
  }
}
