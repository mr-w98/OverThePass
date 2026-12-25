import { Vector3 } from 'three';
import { MapId } from '../core/types';

export interface SceneLook {
  readonly map: MapId;
  readonly far: number;
  readonly shadows: boolean;
  readonly chase: boolean;
  readonly grade: number;
  readonly key: number;
  readonly dimmest: number;
  readonly low: Vector3;
  readonly middle: Vector3;
  readonly high: Vector3;
}

export const STORM_LOOK: SceneLook = {
  map: MapId.Storm,
  far: 2600,
  shadows: false,
  chase: false,
  grade: 1.24,
  key: -2.7,
  dimmest: 0.92,
  low: new Vector3(1.04, 1, 0.84),
  middle: new Vector3(1, 1.015, 0.92),
  high: new Vector3(0.97, 1.01, 1),
};

export const DUSK_LOOK: SceneLook = {
  map: MapId.Ridge,
  far: 42000,
  shadows: true,
  chase: false,
  grade: 1.2,
  key: -3.3,
  dimmest: 0.78,
  low: new Vector3(0.975, 1, 1.09),
  middle: new Vector3(1.01, 1, 0.98),
  high: new Vector3(1.005, 1, 0.99),
};

export const CHASE_LOOK: SceneLook = {
  ...STORM_LOOK,
  chase: true,
  grade: 1.14,
  key: -4.35,
  dimmest: 0.84,
  low: new Vector3(0.93, 1, 1.07),
  middle: new Vector3(0.975, 1, 1.02),
  high: new Vector3(1, 1, 0.99),
};
