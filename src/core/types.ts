import type { Quaternion, Vector3 } from 'three';

export enum SurfaceKind {
  Asphalt = 0,
  Gravel = 1,
  Grass = 2,
  Dirt = 3,
  Stone = 4,
}

export enum MapId {
  Storm = 'storm',
  Ridge = 'ridge',
}

export interface SurfaceSample {
  kind: SurfaceKind;
  gravel: number;
  water: number;
  roughness: number;
  grip: number;
  bump: number;
  grass: number;
  dust: number;
  drag: number;
  packed: number;
}

export interface WheelContact {
  surface: SurfaceSample;
  impact: number;
  load: number;
  slip: number;
}

export interface ControlInput {
  throttle: number;
  brake: number;
  rearBrake: number;
  steer: number;
  tuck: number;
}

export enum RideMode {
  Riding = 0,
  Crashing = 1,
  Down = 2,
}

export enum RagdollJoint {
  Head = 0,
  Neck = 1,
  Chest = 2,
  Pelvis = 3,
  ShoulderLeft = 4,
  ShoulderRight = 5,
  ElbowLeft = 6,
  ElbowRight = 7,
  HandLeft = 8,
  HandRight = 9,
  HipLeft = 10,
  HipRight = 11,
  KneeLeft = 12,
  KneeRight = 13,
  FootLeft = 14,
  FootRight = 15,
}

export const RAGDOLL_JOINTS = 16;

export interface BodyPose {
  position: Vector3;
  quaternion: Quaternion;
}

export interface ScrapeContact {
  intensity: number;
  impulse: number;
  side: number;
  point: Vector3;
  normal: Vector3;
  velocity: Vector3;
  hardness: number;
}

export interface DamageState {
  total: number;
  scrapeLeft: number;
  scrapeRight: number;
  barBend: number;
  gauge: number;
  leverLeft: number;
  leverRight: number;
  mirrorLeft: number;
  mirrorRight: number;
  indicatorLeft: number;
  indicatorRight: number;
  headlight: number;
  tank: number;
  fork: number;
  engine: number;
}

export interface CrashState {
  time: number;
  severity: number;
  bike: BodyPose;
  bikeVelocity: Vector3;
  bikeSpin: Vector3;
  bikeScrape: number;
  joints: Vector3[];
  head: BodyPose;
  riderScrape: number;
  impact: number;
  settled: boolean;
}

export interface RideState {
  time: number;
  position: Vector3;
  yaw: number;
  yawRate: number;
  pitch: number;
  lean: number;
  leanRate: number;
  speed: number;
  slide: number;
  accel: number;
  lateralAccel: number;
  steerAngle: number;
  throttle: number;
  brake: number;
  clutch: number;
  gear: number;
  rpm: number;
  engineLoad: number;
  shifting: number;
  forkTravel: number;
  shockTravel: number;
  frontWheelAngle: number;
  rearWheelAngle: number;
  front: WheelContact;
  rear: WheelContact;
  gripUse: number;
  mode: RideMode;
  brakeFront: number;
  brakeRear: number;
  abs: number;
  traction: number;
  tuck: number;
  wobble: number;
  scrape: ScrapeContact;
  damage: DamageState;
  crash: CrashState;
  s: number;
  d: number;
  headingError: number;
  offRoad: number;
  distance: number;
}

export interface WeatherState {
  time: number;
  storm: number;
  rain: number;
  film: number;
  wind: Vector3;
  gust: number;
  gustLead: number;
  fogDensity: number;
  canopy: number;
  shelter: number;
  clearing: number;
  dusk: number;
  gloom: number;
  flash: number;
}

export interface RiderPose {
  shoulderLeft: Vector3;
  shoulderRight: Vector3;
  throttle: number;
  brake: number;
  clutch: number;
  grip: number;
}

export enum Quality {
  Low = 0,
  Medium = 1,
  High = 2,
  Ultra = 3,
}

export interface Shiftable {
  shift(dx: number, dy: number, dz: number): void;
}

export enum ObstacleKind {
  Solid = 0,
  Rail = 1,
  Breakable = 2,
  Soft = 3,
}

export interface ObstacleBox {
  halfLength: number;
  halfWidth: number;
  turn: number;
}

export interface ObstacleMotion {
  s: number;
  d: number;
}

export interface Obstacle {
  s: number;
  d: number;
  radius: number;
  endS?: number;
  endD?: number;
  kind?: ObstacleKind;
  id?: number;
  strength?: number;
  box?: ObstacleBox;
  height?: number;
  motion?: ObstacleMotion;
}
