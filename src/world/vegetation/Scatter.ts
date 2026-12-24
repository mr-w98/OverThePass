import { type BufferGeometry, Matrix4, type Mesh, type OrthographicCamera, type PerspectiveCamera, type ShaderMaterial } from 'three';
import { InstancePool, type Stream } from './InstancePool';

const WRAP = 32768;
const TILE: readonly Stream[] = [{ name: 'iTile', width: 4 }];

export class ViewVolume {
  readonly eye = { x: 0, y: 0, z: 0 };

  private readonly planes = new Float32Array(20);
  private readonly matrix = new Matrix4();

  aim(camera: PerspectiveCamera | OrthographicCamera): void {
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    this.eye.x = camera.position.x;
    this.eye.y = camera.position.y;
    this.eye.z = camera.position.z;
    const e = this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements;
    const { planes } = this;

    for (let k = 0; k < 5; k++) {
      const row = k < 4 ? k >> 1 : 2;
      const sign = k === 4 || k % 2 === 0 ? 1 : -1;
      const a = e[3] + sign * e[row];
      const b = e[7] + sign * e[4 + row];
      const c = e[11] + sign * e[8 + row];
      const length = Math.hypot(a, b, c);
      planes[k * 4] = a / length;
      planes[k * 4 + 1] = b / length;
      planes[k * 4 + 2] = c / length;
      planes[k * 4 + 3] = (e[15] + sign * e[12 + row]) / length;
    }
  }

  seesBox(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): boolean {
    const { planes } = this;

    for (let k = 0; k < 20; k += 4) {
      const a = planes[k];
      const b = planes[k + 1];
      const c = planes[k + 2];
      if (a * (a > 0 ? x1 : x0) + b * (b > 0 ? y1 : y0) + c * (c > 0 ? z1 : z0) + planes[k + 3] < 0) return false;
    }

    return true;
  }

  seesBall(x: number, y: number, z: number, radius: number): boolean {
    const { planes } = this;

    for (let k = 0; k < 20; k += 4) {
      if (planes[k] * x + planes[k + 1] * y + planes[k + 2] * z + planes[k + 3] < -radius) return false;
    }

    return true;
  }
}

export type BareTest = (x: number, z: number, reach: number) => boolean;

const CHECKED_SIZE = 4;

export interface ScatterLevel {
  size: number;
  from: number;
  geometry: BufferGeometry;
}

class TileBatch extends InstancePool {
  readonly size: number;
  readonly from: number;

  constructor(level: ScatterLevel, material: ShaderMaterial) {
    super(level.geometry, Infinity, material, TILE, 256);
    this.size = level.size;
    this.from = level.from;
  }

  push(x: number, z: number, cellX: number, cellZ: number): void {
    const at = this.claim() * 4;
    const [tiles] = this.arrays;
    tiles[at] = x;
    tiles[at + 1] = z;
    tiles[at + 2] = cellX;
    tiles[at + 3] = cellZ;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
  }
}

export class Scatter {
  readonly meshes: Mesh[];
  bare: BareTest | null = null;

  private readonly batches: TileBatch[];
  private readonly roots: [number, number][] = [];
  private readonly rootSize: number;

  constructor(
    private readonly cell: number,
    private readonly near: number,
    private readonly radius: number,
    levels: readonly ScatterLevel[],
    readonly material: ShaderMaterial,
    order: number,
  ) {
    this.batches = levels.map((level) => new TileBatch(level, material));
    this.meshes = this.batches.map((batch) => batch.mesh);
    this.rootSize = Math.max(...levels.map((level) => level.size));
    const reach = Math.ceil(radius / this.rootSize) + 1;

    for (let i = -reach; i <= reach; i++) {
      for (let j = -reach; j <= reach; j++) {
        this.roots.push([i, j]);
      }
    }

    this.roots.sort((a, b) => a[0] ** 2 + a[1] ** 2 - b[0] ** 2 - b[1] ** 2);

    for (const mesh of this.meshes) {
      mesh.renderOrder = order;
    }
  }

  select(view: ViewVolume, originX: number, originZ: number): void {
    const { rootSize } = this;
    const tileX = Math.floor((view.eye.x + originX) / rootSize);
    const tileZ = Math.floor((view.eye.z + originZ) / rootSize);

    for (const [i, j] of this.roots) {
      this.visit(view, (tileX + i) * rootSize, (tileZ + j) * rootSize, rootSize, originX, originZ);
    }

    for (const batch of this.batches) {
      batch.flush();
    }
  }

  rest(): void {
    for (const { mesh } of this.batches) {
      mesh.visible = false;
    }
  }

  private visit(view: ViewVolume, left: number, back: number, size: number, originX: number, originZ: number): void {
    const { eye } = view;
    const x = left - originX;
    const z = back - originZ;
    const dx = Math.max(x - eye.x, 0, eye.x - x - size);
    const dz = Math.max(z - eye.z, 0, eye.z - z - size);
    const nearest = Math.hypot(dx, dz);
    const farthest = nearest + size * 1.42;
    if (nearest > this.radius || farthest < this.near) return;

    const tall = 5 + farthest * 0.8;
    if (!view.seesBox(x - 0.4, eye.y - tall, z - 0.4, x + size + 0.4, eye.y + tall, z + size + 0.4)) return;

    let chosen: TileBatch | null = null;
    let fits = false;

    for (const batch of this.batches) {
      if (batch.from > nearest) continue;

      fits = batch.size >= size;
      if (batch.size === size) chosen = batch;
    }

    if (chosen && fits) {
      if (this.bare && size <= CHECKED_SIZE && this.bare(x + size / 2, z + size / 2, size * 0.71)) return;

      chosen.push(x, z, ((Math.round(left / this.cell) % WRAP) + WRAP) % WRAP, ((Math.round(back / this.cell) % WRAP) + WRAP) % WRAP);

      return;
    }

    const half = size / 2;
    const firstX = eye.x > x + half ? 1 : 0;
    const firstZ = eye.z > z + half ? 1 : 0;

    for (let k = 0; k < 4; k++) {
      const i = (k & 1) ^ firstX;
      const j = (k >> 1) ^ firstZ;
      this.visit(view, left + i * half, back + j * half, half, originX, originZ);
    }
  }

  dispose(): void {
    for (const batch of this.batches) {
      batch.dispose();
    }

    this.material.dispose();
  }
}
