import { BufferAttribute, BufferGeometry, Group, Mesh, type PerspectiveCamera, type ShaderMaterial, Sphere, type Texture, Vector3 } from 'three';
import { Quality, type RideState, type Shiftable, type WeatherState } from '../../core/types';
import type { Course } from '../../road/course';
import { ChunkStream } from '../../stream/ChunkStream';
import type { WorldStream } from '../../stream/WorldStream';
import { CoverMap, type CoverPiece } from './CoverMap';
import { createFarMaterial, createGroundMaterial, createWaterMaterial } from './groundMaterial';
import type { GroundTextures } from '../../game/WorldKit';
import { applyAnisotropy } from './groundTextures';
import { FAR_CHUNK, SIDE_CHUNK, STRIP_CHUNK, STRIP_COLUMNS } from './landShape';
import type { ChunkParams, LandMesh, StripData, WaterMesh } from './terrainJobs';

interface Piece {
  mesh: Mesh;
  water: Mesh | null;
  cover: CoverPiece | null;
  x: number;
  z: number;
  radius: number;
  coarse: boolean;
}

enum Band {
  Strip = 0,
  Side = 1,
  Far = 2,
}

const COARSE_BEYOND = 260;

const stripIndex = (step: number): BufferAttribute => {
  const across = STRIP_COLUMNS.length;
  const list: number[] = [];

  for (let row = 0; row < STRIP_CHUNK; row += step) {
    for (let half = 0; half < 2; half++) {
      for (let c = 0; c < across - 1; c++) {
        const a = (row * 2 + half) * across + c;
        const b = a + 1;
        const e = a + across * 2 * step;
        const f = e + 1;
        list.push(...(half === 0 ? [a, e, b, b, e, f] : [a, b, e, b, f, e]));
      }
    }
  }

  return new BufferAttribute(new Uint16Array(list), 1);
};

export class Terrain implements Shiftable {
  readonly group = new Group();
  readonly textures: Texture[] = [];

  private readonly cover = new CoverMap();
  private readonly pieces: Map<number, Piece>[] = [new Map(), new Map(), new Map()];
  private readonly fine = stripIndex(1);
  private readonly rough = stripIndex(4);
  private readonly material: ShaderMaterial;
  private readonly farMaterial = createFarMaterial();
  private readonly waterMaterial = createWaterMaterial();
  private readonly strips: ChunkStream<StripData>;
  private readonly sides: ChunkStream<LandMesh>;
  private readonly horizon: ChunkStream<LandMesh>;
  private sight = 600;

  constructor(
    private readonly course: Course,
    stream: WorldStream,
    { color, detail }: GroundTextures,
  ) {
    this.material = createGroundMaterial(color, detail);
    this.textures.push(color, detail);
    this.group.add(this.cover.trigger);

    const load = <T>(kind: string, size: number) => {
      return (index: number, priority: number): Promise<T> => {
        const params: ChunkParams = { index, from: Math.max(0, index * size - 800), to: index * size + size + 800 };

        return stream.run<T>(kind, params, priority);
      };
    };

    this.strips = new ChunkStream<StripData>({
      size: STRIP_CHUNK,
      behind: 250,
      ahead: 760,
      load: load<StripData>('terrainStrip', STRIP_CHUNK),
      attach: (index, data) => {
        this.attach(Band.Strip, index, data, data.water, data.discs);
      },
      detach: (index) => {
        this.detach(Band.Strip, index);
      },
    });
    this.sides = new ChunkStream<LandMesh>({
      size: SIDE_CHUNK,
      behind: 280,
      ahead: 760,
      load: load<LandMesh>('terrainSide', SIDE_CHUNK),
      attach: (index, data) => {
        this.attach(Band.Side, index, data);
      },
      detach: (index) => {
        this.detach(Band.Side, index);
      },
    });
    this.horizon = new ChunkStream<LandMesh>({
      size: FAR_CHUNK,
      behind: 420,
      ahead: 1040,
      load: load<LandMesh>('terrainFar', FAR_CHUNK),
      attach: (index, data) => {
        this.attach(Band.Far, index, data);
      },
      detach: (index) => {
        this.detach(Band.Far, index);
      },
    });
  }

  setQuality(quality: Quality, viewDistance: number, anisotropy: number): void {
    const reach = [420, 600, 760, 900][quality] * viewDistance;
    this.strips.ahead = reach;
    this.sides.ahead = reach;
    this.horizon.ahead = reach + 300;
    this.cover.setDetail(quality === Quality.Low ? 512 : 1024);
    applyAnisotropy(this.textures, anisotropy);
    const fine = quality !== Quality.Low;

    if ('FINE' in this.material.defines !== fine) {
      this.material.defines = fine ? { GROWN: 1, FINE: 1 } : { GROWN: 1 };
      this.material.needsUpdate = true;
    }
  }

  samples(): Mesh[] {
    return [this.createWater({ positions: new Float32Array(9), flow: new Float32Array(12), index: new Uint16Array([0, 1, 2]) })];
  }

  private createWater(water: WaterMesh): Mesh {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(water.positions, 3));
    geometry.setAttribute('aFlow', new BufferAttribute(water.flow, 4));
    geometry.setIndex(new BufferAttribute(water.index, 1));

    return new Mesh(geometry, this.waterMaterial);
  }

  private pour(water: WaterMesh, parent: Mesh): Mesh {
    const mesh = this.createWater(water);
    mesh.matrixAutoUpdate = false;
    parent.add(mesh);

    return mesh;
  }

  private attach(band: Band, index: number, data: LandMesh, water: WaterMesh | null = null, discs: Float32Array | null = null): void {
    if (data.positions.length === 0) return;

    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(data.positions, 3));
    geometry.setAttribute('normal', new BufferAttribute(data.normals, 4, true));
    geometry.setAttribute('aEdge', new BufferAttribute(data.edges, 1));
    geometry.setAttribute('aMix', new BufferAttribute(data.mix, 4, true));
    geometry.setAttribute('aZone', new BufferAttribute(data.zone, 4, true));
    if (band !== Band.Far) geometry.setAttribute('aGrow', new BufferAttribute(data.grow, 4, true));
    geometry.setIndex(data.index ? new BufferAttribute(data.index, 1) : this.fine);
    geometry.boundingSphere = new Sphere(new Vector3(data.centerX, data.centerY, data.centerZ), data.radius);

    const mesh = new Mesh(geometry, band === Band.Far ? this.farMaterial : this.material);
    mesh.renderOrder = band === Band.Far ? 1 : 0;
    mesh.position.set(data.originX - this.course.origin.x, 0, data.originZ - this.course.origin.z);
    mesh.matrixAutoUpdate = false;
    const stream = water ? this.pour(water, mesh) : null;
    mesh.updateMatrix();
    mesh.updateMatrixWorld(true);
    this.group.add(mesh);
    const cover = band === Band.Far ? null : this.cover.add(mesh, discs, data.centerX, data.centerZ, data.radius);
    this.pieces[band].set(index, { mesh, water: stream, cover, x: data.centerX, z: data.centerZ, radius: data.radius, coarse: false });
  }

  private detach(band: Band, index: number): void {
    const piece = this.pieces[band].get(index);
    if (!piece) return;

    this.pieces[band].delete(index);
    this.group.remove(piece.mesh);
    if (piece.cover) this.cover.remove(piece.cover);
    if (band === Band.Strip) piece.mesh.geometry.setIndex(null);
    piece.mesh.geometry.dispose();
    piece.water?.geometry.dispose();
  }

  shift(dx: number, _dy: number, dz: number): void {
    for (const band of this.pieces) {
      for (const { mesh } of band.values()) {
        mesh.position.x += dx;
        mesh.position.z += dz;
        mesh.updateMatrix();
        mesh.updateMatrixWorld(true);
      }
    }

    this.cover.shift(dx, dz);
  }

  ready(): boolean {
    return [this.strips, this.sides, this.horizon].every((stream) => stream.ready(Math.min(this.sight, stream.ahead)));
  }

  clear(): void {
    this.strips.clear();
    this.sides.clear();
    this.horizon.clear();
    this.cover.rest();
  }

  update(camera: PerspectiveCamera, state: RideState, weather: WeatherState, _dt: number): void {
    this.sight = Math.min(1100, 4.6 / Math.max(0.0036, weather.fogDensity) + 40);
    this.strips.update(state.s);
    this.sides.update(state.s);
    this.horizon.update(state.s);
    this.cover.follow(camera.position.x, camera.position.y, camera.position.z);

    for (let band = 0; band < this.pieces.length; band++) {
      for (const piece of this.pieces[band].values()) {
        const dx = piece.x + piece.mesh.position.x - camera.position.x;
        const dz = piece.z + piece.mesh.position.z - camera.position.z;
        const range = Math.hypot(dx, dz) - piece.radius;
        piece.mesh.visible = range < this.sight;

        if (band !== Band.Strip) continue;

        const coarse = range > (piece.coarse ? COARSE_BEYOND - 20 : COARSE_BEYOND);

        if (coarse !== piece.coarse) {
          piece.coarse = coarse;
          piece.mesh.geometry.setIndex(coarse ? this.rough : this.fine);
        }
      }
    }
  }
}
