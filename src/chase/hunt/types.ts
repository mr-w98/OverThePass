import type { Quaternion, Vector3 } from 'three';
import type { SurfaceKind } from '../../core/types';

export enum Phase {
  Dormant = 0,
  Chasing = 1,
  Flanking = 2,
  Winding = 3,
  Striking = 4,
  Gripping = 5,
  Reeling = 6,
  Captured = 7,
  Abreast = 8,
}

export enum Attack {
  None = 0,
  Swipe = 1,
  Pounce = 2,
  Throw = 3,
  Snatch = 4,
}

export enum Limb {
  FootLeft = 0,
  FootRight = 1,
  Hand = 2,
}

export enum Reel {
  None = 0,
  Stumble = 1,
  Tumble = 2,
}

export interface LimbState {
  planted: boolean;
  withheld: boolean;
  swing: number;
  surface: SurfaceKind;
  water: number;
  readonly from: Vector3;
  readonly at: Vector3;
}

export interface Missile {
  id: number;
  held: boolean;
  flying: boolean;
  readonly position: Vector3;
  readonly quaternion: Quaternion;
  readonly velocity: Vector3;
}

export interface HuntState {
  time: number;
  phase: Phase;
  since: number;
  attack: Attack;
  attackId: number;
  wind: number;
  strike: number;
  reel: Reel;
  fall: number;
  readonly position: Vector3;
  readonly velocity: Vector3;
  yaw: number;
  pitch: number;
  lean: number;
  lift: number;
  s: number;
  d: number;
  speed: number;
  pace: number;
  gap: number;
  range: number;
  closing: number;
  side: number;
  aim: number;
  stride: number;
  cadence: number;
  readonly limbs: readonly [LimbState, LimbState, LimbState];
  readonly hand: Vector3;
  readonly seat: Vector3;
  readonly missile: Missile;
  grip: number;
  rush: number;
  leer: number;
  pull: number;
  climb: number;
  veil: number;
  fallen: boolean;
}

export enum CueKind {
  Footfall = 0,
  Hush = 1,
  Scream = 2,
  Launch = 3,
  Swish = 4,
  Crash = 5,
  Stumble = 6,
  Wrench = 7,
  Drag = 8,
  Hurl = 9,
  Pass = 10,
  Clatter = 11,
  Grab = 12,
  Slip = 13,
  Capture = 14,
  Clear = 15,
  Rush = 16,
  Abreast = 17,
  Leer = 18,
  Tug = 19,
  Climb = 20,
  Loosen = 21,
}

export interface HuntCue {
  id: number;
  kind: CueKind;
  time: number;
  side: number;
  strength: number;
  attack: Attack;
  limb: Limb;
  surface: SurfaceKind;
  water: number;
  readonly position: Vector3;
}

export enum Struck {
  Graze = 0,
  Body = 1,
  Part = 2,
}

export enum BikePiece {
  None = 0,
  MirrorLeft = 1,
  MirrorRight = 2,
  LeverLeft = 3,
  LeverRight = 4,
  Gauge = 5,
  Tail = 6,
}

export interface Blow {
  id: number;
  time: number;
  struck: Struck;
  attack: Attack;
  piece: BikePiece;
  side: number;
  power: number;
  readonly push: Vector3;
}

export interface PostSpot {
  id: number;
  s: number;
  d: number;
}

export interface Haul {
  speed: number;
  drag: number;
  sag: number;
  twist: number;
  push: number;
  spin: number;
  shake: number;
}

export interface HuntWorld {
  post(s: number, side: number, reach: number): PostSpot | null;
  take(id: number): void;
  knock(blow: Readonly<Blow>): void;
  haul(haul: Readonly<Haul>, dt: number): void;
}

export enum Beat {
  Mount = 0,
  Knocked = 1,
  Still = 20,
  Buckle = 21,
  Black = 22,
  Walk = 23,
  Clamp = 30,
  Twist = 31,
  Snap = 32,
  Rip = 33,
  Sever = 34,
  Surge = 35,
  Loom = 36,
  Stare = 37,
  Unhinge = 38,
  Breath = 39,
  Engulf = 40,
  Scrape = 41,
  Crack = 42,
  Swallow = 43,
  Burst = 44,
  Crush = 45,
  Runaway = 46,
  Wreck = 47,
  Halt = 50,
  Rise = 51,
  Crick = 52,
  Ankle = 53,
  Drag = 54,
  Claw = 55,
  Hoist = 56,
  Seam = 57,
  Rib = 58,
  Inside = 59,
  Fold = 60,
  Stuff = 61,
  Skewer = 62,
  Close = 63,
  Seal = 64,
  Stride = 65,
  Glimpse = 66,
  Shove = 67,
  Grope = 68,
  Vanish = 69,
  Later = 70,
  Gather = 71,
  Strike = 72,
}

export interface BeatCue {
  id: number;
  beat: Beat;
  time: number;
  side: number;
  strength: number;
}
