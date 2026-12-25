import { Quaternion, Vector3 } from 'three';
import { RAGDOLL_JOINTS, RideMode, SurfaceKind, type BodyPose, type CrashState, type DamageState, type RideState, type ScrapeContact, type SurfaceSample, type WheelContact } from '../core/types';
import { lerp } from '../core/math';

export const createSurface = (): SurfaceSample => ({
  kind: SurfaceKind.Asphalt,
  gravel: 0,
  water: 0,
  roughness: 0,
  grip: 0.8,
  bump: 0,
  grass: 0,
  dust: 0,
  drag: 0,
  packed: 0,
});

const createContact = (): WheelContact => ({
  surface: createSurface(),
  impact: 0,
  load: 1,
  slip: 0,
});

const createPose = (): BodyPose => ({
  position: new Vector3(),
  quaternion: new Quaternion(),
});

const createScrape = (): ScrapeContact => ({
  intensity: 0,
  impulse: 0,
  side: 0,
  point: new Vector3(),
  normal: new Vector3(0, 1, 0),
  velocity: new Vector3(),
  hardness: 0,
});

export const createDamage = (): DamageState => ({
  total: 0,
  scrapeLeft: 0,
  scrapeRight: 0,
  barBend: 0,
  gauge: 0,
  leverLeft: 0,
  leverRight: 0,
  mirrorLeft: 0,
  mirrorRight: 0,
  indicatorLeft: 0,
  indicatorRight: 0,
  headlight: 0,
  tank: 0,
  fork: 0,
  engine: 0,
});

const createCrash = (): CrashState => ({
  time: 0,
  severity: 0,
  bike: createPose(),
  bikeVelocity: new Vector3(),
  bikeSpin: new Vector3(),
  bikeScrape: 0,
  joints: Array.from({ length: RAGDOLL_JOINTS }, () => new Vector3()),
  head: createPose(),
  riderScrape: 0,
  impact: 0,
  settled: false,
});

export const createRideState = (): RideState => ({
  time: 0,
  position: new Vector3(),
  yaw: 0,
  yawRate: 0,
  pitch: 0,
  lean: 0,
  leanRate: 0,
  speed: 0,
  slide: 0,
  accel: 0,
  lateralAccel: 0,
  steerAngle: 0,
  throttle: 0,
  brake: 0,
  clutch: 0,
  gear: 0,
  rpm: 1350,
  engineLoad: 0,
  shifting: 0,
  forkTravel: 0,
  shockTravel: 0,
  frontWheelAngle: 0,
  rearWheelAngle: 0,
  front: createContact(),
  rear: createContact(),
  gripUse: 0,
  mode: RideMode.Riding,
  brakeFront: 0,
  brakeRear: 0,
  abs: 0,
  traction: 0,
  tuck: 0,
  wobble: 0,
  scrape: createScrape(),
  damage: createDamage(),
  crash: createCrash(),
  s: 0,
  d: 0,
  headingError: 0,
  offRoad: 0,
  distance: 0,
});

const SCALARS = [
  'time',
  'yaw',
  'yawRate',
  'pitch',
  'lean',
  'leanRate',
  'speed',
  'slide',
  'accel',
  'lateralAccel',
  'steerAngle',
  'throttle',
  'brake',
  'clutch',
  'rpm',
  'engineLoad',
  'shifting',
  'forkTravel',
  'shockTravel',
  'frontWheelAngle',
  'rearWheelAngle',
  'gripUse',
  'brakeFront',
  'brakeRear',
  'abs',
  'traction',
  'tuck',
  'wobble',
  's',
  'd',
  'offRoad',
  'distance',
] as const;

const SURFACE_SCALARS = ['gravel', 'water', 'roughness', 'grip', 'bump', 'grass', 'dust', 'drag', 'packed'] as const;

const DAMAGE_SCALARS = [
  'total',
  'scrapeLeft',
  'scrapeRight',
  'barBend',
  'gauge',
  'leverLeft',
  'leverRight',
  'mirrorLeft',
  'mirrorRight',
  'indicatorLeft',
  'indicatorRight',
  'headlight',
  'tank',
  'fork',
  'engine',
] as const;

const blendContact = (a: WheelContact, b: WheelContact, t: number, out: WheelContact): void => {
  for (const key of SURFACE_SCALARS) {
    out.surface[key] = lerp(a.surface[key], b.surface[key], t);
  }

  out.surface.kind = b.surface.kind;
  out.impact = Math.max(a.impact, b.impact);
  out.load = lerp(a.load, b.load, t);
  out.slip = lerp(a.slip, b.slip, t);
};

const blendScrape = (a: ScrapeContact, b: ScrapeContact, t: number, out: ScrapeContact): void => {
  out.intensity = lerp(a.intensity, b.intensity, t);
  out.impulse = Math.max(a.impulse, b.impulse);
  out.side = b.side;
  out.hardness = b.hardness;
  out.normal.copy(b.normal);
  out.velocity.copy(b.velocity);
  out.point.copy(b.point);
};

export const copyDamage = (from: DamageState, to: DamageState): void => {
  for (const key of DAMAGE_SCALARS) {
    to[key] = from[key];
  }
};

const blendPose = (a: BodyPose, b: BodyPose, t: number, out: BodyPose): void => {
  out.position.lerpVectors(a.position, b.position, t);
  out.quaternion.slerpQuaternions(a.quaternion, b.quaternion, t);
};

const blendCrash = (a: CrashState, b: CrashState, t: number, out: CrashState): void => {
  out.time = lerp(a.time, b.time, t);
  out.severity = b.severity;
  out.bikeScrape = lerp(a.bikeScrape, b.bikeScrape, t);
  out.riderScrape = lerp(a.riderScrape, b.riderScrape, t);
  out.impact = Math.max(a.impact, b.impact);
  out.settled = b.settled;
  out.bikeVelocity.lerpVectors(a.bikeVelocity, b.bikeVelocity, t);
  out.bikeSpin.lerpVectors(a.bikeSpin, b.bikeSpin, t);
  blendPose(a.bike, b.bike, t, out.bike);
  blendPose(a.head, b.head, t, out.head);

  for (let i = 0; i < RAGDOLL_JOINTS; i++) {
    out.joints[i].lerpVectors(a.joints[i], b.joints[i], t);
  }
};

export const blendRideState = (a: RideState, b: RideState, t: number, out: RideState): void => {
  for (const key of SCALARS) {
    out[key] = lerp(a[key], b[key], t);
  }

  out.gear = b.gear;
  out.mode = b.mode;
  out.headingError = b.headingError;
  out.position.lerpVectors(a.position, b.position, t);
  blendContact(a.front, b.front, t, out.front);
  blendContact(a.rear, b.rear, t, out.rear);
  blendScrape(a.scrape, b.scrape, t, out.scrape);
  copyDamage(b.damage, out.damage);

  if (b.mode === RideMode.Riding) return;

  blendCrash(a.mode === RideMode.Riding ? b.crash : a.crash, b.crash, t, out.crash);
};

export const copyRideState = (from: RideState, to: RideState): void => {
  blendRideState(from, from, 1, to);
};

export const shiftRideState = (state: RideState, dx: number, dy: number, dz: number): void => {
  const move = (target: Vector3): void => {
    target.x += dx;
    target.y += dy;
    target.z += dz;
  };

  move(state.position);
  move(state.scrape.point);
  move(state.crash.bike.position);
  move(state.crash.head.position);

  for (const joint of state.crash.joints) {
    move(joint);
  }
};
