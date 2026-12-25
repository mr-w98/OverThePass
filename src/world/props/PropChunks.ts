import { BufferAttribute, BufferGeometry, Group, Matrix4, Mesh, type Texture, type Vector3, Vector4 } from 'three';
import type { Obstacle } from '../../core/types';
import { MODEL_INDEX, type ModelName } from './models';
import type { Route } from '../../road/route';
import type { Breakage } from './Breakage';
import type { PropField } from './PropField';
import type { PropKit } from './PropKit';
import type { ChunkMaterials } from './chunkMaterials';
import type { PropChunkData } from './propJobs';
import { SPAN_STRIDE, layWire } from './wireBuilder';

interface WireSet {
  mesh: Mesh;
  spans: Float32Array;
}

export interface StandingProp {
  id: number;
  s: number;
  d: number;
}

interface FallingWire {
  wires: WireSet;
  span: number;
  height: number;
  top: number;
  floor: number;
  time: number;
}

export interface PropChunk {
  originX: number;
  originY: number;
  originZ: number;
  slots: Int32Array;
  models: Uint8Array;
  places: Float32Array;
  extra: number[];
  ids: number[];
  obstacles: readonly Obstacle[];
  meshes: Mesh[];
  wires: WireSet | null;
}

const WIRE_FALL = 0.55;

const geometryOf = (attributes: Record<string, [Float32Array, number]>, index: Uint32Array): BufferGeometry => {
  const geometry = new BufferGeometry();

  for (const [name, [array, size]] of Object.entries(attributes)) {
    geometry.setAttribute(name, new BufferAttribute(array, size));
  }

  geometry.setIndex(new BufferAttribute(index, 1));
  geometry.computeBoundingSphere();

  return geometry;
};

export class PropChunks {
  readonly group = new Group();
  readonly textures: readonly Texture[];
  onObstacles?: (key: string, list: readonly Obstacle[] | null) => void;

  protected settled = false;
  protected readonly field: PropField;
  protected readonly materials: ChunkMaterials;
  protected readonly breakage: Breakage;
  private readonly chunks = new Map<number, PropChunk>();
  private readonly owners = new Map<number, { chunk: PropChunk; at: number }>();
  private readonly matrix = new Matrix4();
  private readonly look = new Vector4();
  private falling: FallingWire[] = [];

  constructor(
    protected readonly course: Route,
    protected readonly kit: PropKit,
  ) {
    this.field = kit.field;
    this.materials = kit.materials;
    this.breakage = kit.breakage;
    this.textures = kit.textures;
  }

  enter(): void {
    this.group.add(this.field.mesh);
    this.breakage.travel(this.course);
  }

  samples(): Mesh[] {
    const { shade, wires, nets } = this.materials;
    const corner = (size: number): [Float32Array, number] => [new Float32Array(size * 3), size];
    const order = new Uint32Array([0, 1, 2]);

    return [
      new Mesh(geometryOf({ position: corner(3), aShade: corner(1) }, order), shade),
      new Mesh(geometryOf({ position: corner(3), aNext: corner(3), aWire: corner(4) }, order), wires),
      new Mesh(geometryOf({ position: corner(3), uv: corner(2) }, order), nets),
    ];
  }

  setViewport(width: number, height: number): void {
    this.materials.viewport.set(width, height);
    this.kit.height = height;
  }

  attach(index: number, data: PropChunkData): void {
    const { course, field, matrix, look } = this;
    const count = data.models.length;
    const x = data.originX - course.origin.x;
    const y = data.originY;
    const z = data.originZ - course.origin.z;
    const chunk: PropChunk = { originX: data.originX, originY: y, originZ: data.originZ, slots: new Int32Array(count), models: data.models, places: data.places, extra: [], ids: [], obstacles: data.obstacles, meshes: [], wires: null };

    for (let i = 0; i < count; i++) {
      const p = data.poses.subarray(i * 12, i * 12 + 12);
      matrix.set(p[0], p[3], p[6], p[9] + x, p[1], p[4], p[7], p[10] + y, p[2], p[5], p[8], p[11] + z, 0, 0, 0, 1);
      chunk.slots[i] = field.add(data.models[i], matrix, look.fromArray(data.looks, i * 4), this.settled);

      if (data.ids[i] > 0) {
        chunk.ids.push(data.ids[i]);
        this.owners.set(data.ids[i], { chunk, at: i });
      }
    }

    if (data.shade) {
      const { position, shade, index: order } = data.shade;
      this.show(chunk, new Mesh(geometryOf({ position: [position, 3], aShade: [shade, 1] }, order), this.materials.shade), 1);
    }

    if (data.wires) {
      const { position, next, wire, index: order, spans } = data.wires;
      const mesh = new Mesh(geometryOf({ position: [position, 3], aNext: [next, 3], aWire: [wire, 4] }, order), this.materials.wires);
      chunk.wires = { mesh, spans };
      this.show(chunk, mesh, 6);
    }

    if (data.nets) {
      const { position, uv, index: order } = data.nets;
      this.show(chunk, new Mesh(geometryOf({ position: [position, 3], uv: [uv, 2] }, order), this.materials.nets), 5);
    }

    this.furnish(chunk, data);
    this.chunks.set(index, chunk);
    this.onObstacles?.(`props:${index}`, data.obstacles);
  }

  protected furnish(_chunk: PropChunk, _data: PropChunkData): void {
    return;
  }

  protected show(chunk: PropChunk, mesh: Mesh, order: number): void {
    mesh.renderOrder = order;
    mesh.matrixAutoUpdate = false;
    this.settle(chunk, mesh);
    chunk.meshes.push(mesh);
    this.group.add(mesh);
  }

  private settle(chunk: PropChunk, mesh: Mesh): void {
    const { origin } = this.course;
    mesh.position.set(chunk.originX - origin.x, chunk.originY, chunk.originZ - origin.z);
    mesh.updateMatrix();
  }

  detach(index: number): void {
    const chunk = this.chunks.get(index);

    if (!chunk) return;

    for (const slot of [...chunk.slots, ...chunk.extra]) {
      this.breakage.forget(slot);
      this.field.remove(slot);
    }

    for (const id of chunk.ids) {
      this.owners.delete(id);
    }

    for (const mesh of chunk.meshes) {
      this.group.remove(mesh);
      mesh.geometry.dispose();
    }

    this.falling = this.falling.filter(({ wires }) => wires !== chunk.wires);
    this.chunks.delete(index);
    this.onObstacles?.(`props:${index}`, null);
  }

  standing(model: ModelName, s: number, side: number, reach: number): StandingProp | null {
    const wanted = MODEL_INDEX[model];
    let nearest: StandingProp | null = null;

    for (const { obstacles } of this.chunks.values()) {
      for (const { id = 0, s: at, d } of obstacles) {
        if (at < s || at > s + reach || d * side <= 0 || (nearest && nearest.s <= at)) continue;

        const owner = this.owners.get(id);
        if (owner && owner.chunk.models[owner.at] === wanted) nearest = { id, s: at, d };
      }
    }

    return nearest;
  }

  uproot(id: number): void {
    const owner = this.owners.get(id);
    if (!owner) return;

    this.owners.delete(id);
    const { chunk, at } = owner;
    this.field.hide(chunk.slots[at]);
  }

  breakProp(id: number, velocity: Vector3, _time: number): void {
    const owner = this.owners.get(id);

    if (!owner) return;

    this.owners.delete(id);
    const { chunk, at } = owner;
    this.dropWires(this.field.getMatrix(chunk.slots[at], this.matrix), chunk.places[at]);
    chunk.extra.push(this.breakage.break(chunk.slots[at], chunk.models[at], chunk.places[at], velocity));
  }

  private dropWires(post: Matrix4, s: number): void {
    const { origin } = this.course;
    const [x, z] = [post.elements[12] + origin.x, post.elements[14] + origin.z];

    for (const { wires, originX, originY, originZ } of this.chunks.values()) {
      if (!wires) continue;

      const { spans } = wires;

      for (let at = 0; at < spans.length; at += SPAN_STRIDE) {
        for (const end of [at, at + 3]) {
          const endX = spans[end] + originX;
          const endZ = spans[end + 2] + originZ;
          if (Math.hypot(endX - x, endZ - z) > 0.5) continue;

          const floor = this.course.groundHeight(endX - origin.x, endZ - origin.z, s) - originY + 0.03;
          this.falling.push({ wires, span: at / SPAN_STRIDE, height: end + 1, top: spans[end + 1], floor, time: 0 });
        }
      }
    }
  }

  protected lowerWires(dt: number): void {
    if (this.falling.length === 0) return;

    for (const wire of this.falling) {
      const { mesh, spans } = wire.wires;
      const { position, aNext } = mesh.geometry.attributes as Record<string, BufferAttribute>;
      wire.time = Math.min(WIRE_FALL, wire.time + dt);
      const down = (wire.time / WIRE_FALL) ** 2;
      spans[wire.height] = wire.top + (wire.floor - wire.top) * down;
      layWire(spans, wire.span, position.array as Float32Array, aNext.array as Float32Array);
      position.needsUpdate = true;
      aNext.needsUpdate = true;
    }

    this.falling = this.falling.filter((wire) => wire.time < WIRE_FALL);
  }

  shift(dx: number, dy: number, dz: number): void {
    this.field.shift(dx, dy, dz);
    this.breakage.shift(dx, dy, dz);

    for (const chunk of this.chunks.values()) {
      for (const mesh of chunk.meshes) {
        this.settle(chunk, mesh);
      }
    }
  }

  protected settleBreakage(): void {
    this.falling = [];
    this.breakage.clear();
  }

  empty(): void {
    this.settleBreakage();

    for (const index of [...this.chunks.keys()]) {
      this.detach(index);
    }
  }
}
