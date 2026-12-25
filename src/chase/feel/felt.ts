import { Vector3 } from 'three';

export enum Spill {
  Brush = 0,
  Burst = 1,
  Fleck = 2,
}

export interface VisorSpill {
  kind: Spill;
  side: number;
  lift: number;
  power: number;
}

export interface Felt {
  readonly shift: Vector3;
  readonly turn: Vector3;
  readonly shoulders: readonly [Vector3, Vector3];
  readonly flinch: [number, number];
  readonly ghost: Vector3;
  wrench: number;
  rattle: number;
  clear: number;
  dim: number;
  readonly shiver: [number, number];
  readonly breath: [number, number];
  readonly spills: VisorSpill[];
  readonly hum: Vector3;
  readonly tremor: [number, number];
  quake: number;
  crouch: number;
  clench: number;
  heave: number;
  surge: number;
  fog: number;
  pinch: number;
  squat: number;
  climb: number;
  climber: number;
  glance: number;
  nudges: number;
}

export const felt: Felt = {
  shift: new Vector3(),
  turn: new Vector3(),
  shoulders: [new Vector3(), new Vector3()],
  flinch: [0, 0],
  ghost: new Vector3(),
  wrench: 0,
  rattle: 0,
  clear: 1,
  dim: 0,
  shiver: [0, 0],
  breath: [0, 0],
  spills: [],
  hum: new Vector3(),
  tremor: [0, 0],
  quake: 0,
  crouch: 0,
  clench: 0,
  heave: 0,
  surge: 0,
  fog: 0,
  pinch: 0,
  squat: 0,
  climb: 0,
  climber: 1,
  glance: 0,
  nudges: 0,
};

export const loosen = (kept: number): void => {
  felt.hum.multiplyScalar(kept);
  felt.tremor[0] *= kept;
  felt.tremor[1] *= kept;
  felt.quake *= kept;
  felt.crouch *= kept;
  felt.clench *= kept;
  felt.heave *= kept;
  felt.surge *= kept;
  felt.fog *= kept;
  felt.pinch *= kept;
  felt.squat *= kept;
  felt.climb *= kept;
  felt.glance *= kept;
};

export const forget = (): void => {
  felt.shift.set(0, 0, 0);
  felt.turn.set(0, 0, 0);
  felt.shoulders[0].set(0, 0, 0);
  felt.shoulders[1].set(0, 0, 0);
  felt.flinch[0] = 0;
  felt.flinch[1] = 0;
  felt.ghost.set(0, 0, 0);
  felt.wrench = 0;
  felt.rattle = 0;
  felt.clear = 1;
  felt.dim = 0;
  felt.shiver[0] = 0;
  felt.shiver[1] = 0;
  felt.breath[0] = 0;
  felt.breath[1] = 0;
  felt.spills.length = 0;
  rest();
};

const rest = (): void => {
  felt.hum.set(0, 0, 0);
  felt.tremor[0] = 0;
  felt.tremor[1] = 0;
  felt.quake = 0;
  felt.crouch = 0;
  felt.clench = 0;
  felt.heave = 0;
  felt.surge = 0;
  felt.fog = 0;
  felt.pinch = 0;
  felt.squat = 0;
  felt.climb = 0;
  felt.glance = 0;
};
