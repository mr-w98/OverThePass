import type { Vector3 } from 'three';
import type { WeatherState } from '../core/types';

export interface Climate {
  readonly state: WeatherState;
  readonly visualWind: Vector3;
  readonly drift: Vector3;
  reset(s: number, d: number): void;
  update(dt: number, s: number, d: number, speed: number): void;
  paint(): void;
}
