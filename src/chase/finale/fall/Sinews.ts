import { BufferAttribute, BufferGeometry, Mesh, MeshPhysicalMaterial, type Object3D, Quaternion, Vector3 } from 'three';
import { clamp, hash2, lerp, noise2, smoothstep } from '../../../core/math';
import { ACT as FALL } from './beats';
import type { Chest } from './Chest';
import { createCordMaterial } from './chestMaterial';

const NODES = 12;
const RINGS = NODES + 1;
const SIDES = 6;
const STEP = 1 / 240;
const LONGEST = 0.1;
const PASSES = 5;
const GRAVITY = 9.8;
const HARDEST = 14;
const FASTEST = 30;
const LIFT = 6;
const WIND = 0.35;
const RIBS = 7;

interface Hook {
  readonly slot: number;
  readonly share: number;
}

interface Cord {
  readonly from: Hook;
  readonly to: Hook;
  readonly thick: number;
  readonly slack: number;
  readonly limit: number;
  readonly born: number;
  readonly cut: number;
  readonly binding: boolean;
  readonly seed: number;
  readonly stays: boolean;
  whole: boolean;
  bared: number;
  awake: boolean;
  span: number;
  readonly spots: Float64Array;
  readonly before: Float64Array;
  readonly headNow: Vector3;
  readonly headLast: Vector3;
  readonly tailNow: Vector3;
  readonly tailLast: Vector3;
}

const cord = (from: Hook, to: Hook, seed: number, binding: boolean, born: number): Cord => ({
  from,
  to,
  thick: binding ? 0.0007 + 0.0019 * hash2(seed, 3, 5) ** 1.6 : 0.0007 + 0.0019 * hash2(seed, 3, 5) ** 2,
  slack: binding ? 1.005 + 0.035 * hash2(seed, 5, 5) : 1.05,
  limit: 0.055 + 0.075 * hash2(seed, 7, 5),
  born,
  cut: 3 + Math.floor(hash2(seed, 11, 5) * 5),
  binding,
  seed,
  stays: hash2(seed, 13, 5) > 0.78,
  whole: true,
  bared: 0,
  awake: false,
  span: 0.01,
  spots: new Float64Array(NODES * 3),
  before: new Float64Array(NODES * 3),
  headNow: new Vector3(),
  headLast: new Vector3(),
  tailNow: new Vector3(),
  tailLast: new Vector3(),
});

const layout = (): Cord[] => {
  const cords: Cord[] = [];
  let seed = 1;

  for (let row = 0; row < RIBS; row++) {
    for (let k = 0; k < 3; k++) {
      const other = clamp(row + (k - 1), 0, RIBS - 1);
      cords.push(cord({ slot: row * 2, share: 0.97 - 0.16 * k }, { slot: other * 2 + 1, share: 0.97 - 0.13 * hash2(seed, 1, 9) }, seed++, false, FALL.seam));
    }

    if (row === RIBS - 1) continue;

    for (const side of [0, 1]) {
      for (let k = 0; k < 4; k++) {
        const share = 0.2 + 0.21 * k + 0.1 * hash2(seed, 2, 9);
        cords.push(cord({ slot: row * 2 + side, share }, { slot: row * 2 + 2 + side, share: clamp(share + 0.16 * (hash2(seed, 4, 9) - 0.5), 0.1, 0.98) }, seed++, false, FALL.seam));
      }

      const wave = row % 3;

      for (let k = 0; k < 3; k++) {
        const share = 0.28 + 0.23 * k + 0.12 * hash2(seed, 2, 9);
        cords.push(cord({ slot: row * 2 + side, share }, { slot: row * 2 + 2 + side, share: clamp(share + 0.16 * (hash2(seed, 4, 9) - 0.5), 0.15, 0.95) }, seed++, true, FALL.seals[(wave + k) % 3] + 0.16 * hash2(seed, 6, 9)));
      }
    }
  }

  return cords;
};

const turn = new Quaternion();
const spot = new Vector3();
const ahead = new Vector3();
const side = new Vector3();
const rise = new Vector3();
const head = new Vector3();
const tail = new Vector3();

export class Sinews {
  readonly mesh: Mesh<BufferGeometry, MeshPhysicalMaterial>;

  private readonly cords = layout();
  private readonly spots: Float32Array;
  private readonly faces: Float32Array;
  private readonly force = new Vector3();
  private readonly went = new Vector3();
  private readonly pace = new Vector3();
  private moving = false;
  private owed = 0;
  private worn = 0;

  constructor(private readonly chest: Chest) {
    const count = this.cords.length * RINGS * SIDES;
    this.spots = new Float32Array(count * 3);
    this.faces = new Float32Array(count * 3);
    const tags = new Float32Array(count * 3);
    const index: number[] = [];

    this.cords.forEach(({ seed, cut }, c) => {
      for (let n = 0; n < RINGS; n++) {
        for (let s = 0; s < SIDES; s++) {
          const at = (c * RINGS + n) * SIDES + s;
          tags.set([seed, n / (RINGS - 1), s / SIDES], at * 3);
          if (n === RINGS - 1 || n === cut + 1) continue;

          const next = (c * RINGS + n) * SIDES + ((s + 1) % SIDES);
          index.push(at, next, at + SIDES, next, next + SIDES, at + SIDES);
        }
      }
    });

    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(this.spots, 3));
    geometry.setAttribute('normal', new BufferAttribute(this.faces, 3));
    geometry.setAttribute('cord', new BufferAttribute(tags, 3));
    geometry.setIndex(index);
    this.mesh = new Mesh(geometry, createCordMaterial(chest.uniforms));
    this.mesh.name = 'finale-sinews';
    this.mesh.frustumCulled = false;
  }

  show(home: Object3D | null): void {
    if (home) home.add(this.mesh);
    else this.mesh.removeFromParent();
  }

  begin(): void {
    this.owed = 0;
    this.moving = false;
    this.pace.set(0, 0, 0);
    this.force.set(0, 0, 0);

    for (const own of this.cords) {
      own.whole = true;
      own.awake = false;
      own.bared = 0;
    }
  }

  private hook({ slot, share }: Hook, seed: number, out: Vector3): Vector3 {
    const { chest } = this;
    chest.along(slot, share, out);
    out.y -= (hash2(seed, slot, 13) - 0.3) * 0.008;
    out.z -= (hash2(seed, slot, 17) - 0.5) * 0.006;

    return out;
  }

  update(root: Object3D, time: number, dt: number): void {
    this.owed = Math.min(this.owed + dt, LONGEST);
    const steps = Math.floor(this.owed / STEP);
    this.worn = smoothstep(FALL.close, FALL.leave, time);
    this.owed -= steps * STEP;
    this.lean(root, dt);

    for (const own of this.cords) {
      const wake = !own.awake;
      own.headLast.copy(own.headNow);
      own.tailLast.copy(own.tailNow);
      this.hook(own.from, own.seed, own.headNow);
      this.hook(own.to, own.seed + 0.5, own.tailNow);

      if (own.binding) {
        const grown = smoothstep(own.born, own.born + 0.34, time);
        own.tailNow.lerpVectors(own.headNow, spot.copy(own.tailNow), grown);
      }

      if (wake) this.lay(own);
    }

    for (let i = 0; i < steps; i++) {
      const share = (i + 1) / steps;

      for (const own of this.cords) {
        head.lerpVectors(own.headLast, own.headNow, share);
        tail.lerpVectors(own.tailLast, own.tailNow, share);
        this.step(own);
      }
    }

    this.draw(time);
  }

  private lean(root: Object3D, dt: number): void {
    const { force, went, pace, moving } = this;

    if (moving && dt > 0.001) {
      ahead.subVectors(root.position, went).divideScalar(dt).applyQuaternion(turn.copy(root.quaternion).invert());
      side.subVectors(pace, ahead).divideScalar(dt).clampLength(0, HARDEST);
      if (ahead.length() < FASTEST) force.lerp(side.set(side.x, Math.min(side.y, LIFT), side.z + ahead.length() * WIND), 1 - Math.exp(-14 * dt));

      pace.copy(ahead);
    }

    if (!moving || dt > 0.001) went.copy(root.position);

    this.moving = true;
  }

  private lay(own: Cord): void {
    const { headNow, tailNow, spots, before } = own;
    own.awake = true;
    own.headLast.copy(headNow);
    own.tailLast.copy(tailNow);

    for (let n = 0; n < NODES; n++) {
      spot.lerpVectors(headNow, tailNow, n / (NODES - 1));
      spots.set([spot.x, spot.y, spot.z], n * 3);
      before.set([spot.x, spot.y, spot.z], n * 3);
    }

    own.span = Math.max(headNow.distanceTo(tailNow), 0.004);
  }

  private step(own: Cord): void {
    const { spots, before, binding, cut } = own;
    const away = head.distanceTo(tail);
    if (binding) own.span = Math.max(away * own.slack, 0.003);
    else if (own.whole && away > own.limit) own.whole = false;
    else if (own.whole) own.span = Math.max(own.span, away * 0.94);

    if (!binding && own.whole) own.bared = Math.max(own.bared, smoothstep(0.02, 0.04, away));
    else if (!binding && !own.stays) own.bared = Math.max(0, own.bared - STEP * 3);

    const kept = own.whole ? own.span : own.limit * lerp(0.8, 0.45, this.worn);
    const link = kept / (NODES - 1);
    const { force } = this;
    const square = STEP * STEP;
    const pushed = [force.x * square, (force.y - GRAVITY) * square, force.z * square];

    for (let n = 1; n < NODES - 1; n++) {
      for (let k = 0; k < 3; k++) {
        const at = n * 3 + k;
        const now = spots[at];
        spots[at] = now + (now - before[at]) * 0.975 + pushed[k];
        before[at] = now;
      }
    }

    for (let pass = 0; pass < PASSES; pass++) {
      spots.set([head.x, head.y, head.z], 0);
      spots.set([tail.x, tail.y, tail.z], (NODES - 1) * 3);

      for (let n = 0; n < NODES - 1; n++) {
        if (!own.whole && n === cut) continue;

        const a = n * 3;
        const b = a + 3;
        const dx = spots[b] - spots[a];
        const dy = spots[b + 1] - spots[a + 1];
        const dz = spots[b + 2] - spots[a + 2];
        const long = Math.hypot(dx, dy, dz) || 1e-6;
        const off = (long - link) / long;
        const first = n === 0 ? 0 : n === NODES - 2 ? 1 : 0.5;
        const last = n === 0 ? 1 : n === NODES - 2 ? 0 : 0.5;
        spots[a] += dx * off * first;
        spots[a + 1] += dy * off * first;
        spots[a + 2] += dz * off * first;
        spots[b] -= dx * off * last;
        spots[b + 1] -= dy * off * last;
        spots[b + 2] -= dz * off * last;
      }
    }
  }

  private draw(time: number): void {
    const { spots, faces, cords } = this;

    cords.forEach((own, c) => {
      const { whole, cut } = own;
      const shown = own.binding ? smoothstep(own.born, own.born + 0.1, time) : own.bared;
      const stretch = whole ? clamp(own.span / own.limit, 0, 1.5) : 0;

      for (let ring = 0; ring < RINGS; ring++) {
        const seam = ring === cut + 1;
        const n = ring <= cut ? ring : seam && !whole ? cut : seam ? ring : ring - 1;
        const at = n * 3;
        const low = !whole && n === cut + 1 ? n : Math.max(0, n - 1);
        const high = !whole && n === cut ? n : Math.min(NODES - 1, n + 1);
        spot.set(own.spots[at], own.spots[at + 1], own.spots[at + 2]);
        ahead.set(own.spots[high * 3] - own.spots[low * 3], own.spots[high * 3 + 1] - own.spots[low * 3 + 1], own.spots[high * 3 + 2] - own.spots[low * 3 + 2]);
        if (ahead.lengthSq() < 1e-12) ahead.set(0, 1, 0);

        ahead.normalize();
        if (ring === 0) side.set(1, 0.13, 0.31);
        side.addScaledVector(ahead, -side.dot(ahead)).normalize();
        rise.crossVectors(ahead, side);
        const along = n / (NODES - 1);
        const end = Math.min(along, 1 - along);
        const free = whole ? 1 : seam || n === cut + 1 ? 0.05 : n <= cut ? lerp(1, 0.3, n / Math.max(cut, 1)) : lerp(0.3, 1, (n - cut - 1) / Math.max(NODES - cut - 2, 1));
        const bead = 0.7 + 0.75 * noise2(along * 7 + own.seed * 3.1, own.seed, 61);
        const wide = own.thick * shown * free * bead * (1 + 1.8 * Math.exp(-end * 16)) * (1 - 0.45 * stretch * (1 - Math.exp(-end * 9)));
        if (seam && !whole) spot.addScaledVector(ahead, own.thick * 1.4);

        for (let s = 0; s < SIDES; s++) {
          const angle = (s / SIDES) * Math.PI * 2;
          const x = side.x * Math.cos(angle) + rise.x * Math.sin(angle);
          const y = side.y * Math.cos(angle) + rise.y * Math.sin(angle);
          const z = side.z * Math.cos(angle) + rise.z * Math.sin(angle);
          const to = ((c * RINGS + ring) * SIDES + s) * 3;
          spots[to] = spot.x + x * wide;
          spots[to + 1] = spot.y + y * wide;
          spots[to + 2] = spot.z + z * wide;
          faces[to] = x;
          faces[to + 1] = y;
          faces[to + 2] = z;
        }
      }
    });

    this.mesh.geometry.getAttribute('position').needsUpdate = true;
    this.mesh.geometry.getAttribute('normal').needsUpdate = true;
  }
}
