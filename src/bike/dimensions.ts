import { Vector3 } from 'three';

const RAKE = (24.5 * Math.PI) / 180;

export const BIKE = {
  wheelbase: 1.46,
  frontAxle: new Vector3(0, 0.329, -0.73),
  rearAxle: new Vector3(0, 0.321, 0.73),
  frontRadius: 0.329,
  rearRadius: 0.321,
  frontTireWidth: 0.11,
  rearTireWidth: 0.15,
  rake: RAKE,
  steerPivot: new Vector3(0, 0.985, -0.391),
  steerAxis: new Vector3(0, Math.cos(RAKE), Math.sin(RAKE)),
  forkStroke: 0.14,
  shockStroke: 0.12,
  barClampCenter: new Vector3(0, 1.045, -0.385),
  gripCenter: new Vector3(0.365, 1.085, -0.3),
  gripAxis: new Vector3(0.972, -0.07, 0.224).normalize(),
  gripLength: 0.13,
  gripRadius: 0.0165,
  mirrorCenter: new Vector3(0.414, 1.243, -0.35),
  gaugeCenter: new Vector3(0.012, 1.135, -0.52),
  gaugeNormal: new Vector3(0, 0.62, 0.785).normalize(),
  fuelCapCenter: new Vector3(0, 0.978, -0.27),
  fuelCapRadius: 0.056,
  tankWidth: 0.31,
  seatPoint: new Vector3(0, 0.83, 0.3),
  mass: 285,
  comHeight: 0.64,
};

export const RIDER = {
  eye: new Vector3(0, 1.45, 0.16),
  shoulder: new Vector3(0.2, 1.235, 0.27),
  upperArm: 0.3,
  foreArm: 0.27,
  handReach: 0.085,
};

export const LEVER = {
  pivotRight: new Vector3(0.26828, 1.09675, -0.36767),
  axisRight: new Vector3(0.08371, 0.99512, -0.05229).normalize(),
  pull: (7.8 * Math.PI) / 180,
  throttleTurn: (32 * Math.PI) / 180,
  halfHeight: 0.0064,
  halfDepth: 0.0066,
  length: 0.19,
  root: 0.03,
  bend: new Vector3(0, 0.052, -0.024),
  bladeFrom: new Vector3(0.30058, 1.09364, -0.3749),
  bladeMiddle: new Vector3(0.37043, 1.0882, -0.36675),
  bladeTo: new Vector3(0.43628, 1.08398, -0.3418),
};
