import type { Object3D, PerspectiveCamera } from 'three';
import type { RideState, Shiftable, WeatherState } from '../../core/types';
import type { Vehicle } from '../../game/Vehicle';
import type { PathAhead } from '../../render/NightLamps';
import type { Route } from '../../road/route';
import type { Creature } from '../creature/Creature';
import type { BeatCue, HuntState } from '../hunt/types';

export type ClearGround = (s: number, d: number, ahead: number, reach: number) => boolean;

export interface FinaleScene {
  readonly state: Readonly<RideState>;
  readonly weather: Readonly<WeatherState>;
  readonly vehicle: Vehicle;
  readonly camera: PerspectiveCamera;
  readonly hunt: Readonly<HuntState>;
  readonly creature: Creature;
  readonly gentle: boolean;
  readonly road?: Route;
  readonly path?: PathAhead;
  readonly clear?: ClearGround;
}

export interface Ending extends Shiftable {
  readonly cues: BeatCue[];
  readonly clock: number;
  readonly running: boolean;
  readonly done: boolean;
  readonly dark: number;
  readonly pace?: number;
  readonly sealed?: number;
  readonly bodies: Object3D[];
  rehearse(creature: Creature, vehicle: Vehicle): void;
  begin(scene: FinaleScene): void;
  update(scene: FinaleScene, dt: number): void;
  skip(): void;
  reset(): void;
}
