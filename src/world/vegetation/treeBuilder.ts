import { Vector3 } from 'three';
import { Random, clamp, lerp, saturate, smoothstep } from '../../core/math';

export const LEVELS: readonly number[] = [1, 0.72, 0.5];

export interface FoliageMesh {
  position: Float32Array;
  pivot: Float32Array;
  normal: Int8Array;
  uv: Float32Array;
  data: Uint8Array;
  index: Uint32Array;
  levels: number[];
  height: number;
  radius: number;
}

export enum Spray {
  HornbeamA = 0,
  HornbeamB = 1,
  HornbeamC = 2,
  HornbeamD = 3,
  AutumnA = 4,
  AutumnB = 5,
  ThornA = 6,
  ThornB = 7,
  FirA = 8,
  FirB = 9,
  FirC = 10,
  Pine = 11,
  Bare = 12,
  Fern = 13,
  Weed = 14,
  Stalk = 15,
}

export const SPRAY_COLUMNS = 4;

const UP = new Vector3(0, 1, 0);

class MeshWriter {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly uv: number[] = [];
  private readonly data: number[] = [];
  private readonly pivots: number[] = [];
  private readonly faces: { a: number; b: number; c: number; rank: number }[] = [];
  private readonly pivot = new Vector3();
  private rank = 0;

  begin(rank: number, pivot: Vector3): void {
    this.rank = Math.round(saturate(rank) * 127) / 127;
    this.pivot.copy(pivot);
  }

  vertex(p: Vector3, n: Vector3, u: number, v: number, ao: number, flex: number, phase: number, leaf: number): number {
    this.position.push(p.x, p.y, p.z);
    this.normal.push(Math.round(n.x * 127), Math.round(n.y * 127), Math.round(n.z * 127), Math.round(this.rank * 127));
    this.pivots.push(this.pivot.x, this.pivot.y, this.pivot.z);
    this.uv.push(u, v);
    this.data.push(Math.round(saturate(ao) * 255), Math.round(saturate(flex) * 255), Math.round(saturate(phase) * 255), leaf * 255);

    return this.position.length / 3 - 1;
  }

  triangle(a: number, b: number, c: number): void {
    this.faces.push({ a, b, c, rank: this.rank });
  }

  build(): FoliageMesh {
    let height = 0;
    let radius = 0;

    for (let i = 0; i < this.position.length; i += 3) {
      height = Math.max(height, this.position[i + 1]);
      radius = Math.max(radius, Math.hypot(this.position[i], this.position[i + 2]));
    }

    this.faces.sort((one, other) => one.rank - other.rank);
    const levels = LEVELS.map((level) => {
      const end = this.faces.findIndex((face) => face.rank >= level && level < 1);

      return (end < 0 ? this.faces.length : end) * 3;
    });

    return {
      position: new Float32Array(this.position),
      pivot: new Float32Array(this.pivots),
      normal: new Int8Array(this.normal),
      uv: new Float32Array(this.uv),
      data: new Uint8Array(this.data),
      index: Uint32Array.from(this.faces.flatMap(({ a, b, c }) => [a, b, c])),
      levels,
      height,
      radius,
    };
  }
}

const perpendicular = (direction: Vector3, out: Vector3): Vector3 => {
  out.set(0, 1, 0);

  if (Math.abs(direction.y) > 0.92) out.set(1, 0, 0);

  return out.addScaledVector(direction, -out.dot(direction)).normalize();
};

interface TubePoint {
  position: Vector3;
  radius: number;
  flex: number;
  ao: number;
}

const BARK_RISE = 0.95;

const barkRepeat = (radius: number): number => Math.max(1, Math.round(radius * 13));

const addTube = (mesh: MeshWriter, points: TubePoint[], sides: number, phase: number, rank = 0, flute = 0): void => {
  const repeat = barkRepeat(points[0].radius);
  const direction = new Vector3();
  const side = new Vector3();
  const other = new Vector3();
  const normal = new Vector3();
  const place = new Vector3();
  let previous: number[] = [];
  let travelled = 0;

  for (let i = 0; i < points.length; i++) {
    const before = points[Math.max(0, i - 1)].position;
    const after = points[Math.min(points.length - 1, i + 1)].position;
    direction.subVectors(after, before).normalize();

    if (i === 0) {
      perpendicular(direction, side);
    } else {
      side.addScaledVector(direction, -side.dot(direction)).normalize();
      travelled += points[i].position.distanceTo(points[i - 1].position);
    }

    other.crossVectors(direction, side);
    const ring: number[] = [];
    mesh.begin(rank, points[i].position);

    for (let k = 0; k <= sides; k++) {
      const angle = (k / sides) * Math.PI * 2;
      normal.copy(side).multiplyScalar(Math.cos(angle)).addScaledVector(other, Math.sin(angle));
      const groove = 1 + flute * (Math.sin(angle * 3 + i * 0.35) * 0.6 + Math.sin(angle * 5 - i * 0.5 + 1.7) * 0.4);
      place.copy(points[i].position).addScaledVector(normal, points[i].radius * groove);
      ring.push(mesh.vertex(place, normal, (k / sides) * repeat, travelled * BARK_RISE, points[i].ao, points[i].flex, phase, 0));
    }

    for (let k = 0; k < sides && previous.length; k++) {
      mesh.triangle(previous[k], previous[k + 1], ring[k]);
      mesh.triangle(ring[k], previous[k + 1], ring[k + 1]);
    }

    previous = ring;
  }
};

interface CardOptions {
  origin: Vector3;
  direction: Vector3;
  facing: Vector3;
  length: number;
  width: number;
  cell: number;
  fold: number;
  droop: number;
  segments: number;
  halves: number;
  center: Vector3;
  roundness: number;
  ao: number;
  tipAo: number;
  flex: number;
  phase: number;
  mirror: boolean;
  rank: number;
}

const addCard = (mesh: MeshWriter, options: CardOptions): void => {
  const forward = options.direction.clone().normalize();
  const face = options.facing.clone().addScaledVector(forward, -options.facing.dot(forward)).normalize();
  const side = new Vector3().crossVectors(forward, face).normalize();
  const place = new Vector3();
  const normal = new Vector3();
  const radial = new Vector3();
  const column = options.cell % SPRAY_COLUMNS;
  const row = Math.floor(options.cell / SPRAY_COLUMNS);
  const rows: number[][] = [];
  const spine = options.origin.clone();
  const heading = forward.clone();
  const step = options.length / options.segments;
  const inset = 0.004;
  mesh.begin(options.rank, options.origin);

  for (let i = 0; i <= options.segments; i++) {
    const t = i / options.segments;
    const ring: number[] = [];

    for (let k = 0; k <= options.halves; k++) {
      const across = (k / options.halves) * 2 - 1;
      place.copy(spine).addScaledVector(side, across * options.width * 0.5);
      place.addScaledVector(face, -Math.abs(across) * options.fold * options.width * 0.5);

      radial.subVectors(place, options.center);
      const reach = Math.max(0.001, radial.length());
      radial.multiplyScalar(1 / reach);
      normal.copy(face);
      if (normal.dot(radial) < 0) normal.negate();
      normal.multiplyScalar(1 - options.roundness).addScaledVector(radial, options.roundness);
      normal.addScaledVector(side, across * options.fold * 0.5).normalize();

      const u = lerp(inset, 1 - inset, options.mirror ? 1 - (across + 1) / 2 : (across + 1) / 2);
      const v = lerp(inset, 1 - inset, t);
      ring.push(
        mesh.vertex(
          place,
          normal,
          (column + u) / SPRAY_COLUMNS,
          1 - (row + 1 - v) / SPRAY_COLUMNS,
          lerp(options.ao, options.tipAo, t),
          options.flex * (0.75 + 0.25 * t),
          options.phase,
          1,
        ),
      );
    }

    rows.push(ring);
    heading.addScaledVector(UP, -options.droop / options.segments).normalize();
    spine.addScaledVector(heading, step);
    face.addScaledVector(heading, -face.dot(heading)).normalize();
  }

  for (let i = 0; i < options.segments; i++) {
    for (let k = 0; k < options.halves; k++) {
      mesh.triangle(rows[i][k], rows[i][k + 1], rows[i + 1][k]);
      mesh.triangle(rows[i + 1][k], rows[i][k + 1], rows[i + 1][k + 1]);
    }
  }
};

export interface BroadleafSpec {
  kind: 'broadleaf';
  seed: number;
  height: number;
  clear: number;
  spread: number;
  trunk: number;
  limbs: number;
  reach: number;
  sprays: Spray[];
  size: number;
  density: number;
  wander: number;
  rise: number;
  droop: number;
  roots: number;
}

export interface ConiferSpec {
  kind: 'conifer';
  seed: number;
  height: number;
  clear: number;
  spread: number;
  trunk: number;
  whorl: number;
  perWhorl: number;
  droop: number;
  sparse: number;
}

export interface ShrubSpec {
  kind: 'shrub';
  seed: number;
  height: number;
  spread: number;
  stems: number;
  cards: number;
  size: number;
  sprays: Spray[];
  low: number;
}

export interface TimberSpec {
  kind: 'timber';
  seed: number;
  length: number;
  girth: number;
  stump: boolean;
}

export type PlantSpec = BroadleafSpec | ConiferSpec | ShrubSpec | TimberSpec;

interface Root {
  angle: number;
  reach: number;
  width: number;
  curl: number;
  lift: number;
}

interface BaseShape {
  radius: number;
  height: number;
  roots: number;
  reach: number;
  repeat: number;
  rank: number;
  axis: (height: number, out: Vector3) => Vector3;
}

const BASE_RINGS = [0, 0.12, 0.24, 0.35, 0.45, 0.55, 0.65, 0.76, 0.88, 1];
const BASE_LINES = [-1.75, -1.05, -0.62, -0.28, 0, 0.28, 0.62, 1.05, 1.75];

const addBase = (mesh: MeshWriter, random: Random, shape: BaseShape): void => {
  const { radius, height, reach, repeat, axis } = shape;
  const count = Math.max(3, shape.roots);
  const turn = Math.PI * 2;
  const roots: Root[] = Array.from({ length: count }, (_, i) => ({
    angle: ((i + random.range(-0.16, 0.16)) / count) * turn,
    reach: radius * reach * random.range(0.5, 1.45),
    width: (1.5 / count) * random.range(0.86, 1.1),
    curl: random.range(-0.5, 0.5),
    lift: radius * random.range(0.35, 0.75),
  }));
  const flutes = Array.from({ length: 3 }, (_, k) => ({ wave: k + 2, phase: random.range(0, turn), depth: random.range(0.02, 0.05) }));
  const point = new Vector3();

  const surface = (theta: number, u: number, out: Vector3): Vector3 => {
    let ridge = 0;
    let far = 0;
    let lift = 0;

    for (const root of roots) {
      let away = theta - root.angle - root.curl * u * u;
      away -= turn * Math.round(away / turn);
      const width = root.width * lerp(1, 0.3, Math.pow(u, 0.8));
      const near = Math.exp(-((away / width) ** 2));
      if (near < ridge) continue;

      ridge = near;
      far = root.reach;
      lift = root.lift;
    }

    let round = 1;

    for (const { wave, phase, depth } of flutes) {
      round += Math.sin(theta * wave + phase) * depth;
    }

    const body = radius * round * (0.93 + 0.09 * smoothstep(0, 0.3, u) + 0.34 * u * u + ridge * 0.42 * smoothstep(0.12, 0.55, u));
    const away = body + ridge * ridge * far * Math.pow(u, 2.2);
    const crest = height * (0.86 + 0.2 * Math.sin(theta * 4 + flutes[0].phase) * Math.sin(theta * 7 + flutes[1].phase));
    const wall = lerp(crest, -0.36, Math.pow(u, 0.92));
    const spur = crest * Math.pow(1 - u, 2.7) + lift * (1 - u) * smoothstep(0.1, 0.4, u) - 0.1 * u * u * u;
    const y = lerp(wall, Math.max(wall, spur), Math.pow(ridge, 0.7));
    axis(Math.max(0, y), out);
    out.x += Math.cos(theta) * away;
    out.z += Math.sin(theta) * away;
    out.y = y;

    return out;
  };

  const linesAt = (u: number): number[] => {
    const list: number[] = [];

    for (const root of roots) {
      const width = root.width * lerp(1, 0.3, Math.pow(u, 0.8));

      for (const line of BASE_LINES) {
        list.push(root.angle + root.curl * u * u + line * width);
      }
    }

    for (let k = 1; k < list.length; k++) {
      list[k] = Math.max(list[k], list[k - 1] + 1e-4);
    }

    list.push(list[0] + turn);

    return list;
  };

  const along = new Vector3();
  const around = new Vector3();
  const normal = new Vector3();
  const place = new Vector3();
  const pivot = new Vector3();
  let previous: number[] = [];

  for (const u of BASE_RINGS) {
    const ring = linesAt(u).map((theta) => {
      surface(theta, u, place);
      along.copy(surface(theta, Math.min(1, u + 0.02), point)).sub(surface(theta, Math.max(0, u - 0.02), new Vector3()));
      around.copy(surface(theta + 0.03, u, point)).sub(surface(theta - 0.03, u, new Vector3()));
      normal.crossVectors(along, around).normalize();
      if (normal.x * Math.cos(theta) + normal.z * Math.sin(theta) + normal.y * 0.6 < 0) normal.negate();

      const spreadOut = Math.hypot(place.x, place.z) / radius;
      axis(Math.max(0, place.y), pivot);
      pivot.y = place.y;
      mesh.begin(shape.rank, pivot);

      return mesh.vertex(place, normal, (theta / turn) * repeat, (place.y - (spreadOut - 1) * radius * 1.1) * BARK_RISE, lerp(0.86, 0.4, smoothstep(0.35, -0.05, place.y)), 0, 0.5, 0);
    });

    for (let k = 0; k < ring.length - 1 && previous.length > 0; k++) {
      mesh.triangle(previous[k], previous[k + 1], ring[k]);
      mesh.triangle(ring[k], previous[k + 1], ring[k + 1]);
    }

    previous = ring;
  }
};

const buildBroadleaf = (spec: BroadleafSpec): FoliageMesh => {
  const mesh = new MeshWriter();
  const random = new Random(spec.seed);
  const leaves = new Random(spec.seed * 31 + 7);
  const crownBase = spec.clear;
  const crownMiddle = lerp(crownBase, spec.height, 0.5);
  const crownHalf = (spec.height - crownBase) * 0.56;
  const center = new Vector3(spec.reach * 0.35, crownMiddle - crownHalf * 0.25, 0);
  const trunk: TubePoint[] = [];
  const segments = 9;
  const top = spec.height * 0.86;
  const leanX = random.range(-0.5, 0.5) * spec.wander + spec.reach * 0.12;
  const leanZ = random.range(-0.5, 0.5) * spec.wander;
  const swing = random.range(0, 6);

  const trunkAt = (h: number, out: Vector3): Vector3 => {
    const t = h / top;

    return out.set(
      leanX * t * t * 2 + Math.sin(t * 5 + swing) * spec.wander * 0.32 * t,
      h,
      leanZ * t * t * 2 + Math.cos(t * 4.3 + swing) * spec.wander * 0.32 * t,
    );
  };

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    trunk.push({
      position: trunkAt(t * top, new Vector3()),
      radius: spec.trunk * lerp(1.12, 0.16, Math.pow(t, 0.8)),
      flex: t * t * 0.32,
      ao: lerp(0.85, 0.46, smoothstep(0.1, 0.5, t)),
    });
  }

  trunk[0].position.y = -0.5;
  addTube(mesh, trunk, 14, 0.5, 0, 0.05);

  if (spec.roots > 0) {
    addBase(mesh, random, { radius: spec.trunk * 1.1, height: spec.trunk * 4.6, roots: spec.roots, reach: 3.4, repeat: barkRepeat(spec.trunk * 1.12), rank: 0.4, axis: trunkAt });
  }

  const lumps = Array.from({ length: 5 }, () => new Vector3(random.range(-1, 1), random.range(-0.8, 1), random.range(-1, 1)).normalize());

  const envelope = (origin: Vector3, direction: Vector3): number => {
    let distance = 0.4;
    let bulge = 0.84;

    for (const lump of lumps) {
      bulge += 0.34 * Math.max(0, lump.dot(direction) - 0.62);
    }

    for (let i = 0; i < 28; i++) {
      const x = origin.x + direction.x * distance;
      const y = origin.y + direction.y * distance;
      const z = origin.z + direction.z * distance;
      const reachX = x > 0 ? spec.spread + spec.reach : spec.spread;
      const e = (x / reachX) ** 2 + ((y - crownMiddle) / crownHalf) ** 2 + (z / spec.spread) ** 2;

      if (e > bulge * bulge) break;
      distance += 0.26;
    }

    return distance;
  };

  const spread = (origin: Vector3, direction: Vector3, flex: number, phase: number, scale: number): void => {
    const upright = leaves.next() < 0.55;
    const outward = new Vector3(origin.x - center.x, 0, origin.z).normalize();
    const facing = upright
      ? new Vector3(outward.x + leaves.range(-0.8, 0.8), leaves.range(0.05, 0.65), outward.z + leaves.range(-0.8, 0.8))
      : new Vector3(leaves.range(-0.75, 0.75), leaves.range(0.35, 1.1), leaves.range(-0.75, 0.75));
    const heading = direction.clone().add(new Vector3(leaves.range(-0.45, 0.45), leaves.range(-0.42, 0.34), leaves.range(-0.45, 0.45))).normalize();
    const size = spec.size * scale * leaves.range(0.78, 1.22);
    const offsetX = origin.x - center.x;
    const depth = Math.hypot(offsetX / (offsetX > 0 ? spec.spread + spec.reach : spec.spread), (origin.y - crownMiddle) / crownHalf, origin.z / spec.spread);
    const under = smoothstep(-0.9, 0.5, (origin.y - crownMiddle) / crownHalf);
    const ao = lerp(0.2, 1, Math.pow(saturate(depth), 1.8)) * lerp(0.55, 1, under);

    addCard(mesh, {
      origin: origin.clone().addScaledVector(heading, -size * 0.22),
      direction: heading,
      facing,
      length: size,
      width: size * 0.96,
      cell: spec.sprays[Math.floor(leaves.next() * spec.sprays.length) % spec.sprays.length],
      fold: leaves.range(0.12, 0.42),
      droop: spec.droop * leaves.range(0.4, 1.4),
      segments: 2,
      halves: 2,
      center,
      roundness: 0.72,
      ao: ao * 0.7,
      tipAo: Math.min(1, ao * 1.12),
      flex: Math.min(1, flex + 0.2),
      phase,
      mirror: leaves.next() < 0.5,
      rank: lerp(leaves.next(), leaves.next() * (1.2 - depth * 0.5), 0.5) * 0.92,
    });
  };

  let azimuth = random.range(0, 6.28);

  for (let i = 0; i < spec.limbs; i++) {
    const t = (i + 0.4) / spec.limbs;
    const h = lerp(crownBase * 0.92, top * 0.97, Math.pow(t, 0.9));
    azimuth += 2.4 + random.range(-0.35, 0.35);
    const elevation = lerp(spec.rise * 0.45, 1.25, Math.pow(t, 1.4)) + random.range(-0.16, 0.16);
    const start = trunkAt(h, new Vector3());
    const direction = new Vector3(Math.cos(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.sin(azimuth) * Math.cos(elevation));
    const length = envelope(start, direction) * random.range(0.82, 1.05);
    const phase = random.next();
    const steps = Math.max(3, Math.min(6, Math.round(length / 0.9)));
    const points: TubePoint[] = [];
    const cursor = start.clone();
    const heading = direction.clone();
    const base = spec.trunk * lerp(0.44, 0.2, t) * clamp(length / 4, 0.55, 1.25);
    const bend = new Vector3(random.range(-0.3, 0.3), 0, random.range(-0.3, 0.3));

    for (let k = 0; k <= steps; k++) {
      const u = k / steps;
      points.push({ position: cursor.clone(), radius: base * lerp(1, 0.14, u), flex: 0.12 + u * u * 0.6, ao: lerp(0.38, 0.66, u) });
      heading.addScaledVector(bend, 1 / steps);
      heading.y += (0.22 - spec.droop * 0.8 * u) / steps;
      heading.x += random.range(-0.16, 0.16);
      heading.z += random.range(-0.16, 0.16);
      heading.normalize();
      cursor.addScaledVector(heading, length / steps);
    }

    addTube(mesh, points, 5, phase, 0.1 + (i % 4) * 0.09);

    const along = (u: number, out: Vector3): Vector3 => {
      const f = clamp(u * steps, 0, steps - 0.001);
      const k = Math.floor(f);

      return out.lerpVectors(points[k].position, points[k + 1].position, f - k);
    };

    const twigs = Math.max(2, Math.round((length / 0.4) * spec.density));

    for (let k = 0; k < twigs; k++) {
      const u = lerp(0.2, 1, (k + random.range(0.2, 0.8)) / twigs);
      const origin = along(u, new Vector3());
      const next = along(Math.min(1, u + 0.1), new Vector3());
      const spine = next.sub(origin).normalize();
      if (spine.lengthSq() < 0.5) spine.copy(direction);

      const side = new Vector3().crossVectors(spine, UP).normalize().multiplyScalar(k % 2 === 0 ? 1 : -1);
      const twig = spine.clone().multiplyScalar(0.75).addScaledVector(side, random.range(0.45, 1.1));
      twig.y += random.range(-0.25, 0.42) - spec.droop * 0.3;
      twig.normalize();
      const twigLength = Math.min(1.9, (1 - u * 0.62) * length * 0.42) * random.range(0.65, 1.15);
      const end = origin.clone().addScaledVector(twig, twigLength);
      end.y -= twigLength * twigLength * 0.06;
      const flex = 0.3 + u * 0.55;
      const middle = origin.clone().lerp(end, 0.55);
      middle.y += twigLength * 0.05;
      addTube(
        mesh,
        [
          { position: origin, radius: base * lerp(0.38, 0.13, u), flex: 0.12 + u * u * 0.6, ao: 0.5 },
          { position: middle, radius: base * 0.12 + 0.004, flex: flex * 0.85, ao: 0.6 },
          { position: end, radius: 0.005, flex, ao: 0.75 },
        ],
        3,
        phase,
        random.range(0.5, 0.9),
      );

      spread(end, twig, flex, phase, 1);
      if (twigLength > 0.55) spread(origin.clone().lerp(end, random.range(0.45, 0.7)), twig, flex, phase, 0.9);
      if (twigLength > 0.95) spread(origin.clone().lerp(end, random.range(0.2, 0.42)), side.clone().addScaledVector(UP, 0.4), flex, phase, 0.86);
    }

    spread(points[steps].position, heading, 0.85, phase, 1.05);
  }

  return mesh.build();
};

const buildConifer = (spec: ConiferSpec): FoliageMesh => {
  const mesh = new MeshWriter();
  const random = new Random(spec.seed);
  const segments = 7;
  const bowX = random.range(-0.3, 0.3);
  const bowZ = random.range(-0.3, 0.3);
  const trunkAt = (h: number, out: Vector3): Vector3 => {
    const t = h / spec.height;

    return out.set(Math.sin(t * 2.6) * bowX, h, Math.sin(t * 2.1) * bowZ);
  };
  const points: TubePoint[] = [];

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    points.push({ position: trunkAt(t * spec.height, new Vector3()), radius: spec.trunk * lerp(1.06, 0.05, t), flex: t * t * 0.4, ao: lerp(0.8, 0.4, smoothstep(0, 0.25, t)) });
  }

  points[0].position.y = -0.5;
  addTube(mesh, points, 11, 0.5, 0, 0.03);
  addBase(mesh, random, { radius: spec.trunk * 1.05, height: spec.trunk * 3.4, roots: 6, reach: 2.3, repeat: barkRepeat(spec.trunk * 1.06), rank: 0.4, axis: trunkAt });

  const cells = [Spray.FirA, Spray.FirB, Spray.FirC];
  let h = spec.clear;
  let azimuth = random.range(0, 6.28);
  let whorl = 0;

  for (let dead = spec.clear * 0.4; dead < spec.clear; dead += 0.34) {
    const angle = random.range(0, 6.28);
    const origin = trunkAt(dead, new Vector3());
    const reach = spec.spread * random.range(0.2, 0.42);
    addTube(
      mesh,
      [
        { position: origin, radius: spec.trunk * 0.12, flex: 0, ao: 0.5 },
        { position: origin.clone().add(new Vector3(Math.cos(angle) * reach, -reach * 0.24, Math.sin(angle) * reach)), radius: 0.006, flex: 0.2, ao: 0.6 },
      ],
      3,
      0.5,
      0.55,
    );
  }

  while (h < spec.height - 0.15) {
    const t = (h - spec.clear) / (spec.height - spec.clear);
    const skirt = smoothstep(0, 0.1, t);
    const reach = Math.max(0.36, spec.spread * Math.pow(1 - t, 0.86) * lerp(0.74, 1, skirt) * lerp(0.8, 1.16, random.next()));
    const count = Math.max(4, Math.round(spec.perWhorl * lerp(1, 0.66, t)));

    for (let i = 0; i < count; i++) {
      azimuth += (Math.PI * 2) / count + random.range(-0.28, 0.28);
      if (random.next() < spec.sparse * (1 - t * 0.5)) continue;

      const needles = new Random(spec.seed * 131 + whorl * 977 + i * 13);
      const length = reach * needles.range(0.68, 1.16);
      const pitch = lerp(-0.04 - spec.droop * 0.32, 0.66, Math.pow(t, 1.4)) + needles.range(-0.16, 0.16);
      const direction = new Vector3(Math.cos(azimuth) * Math.cos(pitch), Math.sin(pitch), Math.sin(azimuth) * Math.cos(pitch));
      const origin = trunkAt(h + needles.range(-0.16, 0.16), new Vector3());
      const phase = needles.next();
      const facing = new Vector3(needles.range(-0.5, 0.5), 1, needles.range(-0.5, 0.5));
      const center = new Vector3(0, h - reach * 0.6, 0);
      const main = needles.next() * 0.45;

      addCard(mesh, {
        origin,
        direction,
        facing,
        length: length * 1.06,
        width: Math.max(0.42, length * lerp(0.62, 1.02, t)),
        cell: cells[Math.floor(needles.next() * 3) % 3],
        fold: needles.range(0.34, 0.66),
        droop: spec.droop * needles.range(0.45, 0.95),
        segments: 3,
        halves: 2,
        center,
        roundness: 0.5,
        ao: 0.2,
        tipAo: lerp(0.84, 1, t),
        flex: 0.35 + 0.35 * t,
        phase,
        mirror: needles.next() < 0.5,
        rank: main,
      });

      if (length < 0.7) continue;

      for (const sign of [-1, 1]) {
        for (let k = 0; k < (length > 1.5 ? 2 : 1); k++) {
          const at = needles.range(0.26, 0.42) + k * 0.26;
          const side = new Vector3(-Math.sin(azimuth), 0, Math.cos(azimuth)).multiplyScalar(sign);
          const from = origin.clone().addScaledVector(direction, length * at);
          from.y -= length * spec.droop * at * at * 0.42;
          addCard(mesh, {
            origin: from,
            direction: direction.clone().multiplyScalar(0.72).addScaledVector(side, needles.range(0.5, 0.85)).addScaledVector(UP, -0.18),
            facing: new Vector3(needles.range(-0.5, 0.5), 1, needles.range(-0.5, 0.5)),
            length: length * needles.range(0.4, 0.58) * (1 - k * 0.22),
            width: length * 0.34,
            cell: cells[Math.floor(needles.next() * 3) % 3],
            fold: 0.5,
            droop: spec.droop * 0.85,
            segments: 2,
            halves: 2,
            center,
            roundness: 0.5,
            ao: 0.44,
            tipAo: 0.96,
            flex: 0.5 + 0.3 * t,
            phase,
            mirror: sign > 0,
            rank: 0.45 + needles.next() * 0.47,
          });
        }
      }
    }

    h += spec.whorl * random.range(0.78, 1.2) * lerp(1, 0.5, t);
    whorl++;
  }

  addCard(mesh, {
    origin: trunkAt(spec.height - 0.55, new Vector3()),
    direction: UP,
    facing: new Vector3(1, 0, 0.2),
    length: 1.05,
    width: 0.42,
    cell: Spray.FirB,
    fold: 0.3,
    droop: 0,
    segments: 1,
    halves: 2,
    center: new Vector3(0, spec.height - 1.2, 0),
    roundness: 0.5,
    ao: 0.8,
    tipAo: 1,
    flex: 0.8,
    phase: 0.4,
    mirror: false,
    rank: 0,
  });

  return mesh.build();
};

const buildShrub = (spec: ShrubSpec): FoliageMesh => {
  const mesh = new MeshWriter();
  const random = new Random(spec.seed);
  const stems = new Random(spec.seed * 17 + 3);
  const center = new Vector3(0, spec.height * 0.3, 0);
  const lobes = Array.from({ length: 5 }, () => new Vector3(random.range(-0.5, 0.5) * spec.spread, 0, random.range(-0.5, 0.5) * spec.spread));

  for (let i = 0; i < spec.stems; i++) {
    const angle = (i / spec.stems) * Math.PI * 2 + stems.range(-0.4, 0.4);
    const out = stems.range(0.35, 0.85) * spec.spread;
    const rise = spec.height * stems.range(0.6, 0.95);
    addTube(
      mesh,
      [
        { position: new Vector3(Math.cos(angle) * 0.07, -0.15, Math.sin(angle) * 0.07), radius: 0.022 * spec.height * 0.6, flex: 0, ao: 0.3 },
        { position: new Vector3(Math.cos(angle) * out * 0.42, rise * 0.55, Math.sin(angle) * out * 0.42), radius: 0.014 * spec.height * 0.6, flex: 0.25, ao: 0.45 },
        { position: new Vector3(Math.cos(angle) * out, rise, Math.sin(angle) * out), radius: 0.005, flex: 0.6, ao: 0.8 },
      ],
      3,
      stems.next(),
      0.5 + (i / spec.stems) * 0.4,
    );
  }

  for (let i = 0; i < spec.cards; i++) {
    const angle = random.range(0, Math.PI * 2);
    const lift = Math.pow(random.next(), 0.75);
    const lobe = lobes[Math.floor(random.next() * 5) % 5];
    const shell = Math.sqrt(random.range(0.18, 1));
    const ring = Math.sqrt(1 - Math.pow(lift * 0.92, 2)) * shell;
    const origin = new Vector3(
      Math.cos(angle) * ring * spec.spread * 0.72 + lobe.x * 0.55,
      lerp(spec.low, 1, lift) * spec.height * lerp(0.75, 1, shell) * 0.78,
      Math.sin(angle) * ring * spec.spread * 0.72 + lobe.z * 0.55,
    );
    const outward = origin.clone().sub(center);
    outward.y = Math.max(outward.y, 0) + spec.height * 0.3;
    outward.normalize().add(new Vector3(random.range(-0.45, 0.45), random.range(-0.15, 0.5), random.range(-0.45, 0.45))).normalize();
    const size = spec.size * random.range(0.72, 1.28);
    const ao = lerp(0.16, 1, Math.pow(shell, 1.4) * lerp(0.36, 1, lift));

    addCard(mesh, {
      origin: origin.addScaledVector(outward, -size * 0.35),
      direction: outward,
      facing: new Vector3(random.range(-1, 1), random.range(0, 1), random.range(-1, 1)),
      length: size,
      width: size * 0.92,
      cell: spec.sprays[Math.floor(random.next() * spec.sprays.length) % spec.sprays.length],
      fold: random.range(0.15, 0.5),
      droop: 0.18,
      segments: 2,
      halves: 2,
      center,
      roundness: 0.7,
      ao: ao * 0.55,
      tipAo: Math.min(1, ao * 1.15),
      flex: 0.3 + 0.55 * lift,
      phase: random.next(),
      mirror: random.next() < 0.5,
      rank: random.next() * 0.92,
    });
  }

  return mesh.build();
};

const buildTimber = (spec: TimberSpec): FoliageMesh => {
  const mesh = new MeshWriter();
  const random = new Random(spec.seed);
  const points: TubePoint[] = [];

  if (spec.stump) {
    for (let k = 0; k <= 5; k++) {
      const t = k / 5;
      points.push({ position: new Vector3(t * 0.05, -0.3 + (spec.length + 0.3) * t, t * 0.03), radius: spec.girth * lerp(1.04, 0.98, t), flex: 0, ao: lerp(0.45, 0.95, t) });
    }

    points.push({ position: new Vector3(0.05, spec.length - 0.05, 0.03), radius: spec.girth * 0.1, flex: 0, ao: 0.55 });
    addTube(mesh, points, 16, 0.5, 0, 0.05);
    addBase(mesh, random, { radius: spec.girth * 1.03, height: spec.length * 0.82, roots: 7, reach: 3.2, repeat: barkRepeat(spec.girth * 1.04), rank: 0, axis: (height, out) => out.set(Math.min(height, spec.length) * 0.08, height, Math.min(height, spec.length) * 0.05) });

    return mesh.build();
  }

  const steps = 9;
  const at = (t: number): Vector3 => new Vector3((t - 0.5) * spec.length, spec.girth * 0.62 + Math.sin(t * 3 + 0.4) * 0.05, Math.sin(t * 4.2) * spec.length * 0.022);

  points.push({ position: at(0).add(new Vector3(0.06, 0, 0)), radius: spec.girth * 0.12, flex: 0, ao: 0.4 });

  for (let k = 0; k <= steps; k++) {
    const t = k / steps;
    points.push({ position: at(t), radius: spec.girth * lerp(1, 0.52, t) * random.range(0.95, 1.06), flex: 0, ao: 0.82 });
  }

  points.push({ position: at(1).add(new Vector3(-0.05, 0, 0)), radius: spec.girth * 0.06, flex: 0, ao: 0.4 });
  addTube(mesh, points, 11, 0.5, 0);

  for (let i = 0; i < 9; i++) {
    const t = random.range(0.2, 0.96);
    const angle = random.range(-0.5, 2.6);
    const origin = at(t);
    const reach = random.range(0.22, 1.15);
    const heading = new Vector3(random.range(0.2, 0.8), Math.sin(angle), Math.cos(angle)).normalize();
    addTube(
      mesh,
      [
        { position: origin, radius: spec.girth * 0.2, flex: 0, ao: 0.6 },
        { position: origin.clone().addScaledVector(heading, reach * 0.5), radius: spec.girth * 0.13, flex: 0, ao: 0.8 },
        { position: origin.clone().addScaledVector(heading, reach), radius: 0.008, flex: 0.05, ao: 0.9 },
      ],
      4,
      0.5,
      0.3 + i * 0.05,
    );
  }

  return mesh.build();
};

export const buildPlant = (spec: PlantSpec): FoliageMesh => {
  switch (spec.kind) {
    case 'broadleaf':
      return buildBroadleaf(spec);
    case 'conifer':
      return buildConifer(spec);
    case 'shrub':
      return buildShrub(spec);
    case 'timber':
      return buildTimber(spec);
  }
};
