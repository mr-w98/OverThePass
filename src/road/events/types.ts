import type { Quaternion, Vector3 } from 'three';
import type { Obstacle } from '../../core/types';
import type { SightView } from './SightView';

export enum RoadEventKind {
  Van = 0,
  Tree = 1,
  Rocks = 2,
  Flood = 3,
  OldRoad = 4,
  FalseShelter = 5,
}

export interface Detour {
  readonly side: number;
  readonly from: number;
  readonly to: number;
  centerAt(s: number): number;
  halfAt(s: number): number;
  innerAt(s: number): number;
  outerAt(s: number): number;
  bendAt(s: number): number;
  wearAt(s: number): number;
  coverAt(s: number, d: number): number;
}

export enum PartName {
  VanBody = 0,
  VanDoor = 1,
  Trunk = 2,
  Stump = 3,
  Support = 4,
  Branch = 5,
  Twig = 6,
  Stone = 7,
  Ditch = 8,
  Lamp = 9,
  Wreck = 10,
  Gate = 11,
  Block = 12,
  Post = 13,
  Hall = 14,
  Store = 15,
  Wall = 16,
  Board = 17,
  Helmet = 18,
}

export interface EventPart {
  readonly name: PartName;
  readonly s: number;
  readonly d: number;
  readonly turn: number;
  readonly endS: number;
  readonly endD: number;
  readonly radius: number;
  readonly endRadius: number;
  readonly halfLength: number;
  readonly halfWidth: number;
  readonly height: number;
  readonly prop: boolean;
}

export interface Zone {
  readonly from: number;
  readonly to: number;
  readonly low: number;
  readonly high: number;
}

export interface Flood {
  readonly from: number;
  readonly to: number;
  readonly flow: number;
  readonly deepSide: number;
  depthAt(s: number, d: number): number;
}

export interface StonePath {
  readonly radius: number;
  readonly delay: number;
  readonly startS: number;
  readonly startD: number;
  readonly restS: number;
  readonly restD: number;
  readonly edge: number;
  readonly peak: number;
  readonly rolling: number;
  readonly total: number;
}

export interface RoadEvent {
  readonly id: number;
  readonly kind: RoadEventKind;
  readonly seed: number;
  readonly side: number;
  readonly cue: number;
  readonly from: number;
  readonly to: number;
  readonly clear: number;
  readonly pass: number;
  readonly passLow: number;
  readonly passHigh: number;
  readonly sight: number;
  readonly reveal: number;
  readonly views: readonly SightView[];
  readonly detour: Detour | null;
  readonly flood: Flood | null;
  readonly stones: readonly StonePath[];
  readonly parts: readonly EventPart[];
  readonly zones: readonly Zone[];
}

export enum EventPhase {
  Waiting = 0,
  Stirring = 1,
  Settled = 2,
  Passed = 3,
}

export interface LiveStone {
  readonly path: StonePath;
  readonly position: Vector3;
  readonly velocity: Vector3;
  readonly turn: Quaternion;
  readonly radius: number;
  s: number;
  d: number;
  speed: number;
  moving: boolean;
  shown: boolean;
  hits: number;
  force: number;
}

export interface LivePart {
  readonly part: EventPart;
  readonly position: Vector3;
  touched: boolean;
  snapped: boolean;
  time: number;
}

export interface LiveEvent {
  readonly event: RoadEvent;
  readonly spot: Vector3;
  readonly stones: readonly LiveStone[];
  readonly parts: readonly LivePart[];
  phase: EventPhase;
  time: number;
  swing: number;
  chosen: boolean;
  passed: boolean;
}

export enum EventCueKind {
  Pebble = 0,
  Bounce = 1,
  Rest = 2,
  Brush = 3,
  Snap = 4,
  Door = 5,
  Splash = 6,
  Fork = 7,
}

export interface EventCue {
  id: number;
  kind: EventCueKind;
  event: number;
  time: number;
  strength: number;
  readonly position: Vector3;
}

export interface Demand {
  readonly event: RoadEvent | null;
  readonly distance: number;
  readonly time: number;
  readonly guarded: boolean;
}

export interface EventObstacle extends Obstacle {
  snapped: boolean;
}

export interface RoadWatch {
  calm(s: number, d: number, speed: number): boolean;
  lineAt(s: number, d: number): number;
  room(s: number, d: number, side: number): number;
}
