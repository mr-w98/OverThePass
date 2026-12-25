import type { Vector3 } from 'three';
import type { Random } from '../../core/math';
import type { RideState } from '../../core/types';
import type { Route } from '../../road/route';
import type { Body } from './Body';
import type { Escape, Ways } from './Escape';
import type { Gait } from './Gait';
import type { Habit } from './Habit';
import type { Prey } from './Prey';
import type { Shape } from './Shape';
import type { Stamina } from './Stamina';
import type { Attack, BikePiece, CueKind, Haul, HuntState, Phase, Reel, Struck } from './types';

export interface Hunt {
  readonly mine: HuntState;
  readonly route: Route;
  readonly body: Body;
  readonly gait: Gait;
  readonly prey: Prey;
  readonly shape: Shape;
  readonly stamina: Stamina;
  readonly habit: Habit;
  readonly tide: number;
  fate: Random;
  opening(seconds: number): boolean;
  readonly escape: Escape;
  briefest(range: readonly [number, number]): number;
  windowFor(ways: Readonly<Ways>, least: number): number | null;
  committed(tellAt: number, hitAt: number): void;
  acting(act: Act): boolean;
  turnTo(phase: Phase): void;
  tell(kind: CueKind, strength: number, side?: number): void;
  tellAt(kind: CueKind, strength: number, position: Readonly<Vector3>, side?: number): void;
  strikeRider(struck: Struck, piece: BikePiece, side: number, power: number, push: readonly [number, number, number]): void;
  take(id: number): void;
  seize(): void;
  clasp(): void;
  haul(haul: Readonly<Haul>, dt: number): void;
  reel(kind: Reel): void;
  finish(result: string): void;
}

export interface Act {
  readonly kind: Attack;
  readonly tellAt: number;
  readonly hitAt: number;
  step(state: Readonly<RideState>, dt: number): void;
}
