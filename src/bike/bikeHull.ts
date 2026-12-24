import { type BufferAttribute, Matrix4, type Mesh, type Object3D, Vector3 } from 'three';

const CELL = 0.035;
const PAD = 0.32;
const FAR = 1e9;
const IGNORED = /^keyring|__glass$/;

const relax = (field: Float32Array, start: number, stride: number, count: number, line: Float64Array, sites: Int32Array, edges: Float64Array): void => {
  for (let i = 0; i < count; i++) {
    line[i] = field[start + i * stride];
  }

  let last = 0;
  sites[0] = 0;
  edges[0] = -FAR;
  edges[1] = FAR;

  for (let i = 1; i < count; i++) {
    let cross = (line[i] + i * i - (line[sites[last]] + sites[last] ** 2)) / (2 * (i - sites[last]));

    while (last > 0 && cross <= edges[last]) {
      last--;
      cross = (line[i] + i * i - (line[sites[last]] + sites[last] ** 2)) / (2 * (i - sites[last]));
    }

    last++;
    sites[last] = i;
    edges[last] = cross;
    edges[last + 1] = FAR;
  }

  let at = 0;

  for (let i = 0; i < count; i++) {
    while (edges[at + 1] < i) {
      at++;
    }

    field[start + i * stride] = (i - sites[at]) ** 2 + line[sites[at]];
  }
};

class HullPart {
  private readonly low = new Vector3();
  private readonly center = new Vector3();
  private readonly inverse = new Matrix4();
  private readonly spot = new Vector3();
  private readonly size: [number, number, number];
  private readonly field: Float32Array;
  private readonly reach: number;

  constructor(
    private readonly node: Object3D,
    meshes: readonly Mesh[],
  ) {
    const low = new Vector3(Infinity, Infinity, Infinity);
    const high = new Vector3(-Infinity, -Infinity, -Infinity);

    this.visit(meshes, (x, y, z) => {
      if (x < low.x) low.x = x;
      if (y < low.y) low.y = y;
      if (z < low.z) low.z = z;
      if (x > high.x) high.x = x;
      if (y > high.y) high.y = y;
      if (z > high.z) high.z = z;
    });
    this.center.addVectors(low, high).multiplyScalar(0.5);
    this.reach = low.distanceTo(high) / 2;
    this.low.copy(low).subScalar(PAD);
    this.size = [0, 1, 2].map((axis) => Math.ceil((high.getComponent(axis) - low.getComponent(axis) + PAD * 2) / CELL) + 1) as [number, number, number];
    const [width, height, depth] = this.size;
    const solid = new Uint8Array(width * height * depth);
    const { x: left, y: under, z: ahead } = this.low;

    this.visit(meshes, (x, y, z) => {
      solid[(Math.round((z - ahead) / CELL) * height + Math.round((y - under) / CELL)) * width + Math.round((x - left) / CELL)] = 1;
    });
    this.seal(solid);
    this.field = this.measure(solid);
  }

  private visit(meshes: readonly Mesh[], take: (x: number, y: number, z: number) => void): void {
    for (const { geometry, position, scale } of meshes) {
      const { array, itemSize, normalized } = geometry.getAttribute('position') as BufferAttribute;
      const unit = scale.x / (normalized ? 65535 : 1);

      for (let at = 0; at < array.length; at += itemSize) {
        take(array[at] * unit + position.x, array[at + 1] * unit + position.y, array[at + 2] * unit + position.z);
      }
    }
  }

  private seal(solid: Uint8Array): void {
    const [width, height, depth] = this.size;
    const layer = width * height;
    const open = new Int32Array(solid.length);
    let waiting = 1;
    solid[0] = 2;

    const enter = (inside: boolean, next: number): void => {
      if (!inside || solid[next] !== 0) return;

      solid[next] = 2;
      open[waiting++] = next;
    };

    while (waiting > 0) {
      const at = open[--waiting];
      const x = at % width;
      const y = Math.floor(at / width) % height;
      const z = Math.floor(at / layer);
      enter(x > 0, at - 1);
      enter(x < width - 1, at + 1);
      enter(y > 0, at - width);
      enter(y < height - 1, at + width);
      enter(z > 0, at - layer);
      enter(z < depth - 1, at + layer);
    }
  }

  private measure(solid: Uint8Array): Float32Array {
    const outside = Float32Array.from(solid, (state) => (state === 2 ? FAR : 0));
    const inside = Float32Array.from(solid, (state) => (state === 2 ? 0 : FAR));
    this.transform(outside);
    this.transform(inside);

    return outside.map((square, i) => (Math.sqrt(square) - Math.sqrt(inside[i])) * CELL);
  }

  private transform(field: Float32Array): void {
    const [width, height, depth] = this.size;
    const layer = width * height;
    const longest = Math.max(width, height, depth);
    const line = new Float64Array(longest);
    const sites = new Int32Array(longest);
    const edges = new Float64Array(longest + 1);

    for (let z = 0; z < depth; z++) {
      for (let y = 0; y < height; y++) {
        relax(field, z * layer + y * width, 1, width, line, sites, edges);
      }

      for (let x = 0; x < width; x++) {
        relax(field, z * layer + x, width, height, line, sites, edges);
      }
    }

    for (let at = 0; at < layer; at++) {
      relax(field, at, layer, depth, line, sites, edges);
    }
  }

  refresh(): void {
    this.node.updateWorldMatrix(true, false);
    this.inverse.copy(this.node.matrixWorld).invert();
  }

  distance(point: Vector3, limit: number): number {
    const { spot } = this;
    spot.copy(point).applyMatrix4(this.inverse);
    const rough = spot.distanceTo(this.center) - this.reach;

    if (rough >= limit) return rough;

    const { field, size, low } = this;
    const [width, height, depth] = size;
    const x = (spot.x - low.x) / CELL;
    const y = (spot.y - low.y) / CELL;
    const z = (spot.z - low.z) / CELL;
    const beyond = Math.max(-x, -y, -z, x - width + 1, y - height + 1, z - depth + 1);

    if (beyond >= 0) return PAD + beyond * CELL;

    const ix = Math.min(width - 2, Math.floor(x));
    const iy = Math.min(height - 2, Math.floor(y));
    const iz = Math.min(depth - 2, Math.floor(z));
    const fx = x - ix;
    const fy = y - iy;
    const fz = z - iz;
    let sum = 0;

    for (let corner = 0; corner < 8; corner++) {
      const right = corner & 1;
      const above = (corner >> 1) & 1;
      const back = corner >> 2;
      const share = (right ? fx : 1 - fx) * (above ? fy : 1 - fy) * (back ? fz : 1 - fz);
      sum += field[((iz + back) * height + iy + above) * width + ix + right] * share;
    }

    return sum - CELL * 0.5;
  }
}

export class BikeHull {
  private readonly parts: HullPart[];

  constructor(meshes: readonly Mesh[]) {
    const owners = new Map<Object3D, Mesh[]>();

    for (const mesh of meshes) {
      if (IGNORED.test(mesh.name) || !mesh.parent) continue;

      const siblings = owners.get(mesh.parent);

      if (siblings) {
        siblings.push(mesh);
      } else {
        owners.set(mesh.parent, [mesh]);
      }
    }

    this.parts = [...owners].map(([node, group]) => new HullPart(node, group));
  }

  refresh(): void {
    for (const part of this.parts) {
      part.refresh();
    }
  }

  distance(point: Vector3, limit = Infinity): number {
    let nearest = limit;

    for (const part of this.parts) {
      nearest = Math.min(nearest, part.distance(point, nearest));
    }

    return nearest;
  }
}
