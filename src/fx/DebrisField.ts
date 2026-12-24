import { Box3, BoxGeometry, type BufferGeometry, DoubleSide, DynamicDrawUsage, Group, IcosahedronGeometry, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, type Object3D, Quaternion, TetrahedronGeometry, Vector3 } from 'three';
import { Random, noise2 } from '../core/math';
import type { Route } from '../road/route';
import { useAtmosphere } from '../render/atmosphere';

export enum ShardKind {
  Metal = 0,
  Plastic = 1,
  Glass = 2,
  Clod = 3,
  Wood = 4,
}

export interface LoosePart {
  mesh: Object3D;
  position: Vector3;
  velocity: Vector3;
}

interface Body {
  mesh: Object3D;
  center: Vector3;
  offset: Vector3;
  velocity: Vector3;
  spin: Vector3;
  radius: number;
  thin: number;
  still: number;
}

const PER_KIND = 56;
const FIELDS = 14;
const KINDS = 5;
const MAX_PARTS = 28;

const dented = (geometry: BufferGeometry, amount: number, seed: number, stretch: [number, number, number]): BufferGeometry => {
  const position = geometry.getAttribute('position');

  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const bend = 1 + (noise2(x * 2.1 + 9, y * 2.1 + z * 1.7 + 4, seed) - 0.5) * amount;
    position.setXYZ(i, x * bend * stretch[0], y * bend * stretch[1], z * bend * stretch[2]);
  }

  geometry.computeVertexNormals();

  return geometry;
};

export class DebrisField {
  readonly group = new Group();
  private readonly shards: InstancedMesh[];
  private readonly data = new Float32Array(KINDS * PER_KIND * FIELDS);
  private readonly cursors = new Uint16Array(KINDS);
  private readonly used = new Uint16Array(KINDS);
  private readonly random = new Random(929);
  private readonly bodies: Body[] = [];
  private readonly matrix = new Matrix4();
  private readonly turn = new Quaternion();
  private readonly step = new Quaternion();
  private readonly place = new Vector3();
  private readonly scale = new Vector3();
  private readonly box = new Box3();

  constructor(private readonly course: Route) {
    const forms: [BufferGeometry, MeshStandardMaterial][] = [
      [dented(new TetrahedronGeometry(1, 1), 1.5, 3, [1, 0.12, 0.62]), new MeshStandardMaterial({ color: 0x8b8d8a, metalness: 0.9, roughness: 0.42, side: DoubleSide })],
      [dented(new TetrahedronGeometry(1, 1), 1.7, 5, [1, 0.2, 0.75]), new MeshStandardMaterial({ color: 0x0d0e0f, metalness: 0, roughness: 0.38, side: DoubleSide })],
      [dented(new TetrahedronGeometry(1, 0), 1.2, 7, [1, 0.1, 0.8]), new MeshStandardMaterial({ color: 0xaab4b0, metalness: 0.15, roughness: 0.06, side: DoubleSide })],
      [dented(new IcosahedronGeometry(1, 1), 1.1, 9, [1, 0.72, 0.86]), new MeshStandardMaterial({ color: 0x2b2117, metalness: 0, roughness: 0.92 })],
      [dented(new BoxGeometry(2, 0.24, 0.3, 3, 1, 1), 0.9, 11, [1, 1, 1]), new MeshStandardMaterial({ color: 0x5c4a35, metalness: 0, roughness: 0.85 })],
    ];

    this.shards = forms.map(([geometry, material], kind) => {
      const mesh = new InstancedMesh(geometry, useAtmosphere(material, undefined, 'fx-shard-' + kind), PER_KIND);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.count = 0;
      this.group.add(mesh);

      return mesh;
    });
  }

  shard(kind: ShardKind, x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number): void {
    const { random, data } = this;
    const slot = this.cursors[kind];
    this.cursors[kind] = (slot + 1) % PER_KIND;
    this.used[kind] = Math.max(this.used[kind], slot + 1);
    const at = (kind * PER_KIND + slot) * FIELDS;
    this.turn.set(random.range(-1, 1), random.range(-1, 1), random.range(-1, 1), random.range(-1, 1)).normalize();
    data[at] = x;
    data[at + 1] = y;
    data[at + 2] = z;
    data[at + 3] = vx;
    data[at + 4] = vy;
    data[at + 5] = vz;
    data[at + 6] = this.turn.x;
    data[at + 7] = this.turn.y;
    data[at + 8] = this.turn.z;
    data[at + 9] = this.turn.w;
    data[at + 10] = random.range(-16, 16);
    data[at + 11] = random.range(-16, 16);
    data[at + 12] = size;
    data[at + 13] = 0.001;
  }

  add(parts: readonly LoosePart[]): void {
    for (const part of parts) {
      const { mesh } = part;

      if (mesh.parent) {
        this.group.attach(mesh);
      } else {
        mesh.position.copy(part.position);
        this.group.add(mesh);
      }

      mesh.traverse((node) => {
        node.visible = true;
        node.frustumCulled = false;
      });
      mesh.updateWorldMatrix(true, true);
      this.box.setFromObject(mesh);
      const center = this.box.getCenter(new Vector3());
      const size = this.box.getSize(new Vector3());
      const spread = Math.max(size.x, size.y, size.z) * 0.5;
      const flat = Math.min(size.x, size.y, size.z) * 0.5;
      const spin = 1.4 / Math.max(0.08, spread);

      this.bodies.push({
        mesh,
        center,
        offset: mesh.position.clone().sub(center).applyQuaternion(mesh.quaternion.clone().invert()),
        velocity: part.velocity.clone(),
        spin: new Vector3(this.random.range(-spin, spin), this.random.range(-spin, spin), this.random.range(-spin, spin)),
        radius: Math.max(0.012, spread),
        thin: Math.max(0.006, flat),
        still: 0,
      });

      if (this.bodies.length > MAX_PARTS) this.drop(0);
    }
  }

  private drop(index: number): void {
    const { mesh } = this.bodies[index];
    mesh.removeFromParent();
    mesh.traverse((node) => {
      if (node instanceof Mesh) node.geometry.dispose();
    });
    this.bodies.splice(index, 1);
  }

  update(eye: Vector3, hint: number, dt: number): void {
    if (dt <= 0) return;

    const step = Math.min(dt, 0.034);

    for (let kind = 0; kind < KINDS; kind++) {
      if (this.used[kind] > 0) this.moveShards(kind, eye, hint, step);
    }

    for (let i = this.bodies.length - 1; i >= 0; i--) {
      const body = this.bodies[i];

      if (body.center.distanceToSquared(eye) > 90 * 90) {
        this.drop(i);
      } else if (body.still < 0.6) {
        this.moveBody(body, hint, step);
      }
    }
  }

  private moveShards(kind: number, eye: Vector3, hint: number, dt: number): void {
    const { data, turn, step } = this;
    const mesh = this.shards[kind];
    const spring = kind === ShardKind.Clod ? 0.08 : 0.34;
    const drag = kind === ShardKind.Clod ? 7 : 3.2;
    let live = 0;
    let moved = false;

    for (let slot = 0; slot < this.used[kind]; slot++) {
      const at = (kind * PER_KIND + slot) * FIELDS;
      const size = data[at + 12];

      if (size <= 0) {
        this.matrix.makeScale(0, 0, 0);
        mesh.setMatrixAt(slot, this.matrix);
        continue;
      }

      live = slot + 1;

      if (data[at + 13] < 0) continue;

      moved = true;
      data[at + 4] -= 9.81 * dt;
      data[at] += data[at + 3] * dt;
      data[at + 1] += data[at + 4] * dt;
      data[at + 2] += data[at + 5] * dt;

      const floor = this.course.groundHeight(data[at], data[at + 2], hint) + size * 0.22;

      if (data[at + 1] < floor) {
        data[at + 1] = floor;
        const hit = -data[at + 4];
        data[at + 4] = hit > 0.7 ? hit * spring : 0;
        const hold = Math.exp(-drag * dt * (hit > 0.7 ? 6 : 1));
        data[at + 3] *= hold;
        data[at + 5] *= hold;
        data[at + 10] *= hold;
        data[at + 11] *= hold;

        if (data[at + 3] ** 2 + data[at + 5] ** 2 < 0.02 && hit <= 0.7) data[at + 13] = -1;
      }

      turn.set(data[at + 6], data[at + 7], data[at + 8], data[at + 9]);
      step.set(data[at + 10] * dt * 0.5, data[at + 11] * dt * 0.5, data[at + 10] * dt * 0.3, 1).normalize();
      turn.premultiply(step).normalize();
      data[at + 6] = turn.x;
      data[at + 7] = turn.y;
      data[at + 8] = turn.z;
      data[at + 9] = turn.w;

      const dx = data[at] - eye.x;
      const dz = data[at + 2] - eye.z;

      if (dx * dx + dz * dz > 80 * 80) data[at + 12] = 0;

      this.matrix.compose(this.place.set(data[at], data[at + 1], data[at + 2]), turn, this.scale.setScalar(size));
      mesh.setMatrixAt(slot, this.matrix);
    }

    this.used[kind] = live;
    mesh.count = live;
    mesh.visible = live > 0;

    if (moved) mesh.instanceMatrix.needsUpdate = true;
  }

  private moveBody(body: Body, hint: number, dt: number): void {
    const { center, velocity, spin, mesh } = body;
    velocity.y -= 9.81 * dt;
    center.addScaledVector(velocity, dt);
    const floor = this.course.groundHeight(center.x, center.z, hint);
    const reach = body.thin + (body.radius - body.thin) * Math.min(1, spin.length() * 0.09);

    if (center.y < floor + reach) {
      center.y = floor + reach;
      const hit = -velocity.y;
      velocity.y = hit > 0.8 ? hit * 0.3 : 0;
      const hold = Math.exp(-dt * (hit > 0.8 ? 14 : 3.4));
      velocity.x *= hold;
      velocity.z *= hold;
      const roll = 1 - Math.exp(-dt * 9);
      spin.x += (velocity.z / body.radius - spin.x) * roll;
      spin.z += (-velocity.x / body.radius - spin.z) * roll;
      spin.y *= hold;

      if (velocity.lengthSq() < 0.03) {
        body.still += dt;
        center.y += (floor + body.thin - center.y) * Math.min(1, dt * 9);
      } else {
        body.still = 0;
      }
    }

    this.step.set(spin.x * dt * 0.5, spin.y * dt * 0.5, spin.z * dt * 0.5, 1).normalize();
    mesh.quaternion.premultiply(this.step).normalize();
    mesh.position.copy(body.offset).applyQuaternion(mesh.quaternion).add(center);
  }

  shift(dx: number, dy: number, dz: number): void {
    for (let at = 0; at < this.data.length; at += FIELDS) {
      this.data[at] += dx;
      this.data[at + 1] += dy;
      this.data[at + 2] += dz;
    }

    for (const mesh of this.shards) {
      const matrices = mesh.instanceMatrix.array;

      for (let at = 0; at < matrices.length; at += 16) {
        matrices[at + 12] += dx;
        matrices[at + 13] += dy;
        matrices[at + 14] += dz;
      }

      mesh.instanceMatrix.needsUpdate = true;
    }

    for (const body of this.bodies) {
      body.center.x += dx;
      body.center.y += dy;
      body.center.z += dz;
      body.mesh.position.x += dx;
      body.mesh.position.y += dy;
      body.mesh.position.z += dz;
    }
  }

  clear(): void {
    this.data.fill(0);
    this.used.fill(0);
    this.cursors.fill(0);

    for (const mesh of this.shards) {
      mesh.count = 0;
      mesh.visible = false;
    }

    while (this.bodies.length > 0) {
      this.drop(this.bodies.length - 1);
    }
  }

  get count(): number {
    return this.used.reduce((total, value) => total + value, 0) + this.bodies.length;
  }

  dispose(): void {
    this.clear();

    for (const mesh of this.shards) {
      mesh.geometry.dispose();
      (mesh.material as MeshStandardMaterial).dispose();
      mesh.dispose();
    }
  }
}
