import { type BufferGeometry, Matrix4, type Mesh, Quaternion, Vector3 } from 'three';
import { hash2, lerp, smoothstep } from '../../../core/math';
import type { LiveStone } from '../../../road/events/types';
import { LitterBed } from '../Litter';
import { Piece } from '../pieces';
import { type Gully, RunOff } from '../RunOff';
import { discShade } from '../shadePatch';
import { EventScene, type Moment, headingAt } from './Scene';

const PEBBLES = [Piece.PebbleA, Piece.PebbleB, Piece.PebbleC, Piece.PebbleD];
const BIG = 0.3;
const SEAT = 0.86;
const TRIM = 0.96;
const BEDDED = 0.07;
const SLOWING = 1.5;
const FLAT = 0.93;
const FACES = 7;
const WET_STONE = 1.7;
const GRIT_REACH = 64;
const SCATTERED = 30;
const GRIT = 900;
const SLOPE_TOP = 15.5;
const RILLS = [
  { back: 41, half: 0.7 },
  { back: 29, half: 0.9 },
  { back: 17, half: 1.2 },
  { back: 6, half: 1.5 },
];
const STONE_TINTS: readonly (readonly [number, number, number])[] = [
  [0.26, 0.25, 0.235],
  [0.17, 0.16, 0.15],
  [0.36, 0.35, 0.33],
  [0.12, 0.1, 0.085],
];
const UP = new Vector3(0, 1, 0);
const PROBE = 0.35;
const QUIET = 0.13;

interface Rock {
  readonly slot: number;
  readonly scale: number;
  readonly hull: Float32Array;
  readonly faces: readonly Vector3[];
  bed: Vector3 | null;
  hits: number;
  quiet: number;
  settled: boolean;
}

const hullOf = (geometry: BufferGeometry): Float32Array => {
  const { array } = geometry.attributes.position;
  const seen = new Set<string>();
  const list: number[] = [];

  for (let i = 0; i < array.length; i += 3) {
    const key = `${Math.round(array[i] * 200)}:${Math.round(array[i + 1] * 200)}:${Math.round(array[i + 2] * 200)}`;
    if (seen.has(key)) continue;

    seen.add(key);
    list.push(array[i], array[i + 1], array[i + 2]);
  }

  return Float32Array.from(list);
};

const girthOf = (hull: Float32Array): number => {
  let sum = 0;

  for (let i = 0; i < hull.length; i += 3) {
    sum += Math.hypot(hull[i], hull[i + 1], hull[i + 2]);
  }

  return sum / (hull.length / 3);
};

interface Shape {
  points: Float32Array;
  girth: number;
  faces: Vector3[];
}

const facesOf = ({ attributes, index }: BufferGeometry): Vector3[] => {
  const { position } = attributes;
  const faces: { way: Vector3; area: number }[] = [];
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();

  for (let i = 0; i < (index?.count ?? 0); i += 3) {
    a.fromBufferAttribute(position, index?.getX(i) ?? 0);
    b.fromBufferAttribute(position, index?.getX(i + 1) ?? 0).sub(a);
    c.fromBufferAttribute(position, index?.getX(i + 2) ?? 0).sub(a);
    b.cross(c);
    const area = b.length();
    if (area < 1e-9) continue;

    b.divideScalar(area);
    const known = faces.find(({ way }) => way.dot(b) > FLAT * way.length());

    if (known) {
      known.way.addScaledVector(b, area);
      known.area += area;
    } else {
      faces.push({ way: b.clone().multiplyScalar(area), area });
    }
  }

  return faces
    .sort((one, other) => other.area - one.area)
    .slice(0, FACES)
    .map(({ way }) => way.normalize());
};

const hulls = new WeakMap<BufferGeometry, Shape>();

const shapeOf = (geometry: BufferGeometry): Shape => {
  const known = hulls.get(geometry);
  if (known) return known;

  const points = hullOf(geometry);
  const shape = { points, girth: girthOf(points), faces: facesOf(geometry) };
  hulls.set(geometry, shape);

  return shape;
};

export const studyRocks = (solids: ReadonlyMap<Piece, readonly BufferGeometry[]>): void => {
  for (const piece of [Piece.Boulder, ...PEBBLES]) {
    shapeOf((solids.get(piece) as readonly BufferGeometry[])[0]);
  }
};

export class RocksScene extends EventScene {
  protected readonly steps = [(): boolean => this.stock(), (): boolean => this.scar(), (): boolean => this.strew(), (): boolean => this.sprinkle(), (): boolean => this.soak()];

  private readonly rocks: Rock[] = [];
  private readonly size = new Vector3();
  private readonly spot = new Vector3();
  private readonly turned = new Matrix4();
  private readonly way = new Vector3();
  private readonly here = new Vector3();
  private readonly along = new Vector3();
  private readonly aside = new Vector3();
  private readonly floor = new Vector3(0, 1, 0);
  private readonly down = new Vector3();
  private readonly laid = new Quaternion();
  private readonly pose = new Quaternion();
  private shade: Mesh | null = null;
  private bed: LitterBed | null = null;
  private readonly gullies = this.rills();
  private readonly run = new RunOff(this.tools.course, {
    seed: this.event.seed & 0xffffff,
    side: Math.sign(this.event.stones[0].startD),
    top: SLOPE_TOP,
    gullies: this.gullies,
    pause: 0.24,
    force: 0.85,
  });

  private rills(): Gully[] {
    const [{ restS }] = this.event.stones;
    const seed = this.event.seed & 0xffff;

    return RILLS.map(({ back, half }, i) => ({ s: restS - back + (hash2(seed, i, 51) - 0.5) * 3, half: half * lerp(0.8, 1.2, hash2(seed, i, 52)) }));
  }

  private soak(): boolean {
    const mesh = this.run.advance(this.tools.water);
    if (!mesh) return false;

    this.attachAt(mesh, this.run.grid.origin);

    return true;
  }

  private stock(): boolean {
    const { pieces, solids } = this.tools;

    this.event.stones.forEach(({ radius }, i) => {
      const piece = radius > BIG ? Piece.Boulder : PEBBLES[i % PEBBLES.length];
      const shape = shapeOf((solids.get(piece) as readonly BufferGeometry[])[0]);
      const slot = this.place(piece, this.matrix.identity());
      pieces.setLook(slot, 1, 1, 1, WET_STONE);
      pieces.show(slot, false);
      this.rocks.push({ slot, scale: (radius * TRIM) / shape.girth, hull: shape.points, faces: shape.faces, bed: null, hits: 0, quiet: 0, settled: false });
    });

    this.shade = this.darken(discShade(1, 0.88));
    this.shade.visible = false;

    return true;
  }

  private scar(): boolean {
    const { course } = this.tools;
    const [{ startS, startD, restS }] = this.event.stones;
    const seed = this.event.seed & 0xffff;
    const side = Math.sign(startD);

    for (const [i, reach] of [5.6, 7.4].entries()) {
      const s = restS + (startS - restS) * (0.45 + 0.25 * i) + (hash2(seed, i, 31) - 0.5) * 1.6;
      course.toWorld(s, side * reach, this.spot);
      this.turned.makeRotationY(hash2(seed, i, 32) * 6);
      this.turned.setPosition(this.spot.x, this.spot.y - 0.05, this.spot.z);
      this.place(Piece.Rubble, this.matrix.copy(this.turned).scale(this.size.setScalar(0.7 + 0.35 * hash2(seed, i, 33))));
    }

    course.toWorld(startS, startD + side * 0.5, this.spot);
    this.turned.makeRotationY(headingAt(course, startS) + hash2(seed, 5, 32) * 0.5);
    this.turned.setPosition(this.spot.x, this.spot.y - 0.2, this.spot.z);
    this.place(Piece.Rubble, this.matrix.copy(this.turned).scale(this.size.set(0.62, 0.7, 0.8)));

    return true;
  }

  private strew(): boolean {
    const { course } = this.tools;
    const [{ restS, startD }] = this.event.stones;
    const seed = this.event.seed & 0xffff;
    const side = Math.sign(startD);
    const roll = (i: number, salt: number): number => hash2(seed + i * 3, salt, 41);
    const turn = new Quaternion();

    for (let i = 0; i < SCATTERED; i++) {
      const s = restS - 2 - GRIT_REACH * roll(i, 1) ** 1.35;
      const d = side * lerp(3.9, -3.3, roll(i, 2) ** 1.5);
      const radius = lerp(0.02, 0.062, roll(i, 3) ** 2);
      course.toWorld(s, d, this.spot);
      this.spot.y += radius * 0.45;
      turn.setFromAxisAngle(this.way.set(roll(i, 4) - 0.5, roll(i, 5) - 0.5, roll(i, 6) - 0.5).normalize(), roll(i, 7) * 6);
      const slot = this.place(PEBBLES[i % PEBBLES.length], this.matrix.compose(this.spot, turn, this.size.setScalar(radius)));
      this.tools.pieces.setLook(slot, 1, 1, 1, WET_STONE);
    }

    return true;
  }

  private sprinkle(): boolean {
    const [{ restS, startS, startD }] = this.event.stones;
    const side = Math.sign(startD);
    const { gullies } = this;
    this.bed ??= new LitterBed(this.tools.course, this.origin, {
      seed: this.event.seed & 0xffffff,
      count: GRIT,
      tints: STONE_TINTS,
      small: 0.008,
      large: 0.038,
      lay(random) {
        if (random.next() < 0.26) return { s: startS + (random.next() + random.next() - 1) * 1.5, d: side * lerp(Math.abs(startD) + 1.6, 5.2, random.next() ** 1.4) };

        const over = random.next() ** 1.7;
        const d = side * lerp(4.3, -2.8, over);
        if (random.next() < 0.3) return { s: restS + 3 - GRIT_REACH * random.next() ** 1.4, d };

        const { s, half } = gullies[Math.floor(random.next() * gullies.length)];

        return { s: s + (random.next() + random.next() - 1) * half * lerp(1, 2.6, over), d };
      },
    });
    const mesh = this.bed.advance(this.tools.litter);
    if (!mesh) return false;

    this.attach(mesh);

    return true;
  }

  private lean(stone: LiveStone): Vector3 {
    const { course } = this.tools;
    const { here, along, aside, floor } = this;
    course.toWorld(stone.s, stone.d, here);
    course.toWorld(stone.s + PROBE, stone.d, along).sub(here);
    course.toWorld(stone.s, stone.d + PROBE, aside).sub(here);
    floor.crossVectors(along, aside).normalize();

    return floor.y < 0 ? floor.negate() : floor;
  }

  private depthOf(hull: Float32Array, turn: Quaternion): number {
    const { x, y, z } = this.way.copy(this.floor).applyQuaternion(this.laid.copy(turn).conjugate());
    let low = 0;

    for (let i = 0; i < hull.length; i += 3) {
      low = Math.min(low, hull[i] * x + hull[i + 1] * y + hull[i + 2] * z);
    }

    return -low / Math.max(this.floor.y, 0.4);
  }

  private bedded(rock: Rock, stone: LiveStone): Quaternion {
    if (stone.speed > SLOWING) {
      rock.bed = null;

      return stone.turn;
    }

    if (!rock.bed) {
      let best = rock.faces[0];
      let depth = -Infinity;

      for (const face of rock.faces) {
        const low = -this.way.copy(face).applyQuaternion(stone.turn).dot(this.floor);
        if (low <= depth) continue;

        depth = low;
        best = face;
      }

      rock.bed = best;
    }

    this.way.copy(rock.bed).applyQuaternion(stone.turn);
    this.laid.setFromUnitVectors(this.way, this.down.copy(this.floor).negate()).multiply(stone.turn);

    return this.pose.copy(stone.turn).slerp(this.laid, smoothstep(SLOWING, 0.12, stone.speed));
  }

  private follow(rock: Rock, stone: LiveStone): void {
    const { pieces } = this.tools;
    const { position, radius } = stone;
    this.lean(stone);
    const turn = this.bedded(rock, stone);
    const drop = this.depthOf(rock.hull, turn) * rock.scale - radius * SEAT;
    this.spot.set(position.x, position.y + drop - radius * BEDDED, position.z);
    pieces.setMatrix(rock.slot, this.matrix.compose(this.spot, turn, this.size.setScalar(rock.scale)));
  }

  update({ live, state, dt }: Moment): void {
    const { pieces, spatter } = this.tools;
    this.run.spray(spatter, state.s, dt);
    if (!live) return;

    live.stones.forEach((stone, i) => {
      const rock = this.rocks[i];
      if (!rock) return;

      pieces.show(rock.slot, stone.shown);
      if (!stone.shown || (rock.settled && !stone.moving)) return;

      this.follow(rock, stone);
      rock.settled = !stone.moving;

      if (i === 0) this.cast(stone);
      rock.quiet -= dt;
      if (stone.hits === rock.hits || rock.quiet > 0) return;

      rock.hits = stone.hits;
      if (Math.abs(stone.d) > 4.4 || stone.force < 0.45) return;

      rock.quiet = QUIET;

      this.spot.set(stone.position.x, stone.position.y - stone.radius * SEAT + 0.02, stone.position.z);
      spatter.throw(this.spot, Math.max(0.12, stone.radius * 1.1), i === 0 ? Math.min(1.9, 0.7 + stone.force * 0.4) : Math.min(1.1, 0.42 + stone.force * 0.2));
    });
  }

  private cast(stone: LiveStone): void {
    const { shade } = this;
    if (!shade) return;

    shade.visible = true;
    shade.position.set(stone.position.x, stone.position.y - stone.radius * SEAT + lerp(0.014, 0.045, smoothstep(4, 6, Math.abs(stone.d))), stone.position.z);
    shade.quaternion.setFromUnitVectors(UP, this.floor);
    shade.scale.setScalar(stone.radius * 1.55);
    shade.updateMatrix();
  }

  override shift(dx: number, dy: number, dz: number): void {
    const { shade } = this;
    const [x, y, z] = shade ? shade.position.toArray() : [0, 0, 0];
    super.shift(dx, dy, dz);
    if (!shade) return;

    shade.position.set(x + dx, y + dy, z + dz);
    shade.updateMatrix();
  }
}
