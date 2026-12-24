import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, type OrthographicCamera, type PerspectiveCamera, Quaternion, Scene, type ShaderMaterial, Sphere, type Texture, Vector2, Vector3, Vector4 } from 'three';
import { damp, lerp, smoothstep } from '../../core/math';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { fetchModel } from '../../core/modelFile';
import { Quality, RagdollJoint, RideMode, type RideState } from '../../core/types';
import type { MirrorStage } from '../../render/Pipeline';
import { frameIndex } from '../../render/atmosphere';
import type { WorldStream } from '../../stream/WorldStream';
import { applyAnisotropy, loadAtlas, loadImageTexture, loadTextureArray } from '../terrain/groundTextures';
import { Batch } from './Batch';
import type { CliffMesh } from './cliffBuilder';
import { Crowd, fadeSeconds } from './crowd';
import { Grass } from './Grass';
import { releaseInstances, shareGeometry } from './InstancePool';
import { ViewVolume } from './Scatter';
import { MIRROR_BLEND, type PlantTextures, createImpostorMaterial, createPlantMaterial, createRockMaterial, shadowOf, softEdges, viewHeight } from './foliageMaterial';
import { IMPOSTOR_COLUMNS, IMPOSTOR_COUNT, IMPOSTOR_LEVEL, IMPOSTOR_ROWS, LOOKS, Plant, SPECIES, SPREADS, TREE_COUNT, isConifer } from './species';
import { type FoliageMesh, LEVELS, SPRAY_COLUMNS } from './treeBuilder';
import { type ModelData, type ModelParams, PLACE_STRIDE, type Placed } from './vegetationJobs';

interface Origin {
  readonly x: number;
  readonly z: number;
}

interface Forest {
  mesh: Mesh<InstancedBufferGeometry>;
  slots: Int32Array;
  shown: InstancedBufferAttribute;
  tall: number;
}

interface Stand {
  x: number;
  z: number;
  reach: number;
  middle: number;
  span: number;
  plants: Crowd;
  rocks: Crowd;
  forest: Forest | null;
  near: boolean;
  fresh: boolean;
}

interface Wood {
  x: number;
  z: number;
  mesh: Mesh<InstancedBufferGeometry>;
}

interface Ranges {
  steps: readonly number[];
  shrub: number;
  loose: number;
  rocks: number;
  density: number;
}

const RANGES: Record<Quality, Ranges> = {
  [Quality.Low]: { steps: [10, 15, 27], shrub: 0.8, loose: 95, rocks: 6.4, density: 0.55 },
  [Quality.Medium]: { steps: [14, 20, 35], shrub: 0.8, loose: 125, rocks: 4.6, density: 0.8 },
  [Quality.High]: { steps: [18, 26, 44], shrub: 0.8, loose: 165, rocks: 3.4, density: 1 },
  [Quality.Ultra]: { steps: [30, 42, 70], shrub: 0.8, loose: 240, rocks: 2.4, density: 1.25 },
};

const ROCK_SHAPES = [0, 3, 5, 6, 9, 10, 12];
const TURN_SLACK = 0.035;
const HIDDEN = LEVELS.length;
const ROCK_HIDDEN = 2;
const ROCK_COARSE = 34;
const TREE_REACH = 8.4;
const SHRUB_REACH = 2.9;
const NOMINAL_FOCAL = 743;
const ARRIVAL = 0.8;
const LEAP = 14;
const STILL_FRAMES = 4;
const LEAST_PIXELS = 0.8;
const TALLEST = 24;
const SWAY = 0.6;
const CAST_LEVEL = 1;
const CAST_LEAST = 0.13;
const MIRROR_NEAR = 18;
const MIRROR_ROCKS = 70;
const MIRROR_BOULDERS = 260;
const MIRROR_SPAN = 45;
const MIRROR_EASE = 0.8;
const MIRROR_LEVEL = 2;
const HELMET_REST = 0.72;
const LAY_RATE = 5;

const touch = (attribute: InstancedBufferAttribute, first: number, last: number): void => {
  let from = first;
  let to = last;

  for (const { start, count } of attribute.updateRanges) {
    from = Math.min(from, start);
    to = Math.max(to, start + count - 1);
  }

  attribute.clearUpdateRanges();
  attribute.addUpdateRange(from, to - from + 1);
  attribute.needsUpdate = true;
};

const toGeometry = (mesh: FoliageMesh): BufferGeometry => {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(mesh.position, 3));
  geometry.setAttribute('aPivot', new BufferAttribute(mesh.pivot, 3));
  geometry.setAttribute('aNormal', new BufferAttribute(mesh.normal, 4, true));
  geometry.setAttribute('uv', new BufferAttribute(mesh.uv, 2));
  geometry.setAttribute('aData', new BufferAttribute(mesh.data, 4, true));
  geometry.setIndex(new BufferAttribute(new Uint16Array(mesh.index), 1));

  return geometry;
};

const impostorSize = ({ position, pivot, data, index, levels }: FoliageMesh, spread: number): Vector2 => {
  const size = new Vector2(0.1, 0.1);

  for (let k = 0; k < levels[IMPOSTOR_LEVEL]; k++) {
    const at = index[k] * 3;
    const grow = data[index[k] * 4 + 3] > 127 ? spread : 1;
    const [x, y, z] = [0, 1, 2].map((axis) => pivot[at + axis] + (position[at + axis] - pivot[at + axis]) * grow);
    size.x = Math.max(size.x, Math.hypot(x, z));
    size.y = Math.max(size.y, y);
  }

  return size.multiplyScalar(1.02);
};

const quadGeometry = (): BufferGeometry => {
  const quad = new BufferGeometry();
  quad.setAttribute('position', new BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, -1, 0.5, 0, 1, 0.5, 0, -1, 1, 0, 1, 1, 0]), 3));
  quad.setIndex([0, 1, 2, 2, 1, 3, 2, 3, 4, 4, 3, 5]);

  return quad;
};

export class Flora implements MirrorStage {
  readonly group = new Group();
  readonly textures: Texture[] = [];
  readonly grass: Grass;
  sight = 600;
  origin: Origin = { x: 0, z: 0 };

  private readonly batches: Batch[][] = [];
  private readonly rocks: Batch[][] = [];
  private readonly bounds: { middle: number; radius: number }[] = [];
  private readonly rockBounds: number[] = [];
  private readonly limits: number[][] = [];
  private readonly rockLimits = [ROCK_COARSE, 3.4];
  private readonly stands = new Map<string, Stand>();
  private readonly woods = new Map<string, Wood>();
  readonly shadows = new Scene();

  private readonly castPlants: Batch[] = [];
  private readonly castRocks: Batch[] = [];
  private readonly near = new Group();
  private readonly behind = new Group();
  private readonly behindPlants: Batch[] = [];
  private readonly behindRocks: Batch[] = [];
  private drawn: Batch[] = [];
  private mirrored: Batch[] = [];
  private cast: Batch[] = [];
  private readonly view = new ViewVolume();
  private readonly rear = new ViewVolume();
  private readonly lit = new ViewVolume();
  private readonly quad = quadGeometry();
  private readonly fade = new Vector4(70, 78, 1100, 0);
  private readonly lastPosition = new Vector3(Infinity, 0, 0);
  private readonly lastTurn = new Quaternion();
  private impostor!: ShaderMaterial;
  private ranges = RANGES[Quality.High];
  private reach = 0;
  private clock = 0;
  private born = 1;
  private lastFrame = -1;
  private unchanged = 0;
  private dirty = true;
  private fading = false;

  private constructor(spray: Texture) {
    this.grass = new Grass({ spray });
    this.behind.visible = false;
    this.group.add(this.grass.group, this.near, this.behind);
  }

  static async load(stream: WorldStream, quality: Quality, base = './'): Promise<Flora> {
    const folder = `${base}textures/veg/`;
    const load = (name: string, color: boolean, repeat = false): Promise<Texture> => loadImageTexture(`${folder}${name}.webp`, color, repeat);
    const atlas = 2048;
    const portraits = 3072;
    const parts = 4;
    const models = Promise.all(
      Array.from({ length: parts }, (_, part) => {
        const params: ModelParams = { part, parts, from: 0, to: 1 };

        return stream.run<ModelData>('plantModels', params, 1000);
      }),
    );

    const [spray, sprayData, impostor, impostorData, bark0, bark1, barkNormal0, barkNormal1, rockColor, rockNormal, rockModel, built] = await Promise.all([
      loadAtlas(`${folder}spray-color.webp`, `${folder}spray-data.webp`, atlas, SPRAY_COLUMNS, SPRAY_COLUMNS),
      load('spray-data', false),
      loadAtlas(`${folder}impostor-color.webp`, `${folder}impostor-data.webp`, portraits, IMPOSTOR_COLUMNS, IMPOSTOR_ROWS),
      load('impostor-data', false),
      load('bark-0', true, true),
      load('bark-1', true, true),
      load('bark-normal-0', false, true),
      load('bark-normal-1', false, true),
      loadTextureArray([0, 1, 2].map((i) => `${folder}rock-color-${i}.webp`), 1024, true),
      loadTextureArray([0, 1, 2].map((i) => `${folder}rock-normal-${i}.webp`), 1024, false),
      fetchModel(`${base}models/veg-rocks.glb`).then((data) => new GLTFLoader().parseAsync(data, '')),
      models,
    ]);

    const flora = new Flora(spray);
    flora.textures.push(spray, sprayData, impostor, impostorData, bark0, bark1, barkNormal0, barkNormal1, rockColor, rockNormal);
    const meshes: FoliageMesh[] = [];

    for (const { kind, mesh } of built.flatMap((part) => part.plants)) {
      meshes[kind] = mesh;
    }

    flora.buildPlants(meshes, [
      { spray, sprayData, bark: bark0, barkNormal: barkNormal0 },
      { spray, sprayData, bark: bark1, barkNormal: barkNormal1 },
    ]);
    flora.buildImpostors(meshes, impostor, impostorData);
    flora.buildRocks(rockModel.scene, built.flatMap((part) => part.cliffs), createRockMaterial(rockColor, rockNormal));
    flora.drawn = [...flora.batches, ...flora.rocks].flat();
    flora.mirrored = [...flora.behindPlants, ...flora.behindRocks];
    flora.cast = [...flora.castPlants, ...flora.castRocks];
    flora.setQuality(quality, 1, 8, 1000);

    return flora;
  }

  get density(): number {
    return this.ranges.density;
  }

  setQuality(quality: Quality, viewDistance: number, anisotropy: number, reach: number, detail = 1): void {
    const { steps, ...rest } = RANGES[quality];
    this.ranges = { ...rest, steps: steps.map((step, level) => (level === steps.length - 1 ? step * detail : step)) };
    this.fade.z = reach;
    this.grass.setQuality(quality, viewDistance);
    applyAnisotropy(this.textures, anisotropy);
    this.measure();
    this.dirty = true;
  }

  private measure(): void {
    const { steps, shrub, loose, rocks } = this.ranges;
    this.reach = Math.max(steps[2] * 1.5, loose * 1.2, 160);
    this.fade.x = steps[2] * 0.8;
    this.fade.y = steps[2];
    this.rockLimits[1] = rocks;

    SPECIES.forEach((_, kind) => {
      const tree = kind < TREE_COUNT;
      const size = tree ? TREE_REACH : SHRUB_REACH;
      const near = tree ? 1 : shrub;
      this.limits[kind] = steps.map((step, level) => {
        const range = level === steps.length - 1 && kind >= IMPOSTOR_COUNT ? loose : step * near;

        return (size * NOMINAL_FOCAL) / range;
      });
    });
  }

  setViewport(_width: number, height: number): void {
    viewHeight.value = Math.max(1, height);
    this.dirty = true;
  }

  private buildPlants(meshes: FoliageMesh[], textures: PlantTextures[]): void {
    meshes.forEach((mesh, kind) => {
      this.bounds[kind] = { middle: mesh.height / 2, radius: Math.hypot(mesh.height / 2, mesh.radius) + 0.4 };
      const look = LOOKS[kind];
      const mossy = kind === Plant.Log || kind === Plant.Stump ? 1 : 0;
      const lying = kind === Plant.Log ? 2.7 : 0;
      const material = createPlantMaterial(textures[isConifer(kind) ? 1 : 0], new Vector3(...look.low), new Vector3(...look.high), look.supple, mossy, lying);
      const whole = toGeometry(mesh);
      this.castPlants[kind] = new Batch(whole, shadowOf(material, true), 32, mesh.levels[CAST_LEVEL]);
      this.shadows.add(this.castPlants[kind].mesh);
      this.behindPlants[kind] = new Batch(whole, material, 16, mesh.levels[MIRROR_LEVEL]);
      this.behind.add(this.behindPlants[kind].mesh);
      this.batches[kind] = LEVELS.map((_, level) => {
        const batch = new Batch(whole, material, 128, mesh.levels[level]);
        batch.mesh.renderOrder = level - 6;
        this.near.add(batch.mesh);

        return batch;
      });
    });
  }

  private buildImpostors(meshes: FoliageMesh[], atlas: Texture, data: Texture): void {
    const kinds = meshes.slice(0, IMPOSTOR_COUNT);
    const sizes = kinds.map((mesh, kind) => impostorSize(mesh, SPREADS[kind][IMPOSTOR_LEVEL]));
    const low = kinds.map((_, kind) => new Vector3(...LOOKS[kind].low));
    const high = kinds.map((_, kind) => new Vector3(...LOOKS[kind].high));
    this.impostor = createImpostorMaterial(atlas, data, sizes, low, high, this.fade);
  }

  private buildRocks(scene: Group, cliffs: CliffMesh[], material: ShaderMaterial): void {
    scene.updateMatrixWorld(true);

    const add = (sources: BufferGeometry[], layer: number, capacity: number): void => {
      const [whole] = sources;
      whole.computeBoundingSphere();
      const ball = whole.boundingSphere as Sphere;
      this.rockBounds.push(ball.center.length() + ball.radius);
      const shapes = sources.map((source) => {
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', source.getAttribute('position'));
        geometry.setAttribute('normal', source.getAttribute('normal'));
        geometry.setAttribute('uv', source.getAttribute('uv'));
        geometry.setAttribute('aLayer', new BufferAttribute(new Float32Array(source.getAttribute('position').count).fill(layer), 1));
        geometry.setIndex(source.getIndex());

        return geometry;
      });
      this.rocks.push(
        shapes.map((shape) => {
          const batch = new Batch(shape, material, capacity);
          batch.mesh.renderOrder = -2;
          this.near.add(batch.mesh);

          return batch;
        }),
      );
      const coarse = shapes[shapes.length - 1];
      const cast = new Batch(coarse, shadowOf(material, false), 32);
      this.castRocks.push(cast);
      this.shadows.add(cast.mesh);
      const seen = new Batch(coarse, material, 16);
      this.behindRocks.push(seen);
      this.behind.add(seen.mesh);
    };

    for (const shape of ROCK_SHAPES) {
      const name = `rock${String(shape).padStart(2, '0')}_`;
      const found: Mesh[] = [];

      scene.traverse((node) => {
        const mesh = node as Mesh;
        if (mesh.isMesh && mesh.name.startsWith(name)) found[Number(mesh.name.at(-1))] = mesh;
      });

      if (!found[0] || !found[1]) throw new Error('바위 모형을 찾지 못했습니다.');

      add([found[0].geometry, found[1].geometry], Number(found[0].name.split('_l')[1][0]), 128);
    }

    for (const cliff of cliffs) {
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(cliff.position, 3));
      geometry.setAttribute('normal', new BufferAttribute(cliff.normal, 3));
      geometry.setAttribute('uv', new BufferAttribute(cliff.uv, 2));
      geometry.setIndex(new BufferAttribute(cliff.index, 1));
      add([geometry, geometry], 2, 32);
    }
  }

  private forest({ kinds, data }: Placed, originX: number, originZ: number, fresh: boolean): Forest | null {
    const slots = new Int32Array(kinds.length).fill(-1);
    let count = 0;

    kinds.forEach((kind, i) => {
      if (kind < IMPOSTOR_COUNT) slots[i] = count++;
    });

    if (count === 0) return null;

    const geometry = shareGeometry(this.quad, Infinity);
    const kindData = new Float32Array(count);
    const place = new Float32Array(count * 4);
    const shape = new Float32Array(count * 4);
    const shown = new InstancedBufferAttribute(new Float32Array(count).fill(1), 1);
    shown.setUsage(DynamicDrawUsage);
    let reach = 0;
    let low = Infinity;
    let high = -Infinity;
    let tall = 0;

    slots.forEach((at, i) => {
      if (at < 0) return;

      const from = i * PLACE_STRIDE;
      kindData[at] = kinds[i];
      place.set(data.subarray(from, from + 4), at * 4);
      shape.set(data.subarray(from + 4, from + 8), at * 4);
      reach = Math.max(reach, Math.hypot(data[from], data[from + 2]));
      tall = Math.max(tall, this.bounds[kinds[i]].middle * 2 * data[from + 4]);
      low = Math.min(low, data[from + 1]);
      high = Math.max(high, data[from + 1]);
    });

    geometry.setAttribute('iKind', new InstancedBufferAttribute(kindData, 1));
    geometry.setAttribute('iPlace', new InstancedBufferAttribute(place, 4));
    geometry.setAttribute('iShape', new InstancedBufferAttribute(shape, 4));
    geometry.setAttribute('iShown', shown);
    geometry.instanceCount = count;
    geometry.boundingSphere = new Sphere(new Vector3(0, (low + high) / 2 + 8, 0), Math.hypot(reach, (high - low) / 2) + 22);

    const mesh = new Mesh(geometry, this.impostor);
    const since = fresh ? -Infinity : this.clock;
    mesh.position.set(originX - this.origin.x, 0, originZ - this.origin.z);
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    mesh.updateMatrixWorld(true);
    mesh.onBeforeRender = (): void => {
      const born = Math.min(1, (this.clock - since) / ARRIVAL);
      if (born === this.born) return;

      this.born = born;
      this.impostor.uniforms.uBorn.value = born;
      this.impostor.uniformsNeedUpdate = true;
    };
    this.group.add(mesh);

    return { mesh, slots, shown, tall };
  }

  addStand(key: string, originX: number, originZ: number, plants: Placed, rocks: Placed, fresh: boolean): void {
    this.stands.set(key, {
      x: originX,
      z: originZ,
      ...this.extent(plants, rocks),
      plants: new Crowd(plants, HIDDEN),
      rocks: new Crowd(rocks, ROCK_HIDDEN),
      forest: this.forest(plants, originX, originZ, fresh),
      near: false,
      fresh,
    });
    this.dirty = true;
  }

  private extent(...lists: Placed[]): Pick<Stand, 'reach' | 'middle' | 'span'> {
    let reach = 0;
    let low = Infinity;
    let high = -Infinity;

    for (const { kinds, data } of lists) {
      for (let i = 0; i < kinds.length; i++) {
        const from = i * PLACE_STRIDE;
        reach = Math.max(reach, Math.hypot(data[from], data[from + 2]));
        low = Math.min(low, data[from + 1]);
        high = Math.max(high, data[from + 1]);
      }
    }

    const middle = low > high ? 0 : (low + high) / 2;

    return { reach, middle, span: Math.hypot(reach, high - middle) + TALLEST };
  }

  removeStand(key: string): void {
    const stand = this.stands.get(key);
    if (!stand) return;

    if (stand.forest) this.release(stand.forest.mesh);
    this.stands.delete(key);
    this.dirty = true;
  }

  addWood(key: string, originX: number, originZ: number, trees: Placed, fresh: boolean): void {
    const forest = this.forest(trees, originX, originZ, fresh);
    if (forest) this.woods.set(key, { x: originX, z: originZ, mesh: forest.mesh });
  }

  removeWood(key: string): void {
    const wood = this.woods.get(key);
    if (!wood) return;

    this.release(wood.mesh);
    this.woods.delete(key);
  }

  private release(mesh: Mesh<InstancedBufferGeometry>): void {
    this.group.remove(mesh);
    releaseInstances(mesh.geometry);
  }

  clear(): void {
    for (const key of [...this.stands.keys()]) {
      this.removeStand(key);
    }

    for (const key of [...this.woods.keys()]) {
      this.removeWood(key);
    }

    this.dirty = true;
  }

  shift(dx: number, dz: number): void {
    const moved = [...[...this.stands.values()].flatMap(({ forest }) => (forest ? [forest.mesh] : [])), ...[...this.woods.values()].map((wood) => wood.mesh)];

    for (const mesh of moved) {
      mesh.position.x += dx;
      mesh.position.z += dz;
      mesh.updateMatrix();
      mesh.updateMatrixWorld(true);
    }

    this.lastPosition.x += dx;
    this.lastPosition.z += dz;
    this.dirty = true;
  }

  enter(camera: PerspectiveCamera): void {
    this.rear.aim(camera);
    this.impostor.uniforms.uMirror.value = MIRROR_NEAR;
    softEdges.value = 0;
    this.gatherBehind();
    this.behind.visible = true;
    this.near.visible = false;
    this.grass.group.visible = false;
  }

  leave(): void {
    this.impostor.uniforms.uMirror.value = 0;
    softEdges.value = this.unchanged > STILL_FRAMES ? 0 : 1;
    this.behind.visible = false;
    this.near.visible = true;
    this.grass.group.visible = true;
  }

  private gatherBehind(): void {
    const { eye } = this.rear;

    for (const stand of this.stands.values()) {
      const x = stand.x - this.origin.x;
      const z = stand.z - this.origin.z;
      if (Math.hypot(x - eye.x, z - eye.z) > MIRROR_BOULDERS + stand.reach) continue;

      this.gatherMirroredPlants(stand.plants.placed, x, z);
      this.gatherMirroredRocks(stand.rocks.placed, x, z);
    }

    for (const batch of this.mirrored) {
      batch.flush();
    }
  }

  private gatherMirroredPlants({ kinds, data }: Placed, x: number, z: number): void {
    const { eye } = this.rear;

    for (let i = 0; i < kinds.length; i++) {
      const kind = kinds[i];
      const from = i * PLACE_STRIDE;
      const range = Math.hypot(data[from] + x - eye.x, data[from + 2] + z - eye.z);
      const left = kind < IMPOSTOR_COUNT ? 1 - smoothstep(MIRROR_NEAR, MIRROR_NEAR + MIRROR_BLEND, range) : 1 - smoothstep(MIRROR_ROCKS * MIRROR_EASE, MIRROR_ROCKS, range);
      if (left <= 0 || !this.holds(this.rear, kind, data, from, x, z)) continue;

      this.behindPlants[kind].push(data, from, x, z, left, SPREADS[kind][MIRROR_LEVEL]);
    }
  }

  private gatherMirroredRocks({ kinds, data }: Placed, x: number, z: number): void {
    const { eye } = this.rear;

    for (let i = 0; i < kinds.length; i++) {
      const from = i * PLACE_STRIDE;
      const size = this.rockBounds[kinds[i]] * data[from + 4];
      const range = Math.hypot(data[from] + x - eye.x, data[from + 2] + z - eye.z);
      const reach = Math.min(MIRROR_BOULDERS, Math.max(MIRROR_ROCKS, size * MIRROR_SPAN));
      const left = 1 - smoothstep(reach * MIRROR_EASE, reach, range);
      if (left <= 0 || !this.rear.seesBall(data[from] + x, data[from + 1], data[from + 2] + z, size)) continue;

      this.behindRocks[kinds[i]].push(data, from, x, z, left, 1);
    }
  }

  private holds(view: ViewVolume, kind: number, data: Float32Array, from: number, x: number, z: number): boolean {
    const { middle, radius } = this.bounds[kind];
    const scale = data[from + 4];

    return view.seesBall(data[from] + x, data[from + 1] + middle * scale, data[from + 2] + z, radius * scale + SWAY);
  }

  update(camera: PerspectiveCamera, state: RideState, wooded: boolean, dt: number): void {
    this.clock += dt;
    this.unchanged = this.lastFrame === frameIndex.value ? this.unchanged + 1 : 0;
    this.lastFrame = frameIndex.value;
    softEdges.value = this.unchanged > STILL_FRAMES ? 0 : 1;
    this.view.aim(camera);
    this.layGrass(camera, state, dt);
    this.grass.update(this.view, this.origin.x, this.origin.z, wooded);
    const moved = this.lastPosition.distanceTo(camera.position);

    if (!this.dirty && !this.fading && moved < 0.6 && this.lastTurn.angleTo(camera.quaternion) < TURN_SLACK) return;

    this.dirty = false;
    this.fading = false;
    this.lastPosition.copy(camera.position);
    this.lastTurn.copy(camera.quaternion);
    this.gather(camera, dt / fadeSeconds(state.speed), moved > LEAP);
  }

  private layGrass(camera: PerspectiveCamera, state: RideState, dt: number): void {
    const { body, head } = this.grass;
    const riding = state.mode === RideMode.Riding;
    const { x, y, z } = riding ? state.position : state.crash.joints[RagdollJoint.Pelvis];
    const reach = riding ? 0 : damp(head.value.w, HELMET_REST, LAY_RATE, dt);
    body.value.set(x, y, z, 1);
    head.value.set(camera.position.x, camera.position.y, camera.position.z, reach);
  }

  private gather(camera: PerspectiveCamera, step: number, leapt: boolean): void {
    const eye = camera.position;
    const focal = camera.projectionMatrix.elements[5] * Math.min(1440, Math.max(1080, viewHeight.value)) * 0.5;

    for (const stand of this.stands.values()) {
      const x = stand.x - this.origin.x;
      const z = stand.z - this.origin.z;
      const away = Math.hypot(x - eye.x, z - eye.z);
      if (stand.forest) stand.forest.mesh.visible = away < Math.min(this.sight + 50, (stand.forest.tall * focal) / LEAST_PIXELS) + stand.reach;

      if (away > this.reach + stand.reach) {
        if (stand.near) this.retire(stand);
        continue;
      }

      const instant = leapt || stand.fresh;
      stand.near = true;
      stand.fresh = false;
      this.gatherPlants(stand, x, z, eye, focal, instant, step);
      this.gatherRocks(stand, x, z, eye, focal, instant, step);
    }

    for (const wood of this.woods.values()) {
      wood.mesh.visible = Math.hypot(wood.x - this.origin.x - eye.x, wood.z - this.origin.z - eye.z) < this.sight + 900;
    }

    for (const batch of this.drawn) {
      batch.flush();
    }
  }

  gatherShadows(camera: OrthographicCamera): void {
    const { lit } = this;
    lit.aim(camera);

    for (const { x, z, middle, span, plants, rocks } of this.stands.values()) {
      const ox = x - this.origin.x;
      const oz = z - this.origin.z;
      if (!lit.seesBall(ox, middle, oz, span)) continue;

      for (let i = 0; i < plants.placed.kinds.length; i++) {
        const from = i * PLACE_STRIDE;
        const { data, kinds } = plants.placed;
        if (this.holds(lit, kinds[i], data, from, ox, oz)) this.castPlants[kinds[i]].push(data, from, ox, oz, 1, SPREADS[kinds[i]][CAST_LEVEL]);
      }

      for (let i = 0; i < rocks.placed.kinds.length; i++) {
        const from = i * PLACE_STRIDE;
        const { data, kinds } = rocks.placed;
        const scale = data[from + 4];
        if (scale > CAST_LEAST && lit.seesBall(data[from] + ox, data[from + 1], data[from + 2] + oz, this.rockBounds[kinds[i]] * scale)) this.castRocks[kinds[i]].push(data, from, ox, oz, 1, 1);
      }
    }

    for (const batch of this.cast) {
      batch.flush();
    }
  }

  private retire(stand: Stand): void {
    stand.near = false;
    stand.plants.level.fill(HIDDEN);
    stand.plants.mix.fill(1);
    stand.rocks.level.fill(ROCK_HIDDEN);
    stand.rocks.mix.fill(1);
    if (!stand.forest) return;

    const { shown } = stand.forest;
    (shown.array as Float32Array).fill(1);
    touch(shown, 0, shown.count - 1);
  }

  private gatherPlants(stand: Stand, x: number, z: number, eye: Vector3, focal: number, instant: boolean, step: number): void {
    const { plants, forest } = stand;
    const { kinds, data } = plants.placed;
    let first = Infinity;
    let last = -1;

    for (let i = 0; i < kinds.length; i++) {
      const kind = kinds[i];
      const from = i * PLACE_STRIDE;
      const scale = data[from + 4];
      const { middle, radius } = this.bounds[kind];
      const range = Math.max(0.5, Math.hypot(data[from] + x - eye.x, data[from + 1] + 1.2 - eye.y, data[from + 2] + z - eye.z));
      const wanted = plants.pick(i, ((radius - 0.4) * scale * focal) / range, this.limits[kind]);
      const seen = this.view.seesBall(data[from] + x, data[from + 1] + middle * scale, data[from + 2] + z, radius * scale + 0.8 + range * TURN_SLACK);
      const thinning = plants.level[i] < HIDDEN && plants.before[i] < HIDDEN;
      const changed = instant || !seen ? plants.settle(i, wanted) : plants.advance(i, wanted, thinning ? step * 0.5 : step);
      const mixing = plants.mix[i] < 1;
      const slot = forest ? forest.slots[i] : -1;
      this.fading ||= mixing;

      if (changed && slot >= 0) {
        forest!.shown.array[slot] = plants.shown(i, HIDDEN);
        first = Math.min(first, slot);
        last = Math.max(last, slot);
      }

      if (!seen) continue;

      const level = plants.level[i];
      const before = plants.before[i];

      if (mixing && level < HIDDEN && before < HIDDEN) {
        const fine = Math.min(level, before);
        const coarse = Math.max(level, before);
        const rest = level === fine ? plants.mix[i] : 1 - plants.mix[i];
        this.batches[kind][fine].push(data, from, x, z, 1, lerp(SPREADS[kind][coarse], SPREADS[kind][fine], rest), LEVELS[coarse], rest);
        continue;
      }

      if (level < HIDDEN) this.batches[kind][level].push(data, from, x, z, mixing ? plants.mix[i] : 1, SPREADS[kind][level]);
      if (mixing && before < HIDDEN) this.batches[kind][before].push(data, from, x, z, -plants.mix[i], SPREADS[kind][before]);
    }

    if (last >= 0 && forest) touch(forest.shown, first, last);
  }

  private gatherRocks(stand: Stand, x: number, z: number, eye: Vector3, focal: number, instant: boolean, step: number): void {
    const { rocks } = stand;
    const { kinds, data } = rocks.placed;

    for (let i = 0; i < kinds.length; i++) {
      const kind = kinds[i];
      const from = i * PLACE_STRIDE;
      const reach = this.rockBounds[kind] * data[from + 4];
      const range = Math.max(0.5, Math.hypot(data[from] + x - eye.x, data[from + 1] - eye.y, data[from + 2] + z - eye.z));
      const wanted = rocks.pick(i, (reach * focal) / range, this.rockLimits);
      const seen = this.view.seesBall(data[from] + x, data[from + 1], data[from + 2] + z, reach + 0.8 + range * TURN_SLACK);

      if (instant || !seen) {
        rocks.settle(i, wanted);
      } else {
        rocks.advance(i, wanted, step);
      }

      if (!seen) continue;

      const mixing = rocks.mix[i] < 1;
      const level = rocks.level[i];
      const before = rocks.before[i];
      this.fading ||= mixing;
      if (level < ROCK_HIDDEN) this.rocks[kind][level].push(data, from, x, z, mixing ? rocks.mix[i] : 1, 1);
      if (mixing && before < ROCK_HIDDEN) this.rocks[kind][before].push(data, from, x, z, -rocks.mix[i], 1);
    }
  }
}
