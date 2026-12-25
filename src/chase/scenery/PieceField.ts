import { BatchedMesh, type BufferGeometry, type Material, Matrix4, type Vector3, Vector4 } from 'three';
import { Piece } from './pieces';

const CAPACITY = 256;
const COARSE = 46;
const SOONER: Partial<Record<Piece, number>> = { [Piece.Boulder]: 27, [Piece.Trunk]: 34, [Piece.Drift]: 130 };
const HOLD = 1.1;

interface Model {
  ids: number[];
  radius: number;
  coarse: number;
}

export class PieceField {
  readonly mesh: BatchedMesh;

  private readonly models = new Map<Piece, Model>();
  private readonly owners: (Model | null)[] = Array.from({ length: CAPACITY }, () => null);
  private readonly level = new Uint8Array(CAPACITY);
  private readonly place = new Float32Array(CAPACITY * 3);
  private readonly matrix = new Matrix4();
  private readonly look = new Vector4(1, 1, 1, 1);
  private used = 0;

  constructor(solids: ReadonlyMap<Piece, readonly BufferGeometry[]>, material: Material) {
    let verts = 0;
    let indices = 0;

    for (const levels of solids.values()) {
      for (const geometry of levels) {
        verts += geometry.attributes.position.count;
        indices += geometry.index?.count ?? 0;
      }
    }

    this.mesh = new BatchedMesh(CAPACITY, verts, indices, material);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.sortObjects = false;

    for (const [name, levels] of solids) {
      const sphere = levels[0].boundingSphere;
      this.models.set(name, { ids: levels.map((geometry) => this.mesh.addGeometry(geometry)), radius: sphere ? sphere.center.length() + sphere.radius : 1, coarse: SOONER[name] ?? COARSE });
    }

    const probe = this.mesh.addInstance(0);
    this.mesh.setColorAt(probe, this.look);
    this.mesh.deleteInstance(probe);
  }

  add(name: Piece, matrix: Matrix4): number {
    const model = this.models.get(name) as Model;
    const slot = this.mesh.addInstance(model.ids[model.ids.length - 1]);
    this.owners[slot] = model;
    this.level[slot] = model.ids.length - 1;
    this.used = Math.max(this.used, slot + 1);
    this.setMatrix(slot, matrix);
    this.setLook(slot, 1, 1, 1, 1);

    return slot;
  }

  remove(slot: number): void {
    this.mesh.deleteInstance(slot);
    this.owners[slot] = null;
  }

  setMatrix(slot: number, matrix: Matrix4): void {
    const e = matrix.elements;
    this.place[slot * 3] = e[12];
    this.place[slot * 3 + 1] = e[13];
    this.place[slot * 3 + 2] = e[14];
    this.mesh.setMatrixAt(slot, matrix);
  }

  setLook(slot: number, r: number, g: number, b: number, shade: number): void {
    this.mesh.setColorAt(slot, this.look.set(r, g, b, shade));
  }

  show(slot: number, shown: boolean): void {
    if (this.mesh.getVisibleAt(slot) !== shown) this.mesh.setVisibleAt(slot, shown);
  }

  update(eye: Vector3): void {
    for (let slot = 0; slot < this.used; slot++) {
      const model = this.owners[slot];
      if (!model || model.ids.length < 2) continue;

      const away = Math.hypot(this.place[slot * 3] - eye.x, this.place[slot * 3 + 1] - eye.y, this.place[slot * 3 + 2] - eye.z) - model.radius;
      const level = away > (this.level[slot] === 1 ? model.coarse / HOLD : model.coarse) ? 1 : 0;
      if (level === this.level[slot]) continue;

      this.level[slot] = level;
      this.mesh.setGeometryIdAt(slot, model.ids[level]);
    }
  }

  shift(dx: number, dy: number, dz: number): void {
    for (let slot = 0; slot < this.used; slot++) {
      if (!this.owners[slot]) continue;

      this.mesh.getMatrixAt(slot, this.matrix);
      const e = this.matrix.elements;
      e[12] += dx;
      e[13] += dy;
      e[14] += dz;
      this.setMatrix(slot, this.matrix);
    }
  }
}
