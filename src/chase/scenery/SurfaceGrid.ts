import { BufferAttribute, BufferGeometry, Sphere, Vector3 } from 'three';
import type { Course } from '../../road/course';

const BUDGET = 0.45;

export interface GridPlan {
  readonly rows: number;
  readonly columns: number;
  readonly step: number;
  readonly start: number;
  readonly extras: readonly { readonly name: string; readonly width: number }[];
  lateral(s: number, column: number): number;
  lift(s: number, d: number): number;
  fill(s: number, d: number, vertex: number, arrays: readonly Float32Array[]): void;
}

export class SurfaceGrid {
  readonly origin = new Vector3();
  geometry: BufferGeometry | null = null;

  private readonly positions: Float32Array;
  private readonly normals: Float32Array;
  private readonly arrays: Float32Array[];
  private readonly point = new Vector3();
  private readonly along = new Vector3();
  private readonly aside = new Vector3();
  private readonly normal = new Vector3();
  private readonly shiftX: number;
  private readonly shiftZ: number;
  private row = 0;
  private smoothed = 0;
  private radius = 0;
  private index: Uint16Array | null = null;

  constructor(
    private readonly course: Course,
    private readonly plan: GridPlan,
  ) {
    const count = plan.rows * plan.columns;
    this.positions = new Float32Array(count * 3);
    this.normals = new Float32Array(count * 3);
    this.arrays = plan.extras.map(({ width }) => new Float32Array(count * width));
    const middle = plan.start + ((plan.rows - 1) * plan.step) / 2;
    course.toWorld(middle, plan.lateral(middle, plan.columns >> 1), this.origin);
    this.origin.x += course.origin.x;
    this.origin.z += course.origin.z;
    this.shiftX = this.origin.x;
    this.shiftZ = this.origin.z;
  }

  advance(whole = false): boolean {
    if (this.geometry) return true;

    const until = performance.now() + BUDGET;

    while (this.row < this.plan.rows) {
      this.lay(this.row++);
      if (!whole && performance.now() > until) return false;
    }

    while (this.smoothed < this.plan.rows) {
      this.smooth(this.smoothed++);
      if (!whole && performance.now() > until) return false;
    }

    if (!whole && !this.index) {
      this.index = this.weave();

      return false;
    }

    this.geometry = this.assemble(this.index ?? this.weave());

    return true;
  }

  private lay(row: number): void {
    const { course, plan, point, positions, arrays } = this;
    const s = plan.start + row * plan.step;

    for (let column = 0; column < plan.columns; column++) {
      const vertex = row * plan.columns + column;
      const d = plan.lateral(s, column);
      course.toWorld(s, d, point);
      positions[vertex * 3] = point.x + course.origin.x - this.shiftX;
      positions[vertex * 3 + 1] = point.y + plan.lift(s, d) - this.origin.y;
      positions[vertex * 3 + 2] = point.z + course.origin.z - this.shiftZ;
      this.radius = Math.max(this.radius, Math.hypot(positions[vertex * 3], positions[vertex * 3 + 1], positions[vertex * 3 + 2]));
      plan.fill(s, d, vertex, arrays);
    }
  }

  private smooth(row: number): void {
    const { plan, positions, normals, along, aside, normal } = this;
    const { rows, columns } = plan;
    const before = Math.max(0, row - 1) * columns;
    const after = Math.min(rows - 1, row + 1) * columns;

    for (let column = 0; column < columns; column++) {
      const low = (row * columns + Math.max(0, column - 1)) * 3;
      const high = (row * columns + Math.min(columns - 1, column + 1)) * 3;
      const a = (before + column) * 3;
      const b = (after + column) * 3;
      along.set(positions[b] - positions[a], positions[b + 1] - positions[a + 1], positions[b + 2] - positions[a + 2]);
      aside.set(positions[high] - positions[low], positions[high + 1] - positions[low + 1], positions[high + 2] - positions[low + 2]);
      normal.crossVectors(along, aside).normalize();
      if (normal.y < 0) normal.negate();
      normal.toArray(normals, (row * columns + column) * 3);
    }
  }

  private weave(): Uint16Array {
    const { plan } = this;
    const { rows, columns } = plan;
    const index = new Uint16Array((rows - 1) * (columns - 1) * 6);
    const flipped = plan.lateral(plan.start, 0) > plan.lateral(plan.start, columns - 1);
    let at = 0;

    for (let row = 0; row < rows - 1; row++) {
      for (let column = 0; column < columns - 1; column++) {
        const a = row * columns + column;
        const near = flipped ? a + 1 : a + columns;
        const far = flipped ? a + columns : a + 1;
        index[at++] = a;
        index[at++] = near;
        index[at++] = far;
        index[at++] = far;
        index[at++] = near;
        index[at++] = a + columns + 1;
      }
    }

    return index;
  }

  private assemble(index: Uint16Array): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(this.positions, 3));
    geometry.setAttribute('normal', new BufferAttribute(this.normals, 3));
    this.plan.extras.forEach(({ name, width }, i) => {
      geometry.setAttribute(name, new BufferAttribute(this.arrays[i], width));
    });
    geometry.setIndex(new BufferAttribute(index, 1));
    geometry.boundingSphere = new Sphere(new Vector3(), this.radius);

    return geometry;
  }
}
