import { Vector3 } from 'three';
import type { Job, JobSpan } from '../stream/jobs';
import { type CourseFrame, createFrame } from './course';
import { letteringOf } from './lettering';
import { LETTER_FIELD, bakeLetterField } from './letteringField';
import { ROAD_MAP, type RoadLayer, bakeRoadLayer } from './roadMap';

export const ROAD_CHUNK = 50;
export const ROAD_COLUMNS = [-1, -0.86, -0.72, -0.58, -0.44, -0.3, -0.16, 0, 0.16, 0.3, 0.44, 0.58, 0.72, 0.86, 1];

export interface RoadChunkData {
  originX: number;
  originY: number;
  originZ: number;
  positions: Float32Array;
  normals: Float32Array;
  coords: Float32Array;
  radius: number;
}

export interface RoadChunkParams extends JobSpan {
  index: number;
}

export interface RoadLayerParams extends JobSpan {
  layer: number;
}

const road: Job<RoadChunkParams, RoadChunkData> = ({ course }, { index }) => {
  const width = ROAD_COLUMNS.length;
  const count = (ROAD_CHUNK + 1) * width;
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const coords = new Float32Array(count * 4);
  const start = index * ROAD_CHUNK;
  const frame: CourseFrame = createFrame();
  const center = course.frameAt(start + ROAD_CHUNK / 2);
  const point = new Vector3();
  const ahead = new Vector3();
  const aside = new Vector3();
  const normal = new Vector3();
  let radius = 0;

  for (let i = 0; i <= ROAD_CHUNK; i++) {
    const s = start + i;
    course.frameAt(s, frame);
    const right = course.pavedRight(s);
    const left = course.pavedLeft();

    for (let k = 0; k < width; k++) {
      const d = ROAD_COLUMNS[k] < 0 ? ROAD_COLUMNS[k] * right : ROAD_COLUMNS[k] * left;
      course.toWorld(s, d, point);
      course.toWorld(s + 0.5, d, ahead).sub(point);
      course.toWorld(s, d + (d > 0 ? -0.1 : 0.1), aside).sub(point).multiplyScalar(d > 0 ? -1 : 1);
      normal.crossVectors(ahead, aside).normalize();
      point.set(point.x - center.x, point.y - center.y, point.z - center.z);
      radius = Math.max(radius, point.length());

      const at = i * width + k;
      point.toArray(positions, at * 3);
      normal.toArray(normals, at * 3);
      coords[at * 4] = (start % ROAD_MAP.period) + i;
      coords[at * 4 + 1] = d;
      coords[at * 4 + 2] = frame.yaw;
      coords[at * 4 + 3] = right;
    }
  }

  return {
    result: { originX: center.x + course.origin.x, originY: center.y, originZ: center.z + course.origin.z, positions, normals, coords, radius },
    transfer: [positions.buffer, normals.buffer, coords.buffer],
  };
};

const roadLayer: Job<RoadLayerParams, RoadLayer> = ({ course }, { layer }) => {
  const result = bakeRoadLayer(course, layer);

  return { result, transfer: [result.data.buffer as ArrayBuffer] };
};

export interface LetteringParams extends JobSpan {
  mark: number;
}

const lettering: Job<LetteringParams, Uint8Array> = (_context, { mark }) => {
  const field = new Uint8Array(LETTER_FIELD.columns * LETTER_FIELD.rows * 2);
  bakeLetterField(letteringOf(mark), field);

  return { result: field, transfer: [field.buffer as ArrayBuffer] };
};

export interface GroundTiles {
  keys: string[];
  tiles: Float32Array[];
}

const ground: Job<JobSpan, GroundTiles> = ({ course }, { from, to }) => {
  const keys = course.tilesNear(from, to, 90);
  const tiles = keys.map((key) => course.bakeTile(key).slice());

  return { result: { keys, tiles }, transfer: tiles.map((tile) => tile.buffer as ArrayBuffer) };
};

export const roadJobs = { road, roadLayer, lettering, ground };
