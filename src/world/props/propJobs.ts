import { Vector3 } from 'three';
import { hash2 } from '../../core/math';
import { type Obstacle, ObstacleKind } from '../../core/types';
import { type CoursePoint, createFrame } from '../../road/course';
import type { Route } from '../../road/route';
import type { Job, JobOutput, JobSpan } from '../../stream/jobs';
import { type LegLayout, type Placement, layoutsBetween } from './layout';
import { CABLE_ANCHORS, DROP_ANCHORS, MODEL_INDEX, type ModelName, SHELTER_EAVE, SHELTER_INNER_LAMPS, SHELTER_LAMPS, SHELTER_WINDOWS, STATION_LAMPS, type Solid, WIRE_ANCHORS, traitsOf } from './models';
import { type Pose, applyPose, createPose, poseOf } from './pose';
import { ShadeBuilder, type ShadeData } from './shadeBuilder';
import { type NetData, WireBuilder, type WireData, buildNets } from './wireBuilder';

export interface ShelterData {
  glows: Float32Array;
  eave: Float32Array;
}

export interface PropChunkData {
  originX: number;
  originY: number;
  originZ: number;
  models: Uint8Array;
  poses: Float32Array;
  looks: Float32Array;
  ids: Int32Array;
  places: Float32Array;
  obstacles: Obstacle[];
  shade: ShadeData | null;
  wires: WireData | null;
  nets: NetData | null;
  shelter: ShelterData | null;
}

export const PROP_CHUNK = 128;

const NAMED = new Set<ModelName>(['townsign', 'townend', 'kmstone', 'sedan', 'van']);
const SHELTERS = new Set<ModelName>(['shelter', 'shelterb']);

const inside = (s: number, from: number, to: number): boolean => s >= from && s < to;

const SPAN_LIMIT = 64;
const REAL_SHELTER = -8.95;
const HIGH = 0.1;
const EDGE = 0.04;
const POST_RADIUS = 0.055;

const POST_RADII: Partial<Record<ModelName, number>> = {
  poleconcrete: 0.13,
  polelamp: 0.13,
  kmstone: 0.2,
  delineator: 0.062,
  netpost: 0.1,
  railpost: 0.095,
  cattlepost: 0.06,
};

class ObstacleWriter {
  readonly list: Obstacle[] = [];
  private readonly point = new Vector3();
  private readonly spot: CoursePoint = { s: 0, d: 0 };
  private readonly frame = createFrame();

  constructor(private readonly course: Route) {}

  add(placement: Placement, pose: Pose, id: number): void {
    const { kind, model, span } = placement;

    if (kind === null) return;

    const extra: Partial<Obstacle> = kind === ObstacleKind.Breakable ? { kind, id, strength: placement.strength } : { kind };
    const { solids } = traitsOf(model);

    if (solids) {
      for (const solid of solids) {
        this.solid(placement, pose, solid, kind === ObstacleKind.Breakable && span > 0 ? { kind: ObstacleKind.Solid } : extra);
      }

      return;
    }

    if (span > 0) {
      this.wall(placement, extra);
    } else {
      this.post(placement, extra);
    }
  }

  private solid(placement: Placement, pose: Pose, { x, z, halfX, halfZ, height, radius }: Solid, extra: Partial<Obstacle>): void {
    const { course, point, spot } = this;
    applyPose(pose, x, height, z, point);
    course.project(point.x, point.z, placement.s, spot);
    const { s, d } = spot;
    const rise = Math.max(HIGH, point.y - course.groundHeight(point.x, point.z, s));

    if (radius > 0) {
      this.list.push({ s, d, radius, height: rise, ...extra });

      return;
    }

    const { yaw } = course.frameAt(s, this.frame);
    const length = Math.hypot(pose[0], pose[2]) || 1;
    const alongS = (-Math.sin(yaw) * pose[0] - Math.cos(yaw) * pose[2]) / length;
    const alongD = (-Math.cos(yaw) * pose[0] + Math.sin(yaw) * pose[2]) / length;
    const box = { halfLength: Math.max(0.01, halfX - EDGE), halfWidth: Math.max(0.01, halfZ - EDGE), turn: Math.atan2(alongD, alongS) };
    this.list.push({ s, d, radius: EDGE, height: rise, box, ...extra });
  }

  private wall(placement: Placement, extra: Partial<Obstacle>): void {
    const { s, d, endD, span, model, reverse } = placement;
    const { spread = POST_RADIUS, height = 1.2, profile } = traitsOf(model);
    const steps = profile?.length ?? 1;

    for (let i = 0; i < steps; i++) {
      const at = (k: number): number => d + ((endD - d) * k) / steps;
      const top = profile?.[reverse ? steps - 1 - i : i] ?? height;
      this.list.push({ s: s + (span * i) / steps, d: at(i), endS: s + (span * (i + 1)) / steps, endD: at(i + 1), radius: spread, height: top, ...extra });
    }
  }

  private post(placement: Placement, extra: Partial<Obstacle>): void {
    const { s, d, model, linkS, linkD } = placement;
    const { height = 1 } = traitsOf(model);
    const radius = POST_RADII[model] ?? POST_RADIUS;
    const link = Number.isFinite(linkS) ? { endS: linkS, endD: linkD } : {};
    this.list.push({ s, d, ...link, radius, height, ...extra });
  }

  net(from: number, to: number, d: number): void {
    if (to - from > 1) this.list.push({ s: from, d, endS: to, endD: d, radius: 0.08, height: 3.4, kind: ObstacleKind.Rail });
  }
}

const stringPoles = (course: Route, layout: PropLayout, from: number, to: number, wires: WireBuilder): void => {
  const lines = layout.placements.filter((item) => item.model.startsWith('pole') && !item.lone);
  const here = createPose();
  const there = createPose();
  const a = new Vector3();
  const b = new Vector3();

  for (let i = 0; i < lines.length - 1; i++) {
    const pole = lines[i];
    const next = lines[i + 1];

    if (!inside(pole.s, from, to) || next.s - pole.s > SPAN_LIMIT || (!course.open && Math.sign(next.d) !== Math.sign(pole.d))) continue;

    poseOf(course, pole, here);
    poseOf(course, next, there);
    const starts = WIRE_ANCHORS[pole.model] ?? [];
    const ends = WIRE_ANCHORS[next.model] ?? [];

    for (let k = 0; k < Math.min(starts.length, ends.length); k++) {
      applyPose(here, ...starts[k], a);
      applyPose(there, ...ends[k], b);
      wires.add(a, b, 0.85 + 0.14 * k + 0.25 * hash2(Math.round(pole.s), k, 5), 0.007, 1, 12);
    }
  }

  for (const house of layout.placements) {
    const drop = DROP_ANCHORS[house.model];

    if (!drop || !inside(house.s, from, to)) continue;

    let best: Placement | null = null;

    for (const pole of lines) {
      if (Math.abs(pole.s - house.s) < Math.abs((best?.s ?? Infinity) - house.s)) best = pole;
    }

    if (!best || Math.abs(best.s - house.s) > 26 || Math.abs(house.d) > 30) continue;

    poseOf(course, best, here);
    poseOf(course, house, there);
    const anchors = WIRE_ANCHORS[best.model] ?? [];

    for (const k of [1, 2]) {
      applyPose(here, ...anchors[k], a);
      applyPose(there, drop[0] + (k - 1.5) * 0.3, drop[1], drop[2], b);
      wires.add(a, b, 0.55, 0.006, 0.7, 10);
    }
  }
};

const stringCables = (course: Route, layout: PropLayout, from: number, to: number, wires: WireBuilder): void => {
  const here = createPose();
  const there = createPose();
  const a = new Vector3();
  const b = new Vector3();
  const post = layout.placements.find((item) => item.model === 'railpost' || item.model === 'cattlepost');

  if (!post) return;

  for (const line of layout.cables) {
    const anchors = CABLE_ANCHORS[line.model] ?? [];
    const sample = { ...post, model: line.model, span: 0, aim: NaN, lift: 0, level: false };

    for (let i = 0; i < line.posts.length - 1; i++) {
      const start = line.posts[i];
      const end = line.posts[i + 1];

      if (!inside(start.s, from, to) || end.s - start.s > 5.2) continue;

      const turn = start.d >= 0 ? Math.PI / 2 : -Math.PI / 2;
      poseOf(course, { ...sample, ...start, turn }, here);
      poseOf(course, { ...sample, ...end, turn }, there);

      for (const anchor of anchors) {
        applyPose(here, ...anchor, a);
        applyPose(there, ...anchor, b);
        wires.add(a, b, line.sag, line.radius, 0, 3);
      }
    }
  }
};

const shelterData = (pose: Pose, model: ModelName, center: Vector3): ShelterData => {
  const point = new Vector3();
  const glows: number[] = [];

  const add = (anchor: readonly [number, number, number], size: number, power: number): void => {
    applyPose(pose, ...anchor, point).sub(center);
    glows.push(point.x, point.y, point.z, size, power);
  };

  if (model === 'station') {
    for (const lamp of STATION_LAMPS) {
      add(lamp, 1.3, 2.4);
    }

    return { glows: new Float32Array(glows), eave: new Float32Array(0) };
  }

  for (const lamp of [...SHELTER_LAMPS, ...SHELTER_INNER_LAMPS]) {
    add(lamp, 0.95, 3.6);
  }

  for (const window of SHELTER_WINDOWS) {
    add(window, 1.7, 1.1);
  }

  const eave = SHELTER_EAVE.flatMap((anchor) => applyPose(pose, ...anchor, point).sub(center).toArray());
  eave.push(pose[10] - center.y);

  return { glows: new Float32Array(glows), eave: new Float32Array(eave) };
};

type PropLayout = Pick<LegLayout, 'placements' | 'cables' | 'nets'>;

export const assembleProps = (course: Route, layouts: readonly PropLayout[], from: number, to: number, middle: number): JobOutput<PropChunkData> => {
  const center = course.toWorld((from + to) / 2, middle, new Vector3());
  const chunk = Math.round(from / PROP_CHUNK);
  const shade = new ShadeBuilder(course, center);
  const wires = new WireBuilder(center);
  const list: Placement[] = [];

  for (const layout of layouts) {
    for (const placement of layout.placements) {
      if (inside(placement.s + placement.span / 2, from, to)) list.push(placement);
    }

    stringPoles(course, layout, from, to, wires);
    stringCables(course, layout, from, to, wires);
  }

  const models = new Uint8Array(list.length);
  const poses = new Float32Array(list.length * 12);
  const looks = new Float32Array(list.length * 4);
  const ids = new Int32Array(list.length);
  const places = new Float32Array(list.length);
  const obstacles = new ObstacleWriter(course);
  const pose = createPose();
  let shelter: ShelterData | null = null;

  list.forEach((placement, i) => {
    const { model, paint, s } = placement;
    poseOf(course, placement, pose);
    models[i] = MODEL_INDEX[model];
    places[i] = s;

    for (let k = 0; k < 12; k++) {
      poses[i * 12 + k] = pose[k] - (k === 9 ? center.x : k === 10 ? center.y : k === 11 ? center.z : 0);
    }

    const code = NAMED.has(model) ? placement.code : Math.floor(hash2(Math.round(s * 7), Math.round(placement.d * 7), 5) * 1000);
    looks.set([paint?.[0] ?? 1, paint?.[1] ?? 1, paint?.[2] ?? 1, code * 4 + placement.shade], i * 4);

    if (SHELTERS.has(model)) {
      obstacles.add(placement, pose, 0);
      if (placement.d === REAL_SHELTER) shade.roof(s - 12, s + 12);
      shelter = shelterData(pose, model, center);

      return;
    }

    if (model === 'station' && !shelter) shelter = shelterData(pose, model, center);

    if (Math.abs(placement.endD - placement.d) <= Math.max(placement.span, 1)) shade.add(placement, pose);
    const id = placement.kind === ObstacleKind.Breakable ? chunk * 512 + i + 1 : 0;
    ids[i] = id;
    obstacles.add(placement, pose, id);
  });

  for (const layout of layouts) {
    for (const net of layout.nets) {
      obstacles.net(Math.max(net.from, from), Math.min(net.to, to), net.d);
    }
  }

  const result: PropChunkData = {
    originX: center.x + course.origin.x,
    originY: center.y,
    originZ: center.z + course.origin.z,
    models,
    poses,
    looks,
    ids,
    places,
    obstacles: obstacles.list,
    shade: shade.build(),
    wires: wires.build(),
    nets: buildNets(course, layouts.flatMap((layout) => layout.nets), from, to, center),
    shelter,
  };
  const transfer: Transferable[] = [models.buffer, poses.buffer, looks.buffer, ids.buffer, places.buffer];

  for (const part of [result.shade, result.wires, result.nets, result.shelter]) {
    if (!part) continue;

    for (const array of Object.values(part) as Float32Array[]) {
      transfer.push(array.buffer);
    }
  }

  return { result, transfer };
};

const props: Job<JobSpan, PropChunkData> = ({ course }, { from, to }) => assembleProps(course, layoutsBetween(course, from, to), from, to, 0);

export const propJobs = { props };
