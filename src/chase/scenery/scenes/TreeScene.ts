import { type BufferGeometry, Matrix4, Vector3 } from 'three';
import { clamp, hash2, lerp, smoothstep } from '../../../core/math';
import { type EventPart, PartName, type RoadEvent } from '../../../road/events/types';
import { LeafCluster } from '../Foliage';
import { LitterBed } from '../Litter';
import { Leafage, Piece } from '../pieces';
import { drapeShade } from '../shadePatch';
import { EventScene, type Moment, type SceneTools, headingAt, returnedLight, spanMatrix } from './Scene';

const TRUNK_FROM = 0.25;
const TRUNK_SPAN = 8.55;
const STUMP_TOP = 0.98;
const CROWN_AT = 0.55;
const CROWN_HEIGHT = 2.2;
const TWIGS: readonly Leafage[] = [Leafage.TwigLong, Leafage.TwigMiddle, Leafage.TwigShort];
const LENGTHS = [1.7, 1.25, 0.95];
const STIFF = 62;
const DAMPING = 3.4;
const FALL = 9.81;
const FLAT = Math.PI / 2;
const LEAVES = 1150;
const FALLEN = 34;
const STREWN = 78;
const FRESH = new Vector3(1, 0.8, 0.56);
const BREAK_GLINT = 0.4;

interface Hanging {
  readonly cluster: LeafCluster;
  readonly index: number;
  readonly home: Vector3;
  readonly scale: number;
  readonly seed: number;
  readonly yaw: number;
  readonly part: number;
  readonly low: number;
  readonly sprig: boolean;
  bendX: number;
  bendZ: number;
  rateX: number;
  rateZ: number;
  drop: number;
  falling: number;
  brushed: boolean;
}

const stemHeight = (x: number): number => {
  const t = clamp(x / 10.6, 0, 1);

  return 2.05 * t + 0.35 * Math.sin(t * 3.1) * t + 0.05 * Math.sin(t * 13);
};

const stemAside = (x: number): number => {
  const t = clamp(x / 10.6, 0, 1);

  return 0.22 * Math.sin(t * 4.1) + 0.25 * t * t;
};

export class TreeScene extends EventScene {
  protected readonly steps = [(): boolean => this.fell(), (): boolean => this.hang(), (): boolean => this.scatter(), (): boolean => this.drop(), (): boolean => this.ground()];

  private readonly clusters: LeafCluster[] = [];
  private readonly boughs: Hanging[] = [];
  private readonly point = new Vector3();
  private readonly end = new Vector3();
  private readonly drip = new Vector3();
  private readonly breaks: Vector3[] = [];
  private bed: LitterBed | null = null;
  private readonly trunk: EventPart;
  private readonly stump: EventPart;
  private readonly support: EventPart;

  constructor(event: RoadEvent, tools: SceneTools) {
    super(event, tools);
    const find = (name: PartName): EventPart => event.parts.find((part) => part.name === name) as EventPart;
    this.trunk = find(PartName.Trunk);
    this.stump = find(PartName.Stump);
    this.support = find(PartName.Support);
  }

  private get outward(): number {
    return headingAt(this.tools.course, this.trunk.s) + (this.event.side > 0 ? Math.PI : 0);
  }

  private fell(): boolean {
    const { course } = this.tools;
    const { trunk, stump, support, point, end, matrix } = this;
    course.toWorld(trunk.s, trunk.d, point);
    point.y += trunk.radius * 0.94;
    course.toWorld(trunk.endS, trunk.endD, end);
    course.toWorld(stump.s, stump.d, this.drip);
    end.y = Math.max(end.y + trunk.endRadius, this.drip.y + STUMP_TOP);
    const stretch = point.distanceTo(end) / TRUNK_SPAN;
    spanMatrix(point, end, stretch, 1, 0.4, matrix);
    matrix.multiply(new Matrix4().makeTranslation(-TRUNK_FROM, 0, 0));
    this.place(Piece.Trunk, matrix);
    this.breaks.push(point.clone());

    matrix.makeRotationY(hash2(this.event.seed & 0xffff, 3, 9) * 6);
    matrix.setPosition(this.drip.x, this.drip.y - 0.04, this.drip.z);
    this.place(Piece.Stump, matrix);

    const inward = this.outward + Math.PI;
    course.toWorld(support.s, support.d, point);
    matrix.makeRotationY(inward);
    matrix.setPosition(point.x, point.y, point.z);
    this.place(Piece.Stand, matrix);
    this.stand(Leafage.Stand, point, inward, 9);

    course.toWorld(trunk.s, CROWN_AT * this.event.side, point);
    point.y += CROWN_HEIGHT;
    matrix.makeRotationY(inward);
    matrix.setPosition(point.x, point.y, point.z);
    this.place(Piece.Crown, matrix);
    this.breaks.push(point.clone());
    this.stand(Leafage.Crown, point, inward, 14);

    return true;
  }

  private stand(leafage: Leafage, at: Vector3, yaw: number, reach: number): void {
    const cluster = this.cluster(leafage, 1, reach, false);
    cluster.setPlace(0, at.x, at.y, at.z, yaw);
    cluster.setShape(0, 1, 0, 0, hash2(this.event.seed & 0xffff, reach, 4));
    cluster.center(at);
  }

  private cluster(leafage: Leafage, count: number, reach: number, hanging: boolean): LeafCluster {
    const source = this.tools.leaves.get(leafage) as BufferGeometry;
    const cluster = new LeafCluster(source, hanging ? this.tools.hanging : this.tools.standing, count, reach);
    this.clusters.push(cluster);
    this.tools.show(cluster.mesh);

    return cluster;
  }

  private hang(): boolean {
    const { course } = this.tools;
    const { event, trunk, matrix, point, end } = this;
    const seed = event.seed & 0xffff;
    const list = event.parts.map((part, i) => ({ part, i })).filter(({ part }) => part.name === PartName.Branch || part.name === PartName.Twig);
    const kinds = TWIGS.map((_, kind) => list.filter((_item, k) => k % TWIGS.length === kind));
    const inward = this.outward + Math.PI;

    kinds.forEach((members, kind) => {
      if (members.length === 0) return;

      const cluster = this.cluster(TWIGS[kind], members.length, 6, true);
      course.toWorld(trunk.s, 0, point);
      point.y += 1.8;
      cluster.center(point);

      members.forEach(({ part, i }, index) => {
        const sprig = part.name === PartName.Twig;
        course.toWorld(part.s, part.d, point);
        const ground = point.y;

        if (sprig) {
          point.y += trunk.radius * 1.5;
        } else {
          const along = CROWN_AT - part.d * event.side;
          const aside = stemAside(along);
          course.toWorld(trunk.s, CROWN_AT * event.side, end);
          end.y += CROWN_HEIGHT + stemHeight(along);
          end.x += Math.cos(inward) * along - Math.sin(inward) * aside;
          end.z += -Math.sin(inward) * along - Math.cos(inward) * aside;
          point.y = end.y - 0.06 - 0.1 * hash2(seed, i, 6);
          this.place(Piece.Limb, spanMatrix(end, point, end.distanceTo(point), 1, hash2(seed, i, 7) * 6, matrix));
        }

        const hung = sprig ? part.height : point.y - ground - part.halfLength;
        this.boughs.push({
          cluster,
          index,
          home: point.clone(),
          scale: clamp(hung / LENGTHS[kind], 0.4, 1.35),
          seed: hash2(seed, i, 8),
          yaw: part.turn,
          part: i,
          low: ground + 0.03,
          sprig,
          bendX: 0,
          bendZ: 0,
          rateX: 0,
          rateZ: 0,
          drop: 0,
          falling: 0,
          brushed: false,
        });
      });
    });

    for (const bough of this.boughs) {
      this.pose(bough);
    }

    return true;
  }

  private pose(bough: Hanging): void {
    const { cluster, index, home, scale, seed, yaw, drop, sprig } = bough;
    let { bendX, bendZ } = bough;

    if (sprig && bough.falling === 0) {
      bendX += Math.sin(yaw) * 2.7;
      bendZ += Math.cos(yaw) * 2.7;
    }

    cluster.setPlace(index, home.x, home.y - drop, home.z, yaw);
    cluster.setShape(index, scale, bendX, bendZ, seed);
  }

  private scatter(): boolean {
    const { event, trunk } = this;
    const { side } = event;
    this.bed ??= new LitterBed(this.tools.course, this.origin, {
      seed: event.seed & 0xffffff,
      count: LEAVES,
      lay(random) {
        const before = random.next() < 0.72;
        const s = before ? trunk.s - STREWN * random.next() ** 2.1 : trunk.s + random.range(0, 7);
        const wide = random.next();

        return { s, d: before && wide < 0.45 ? random.range(-3.5, 3.5) : -side * lerp(-4.6, 4.4, random.next()) };
      },
    });
    const mesh = this.bed.advance(this.tools.litter);
    if (!mesh) return false;

    this.attach(mesh);

    return true;
  }

  private drop(): boolean {
    const { event, trunk } = this;
    const cluster = this.cluster(Leafage.TwigShort, FALLEN, STREWN * 0.55, true);
    this.tools.course.toWorld(trunk.s - STREWN / 2, 0, this.point);
    cluster.center(this.point);

    for (let i = 0; i < cluster.count; i++) {
      const roll = (salt: number): number => hash2(event.seed & 0xffff, i * 5 + salt, 12);
      this.tools.course.toWorld(trunk.s - 2.5 - STREWN * roll(1) ** 1.6, lerp(-3.3, 3.3, roll(2)), this.point);
      const turn = roll(3) * Math.PI * 2;
      cluster.setPlace(i, this.point.x, this.point.y + 0.035, this.point.z, roll(4) * 6);
      cluster.setShape(i, lerp(0.26, 0.74, roll(5)), Math.sin(turn) * FLAT, Math.cos(turn) * FLAT, roll(6));
    }

    return true;
  }

  private ground(): boolean {
    const { trunk, stump, support } = this;
    const { course } = this.tools;
    const turn = Math.atan2(trunk.endD - trunk.d, trunk.endS - trunk.s);
    const reach = Math.hypot(3.4 - Math.abs(trunk.d), 0) / 2;
    this.darken(drapeShade(course, this.origin, { s: trunk.s + Math.cos(turn) * reach, d: trunk.d + Math.sin(turn) * reach, turn, halfLength: reach + 0.35, halfWidth: 0.1, soft: 0.34, dark: 0.85 }));

    for (const { s, d } of [stump, support]) {
      this.darken(drapeShade(course, this.origin, { s, d, turn: 0, halfLength: 0.24, halfWidth: 0.24, soft: 0.5, dark: 0.8 }));
    }

    return true;
  }

  update({ live, state, weather, dt }: Moment): void {
    this.breaks.forEach((spot, i) => {
      const shimmer = 0.8 + 0.2 * Math.sin(weather.time * 2.3 + i * 2.1);
      this.tools.flares.add(spot, 0.75, FRESH, BREAK_GLINT * shimmer * returnedLight(spot, state), 0.8);
    });

    if (this.boughs.length === 0 || dt <= 0) return;

    const step = Math.min(dt, 0.04);
    const near = Math.abs(state.s - this.trunk.s) < 14;

    for (const bough of this.boughs) {
      const part = live?.parts[bough.part];

      if (part?.snapped && bough.falling === 0) {
        bough.falling = 0.001;
        this.tools.spatter.throw(bough.home, 0.12, 0.5);
      }

      if (bough.falling > 0) {
        this.collapse(bough, step);
        continue;
      }

      if (!near && Math.abs(bough.bendX) + Math.abs(bough.bendZ) + Math.abs(bough.rateX) + Math.abs(bough.rateZ) < 0.004) continue;

      this.sway(bough, state, part?.touched ?? false, step);
    }
  }

  private collapse(bough: Hanging, dt: number): void {
    const limit = bough.home.y - bough.low;
    if (bough.drop >= limit) return;

    bough.falling += FALL * dt;
    bough.drop = Math.min(limit, bough.drop + bough.falling * dt);
    const lying = smoothstep(0, limit, bough.drop);
    bough.bendX = Math.sin(bough.yaw) * lerp(2.4, FLAT, lying);
    bough.bendZ = Math.cos(bough.yaw) * lerp(2.4, FLAT, lying);
    this.pose(bough);
  }

  private sway(bough: Hanging, state: Moment['state'], touched: boolean, dt: number): void {
    const dx = bough.home.x - state.position.x;
    const dz = bough.home.z - state.position.z;
    const aheadX = -Math.sin(state.yaw);
    const aheadZ = -Math.cos(state.yaw);
    const along = dx * aheadX + dz * aheadZ;
    const across = dx * -aheadZ + dz * aheadX;
    const push = (1 - smoothstep(0.32, 0.85, Math.abs(across))) * smoothstep(-1.5, -0.2, along) * (1 - smoothstep(0.7, 1.15, along));
    const aim = push * lerp(0.7, 1.25, smoothstep(3, 18, state.speed));
    const shove = push * Math.sign(across || 1) * 0.35;
    const goalX = aheadX * aim - aheadZ * shove;
    const goalZ = aheadZ * aim + aheadX * shove;
    const stiff = STIFF * (1 + push * 6);
    bough.rateX += ((goalX - bough.bendX) * stiff - bough.rateX * DAMPING * (1 + push * 5)) * dt;
    bough.rateZ += ((goalZ - bough.bendZ) * stiff - bough.rateZ * DAMPING * (1 + push * 5)) * dt;
    bough.bendX = clamp(bough.bendX + bough.rateX * dt, -1.6, 1.6);
    bough.bendZ = clamp(bough.bendZ + bough.rateZ * dt, -1.6, 1.6);

    if (touched && !bough.brushed) {
      bough.brushed = true;
      this.drip.set(bough.home.x, state.position.y + 1.35, bough.home.z);
      this.tools.spatter.throw(this.drip, 0.34, 0.75);
    }

    this.pose(bough);
  }

  override shift(dx: number, dy: number, dz: number): void {
    super.shift(dx, dy, dz);

    for (const cluster of this.clusters) {
      cluster.shift(dx, dy, dz);
    }

    for (const spot of this.breaks) {
      spot.x += dx;
      spot.y += dy;
      spot.z += dz;
    }

    for (const bough of this.boughs) {
      bough.home.x += dx;
      bough.home.y += dy;
      bough.home.z += dz;
    }
  }

  override dispose(): void {
    super.dispose();

    for (const cluster of this.clusters) {
      cluster.dispose();
    }

    this.clusters.length = 0;
    this.boughs.length = 0;
  }
}
