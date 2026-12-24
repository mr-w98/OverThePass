import { Vector3 } from 'three';
import { ROAD, createFrame } from '../../road/course';
import type { Route } from '../../road/route';
import type { Placement } from './layout';
import { Fit, type ModelName, traitsOf } from './models';

export type Pose = Float64Array;

export const createPose = (): Pose => new Float64Array(12);

export interface Seat {
  y: number;
  tiltAlong: number;
  tiltFront: number;
  drop: number;
  rough: number;
}

export const createSeat = (): Seat => ({ y: 0, tiltAlong: 0, tiltFront: 0, drop: 0, rough: 0 });

const REAR_COVER = 0.75;
const SINK = 0.028;

const frame = createFrame();
const from = new Vector3();
const to = new Vector3();
const corner = new Vector3();
const front = new Vector3();
const up = new Vector3();
const along = new Vector3();
const rested = createSeat();

const face = (course: Route, s: number, turn: number): void => {
  course.frameAt(s, frame);
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  front.set(Math.sin(frame.yaw) * cos + Math.cos(frame.yaw) * sin, 0, Math.cos(frame.yaw) * cos - Math.sin(frame.yaw) * sin);
  along.set(front.z, 0, -front.x);
};

const RIM: readonly [number, number][] = [
  [-1, 1],
  [0, 1],
  [1, 1],
  [1, 0],
  [1, -1],
  [0, -1],
  [-1, -1],
  [-1, 0],
];

const restLevel = (course: Route, model: ModelName, center: Vector3, hint: number, out: Seat): Seat => {
  const { half = [0, 0], center: middle = [0, 0], settle } = traitsOf(model);
  let low = Infinity;
  let high = -Infinity;
  let frontLow = Infinity;
  let frontHigh = -Infinity;

  for (const [x, z] of RIM) {
    corner
      .copy(center)
      .addScaledVector(along, middle[0] + x * half[0])
      .addScaledVector(front, middle[1] + z * half[1]);
    const height = course.groundHeight(corner.x, corner.z, hint);
    low = Math.min(low, height);
    high = Math.max(high, height);

    if (z > 0) {
      frontLow = Math.min(frontLow, height);
      frontHigh = Math.max(frontHigh, height);
    }
  }

  out.y = settle === undefined ? Math.max(frontHigh + 0.02, high - REAR_COVER) : low + (high - low) * settle;
  out.tiltAlong = 0;
  out.tiltFront = 0;
  out.drop = high - low;
  out.rough = frontHigh - frontLow;

  return out;
};

const restSloped = (course: Route, model: ModelName, center: Vector3, hint: number, out: Seat): Seat => {
  const { half = [0, 0], center: middle = [0, 0], feet } = traitsOf(model);
  const points = feet ?? RIM.map(([x, z]): [number, number] => [middle[0] + x * half[0] * 0.92, middle[1] + z * half[1] * 0.92]);
  const heights = points.map(([x, z]) => {
    corner.copy(center).addScaledVector(along, x).addScaledVector(front, z);

    return course.groundHeight(corner.x, corner.z, hint);
  });
  const count = points.length;
  const mean = [0, 0, 0];

  points.forEach(([x, z], i) => {
    mean[0] += x / count;
    mean[1] += z / count;
    mean[2] += heights[i] / count;
  });

  let xx = 0;
  let zz = 0;
  let xh = 0;
  let zh = 0;

  points.forEach(([x, z], i) => {
    const rise = heights[i] - mean[2];
    xx += (x - mean[0]) ** 2;
    zz += (z - mean[1]) ** 2;
    xh += (x - mean[0]) * rise;
    zh += (z - mean[1]) * rise;
  });

  out.tiltAlong = xh / Math.max(xx, 1e-6);
  out.tiltFront = zh / Math.max(zz, 1e-6);
  let lowest = Infinity;
  let highest = -Infinity;

  points.forEach(([x, z], i) => {
    const rest = heights[i] - x * out.tiltAlong - z * out.tiltFront;
    lowest = Math.min(lowest, rest);
    highest = Math.max(highest, rest);
  });

  out.y = lowest - SINK;
  out.drop = Math.hypot(out.tiltAlong, out.tiltFront);
  out.rough = highest - lowest;

  return out;
};

export const seatOf = (course: Route, model: ModelName, s: number, d: number, turn: number, out: Seat): Seat => {
  course.toWorld(s, d, from);
  face(course, s, turn);

  return traitsOf(model).fit === Fit.Slope ? restSloped(course, model, from, s, out) : restLevel(course, model, from, s, out);
};

const write = (out: Pose, x: Vector3, y: Vector3, z: Vector3, at: Vector3): Pose => {
  out[0] = x.x;
  out[1] = x.y;
  out[2] = x.z;
  out[3] = y.x;
  out[4] = y.y;
  out[5] = y.z;
  out[6] = z.x;
  out[7] = z.y;
  out[8] = z.z;
  out[9] = at.x;
  out[10] = at.y;
  out[11] = at.z;

  return out;
};

export const poseOf = (course: Route, placement: Placement, out: Pose = createPose()): Pose => {
  const { s, d, span } = placement;

  if (span > 0) {
    course.toWorld(s, d, from);
    course.toWorld(s + span, placement.endD, to);

    if (placement.reverse) {
      corner.copy(from);
      from.copy(to);
      to.copy(corner);
    }

    along.subVectors(to, from);
    front.set(-along.z, 0, along.x).normalize();
    along.divideScalar(traitsOf(placement.model).length ?? span);
    from.y += placement.lift;
    up.set(0, 1, 0);

    return write(out, along, up, front, from);
  }

  let { tiltForward, tiltSide } = placement;

  if (placement.level) {
    seatOf(course, placement.model, s, d, placement.turn, rested);
    from.y = rested.y;
    tiltForward -= rested.tiltFront;
    tiltSide -= rested.tiltAlong;
  } else {
    course.toWorld(s, d, from);
    face(course, s, placement.turn);
  }

  if (Number.isFinite(placement.aim)) {
    course.toWorld(placement.aim, -ROAD.laneWidth / 2, to);
    front.set(to.x - from.x, 0, to.z - from.z).normalize();
    along.set(front.z, 0, -front.x);
  }

  from.y += placement.lift;
  up.set(0, 1, 0).addScaledVector(front, tiltForward).addScaledVector(along, tiltSide).normalize();
  front.addScaledVector(up, -front.dot(up)).normalize();
  along.crossVectors(up, front);

  return write(out, along, up, front, from);
};

export const applyPose = (pose: Pose, x: number, y: number, z: number, out: Vector3): Vector3 => {
  return out.set(
    pose[0] * x + pose[3] * y + pose[6] * z + pose[9],
    pose[1] * x + pose[4] * y + pose[7] * z + pose[10],
    pose[2] * x + pose[5] * y + pose[8] * z + pose[11],
  );
};
