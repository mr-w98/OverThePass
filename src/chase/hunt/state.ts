import { Quaternion, Vector3 } from 'three';
import { lerp, wrapAngle } from '../../core/math';
import { SurfaceKind } from '../../core/types';
import { Attack, type HuntState, type LimbState, type Missile, Phase, Reel } from './types';

const createLimb = (): LimbState => ({
  planted: false,
  withheld: false,
  swing: 0,
  surface: SurfaceKind.Asphalt,
  water: 0,
  from: new Vector3(),
  at: new Vector3(),
});

const createMissile = (): Missile => ({
  id: 0,
  held: false,
  flying: false,
  position: new Vector3(),
  quaternion: new Quaternion(),
  velocity: new Vector3(),
});

export const createHunt = (): HuntState => ({
  time: 0,
  phase: Phase.Dormant,
  since: 0,
  attack: Attack.None,
  attackId: 0,
  wind: 0,
  strike: 0,
  reel: Reel.None,
  fall: 0,
  position: new Vector3(),
  velocity: new Vector3(),
  yaw: 0,
  pitch: 0,
  lean: 0,
  lift: 0,
  s: 0,
  d: 0,
  speed: 0,
  pace: 0,
  gap: 60,
  range: 60,
  closing: 0,
  side: 1,
  aim: 0,
  stride: 0,
  cadence: 0,
  limbs: [createLimb(), createLimb(), createLimb()],
  hand: new Vector3(),
  seat: new Vector3(),
  missile: createMissile(),
  grip: 0,
  rush: 0,
  leer: 0,
  pull: 0,
  climb: 0,
  veil: 1,
  fallen: false,
});

const SETTLED = ['time', 'attackId', 'side', 'aim', 'pace', 'closing', 'cadence', 'veil'] as const;
const SMOOTH = ['since', 'wind', 'strike', 'fall', 'pitch', 'lean', 'lift', 's', 'd', 'speed', 'gap', 'range', 'grip', 'rush', 'leer', 'pull', 'climb'] as const;

const blendLimb = (a: LimbState, b: LimbState, t: number, out: LimbState): void => {
  out.planted = b.planted;
  out.withheld = b.withheld;
  out.surface = b.surface;
  out.water = b.water;
  out.swing = b.swing >= a.swing ? lerp(a.swing, b.swing, t) : b.swing;
  out.from.copy(b.from);
  out.at.copy(b.at);
};

const blendMissile = (a: Missile, b: Missile, t: number, out: Missile): void => {
  const same = a.id === b.id;
  out.id = b.id;
  out.held = b.held;
  out.flying = b.flying;
  out.velocity.copy(b.velocity);
  out.position.lerpVectors(same ? a.position : b.position, b.position, t);
  out.quaternion.slerpQuaternions(same ? a.quaternion : b.quaternion, b.quaternion, t);
};

export const blendHunt = (a: HuntState, b: HuntState, t: number, out: HuntState): void => {
  out.phase = b.phase;
  out.attack = b.attack;
  out.reel = b.reel;
  out.fallen = b.fallen;

  for (const key of SETTLED) {
    out[key] = b[key];
  }

  for (const key of SMOOTH) {
    out[key] = lerp(a[key], b[key], t);
  }

  if (b.since < a.since) out.since = b.since;
  if (b.phase !== a.phase) out.strike = b.strike;
  out.stride = (a.stride + ((b.stride - a.stride + 1.5) % 1 - 0.5) * t + 1) % 1;
  out.yaw = a.yaw + wrapAngle(b.yaw - a.yaw) * t;
  out.position.lerpVectors(a.position, b.position, t);
  out.velocity.lerpVectors(a.velocity, b.velocity, t);
  out.hand.lerpVectors(a.hand, b.hand, t);
  out.seat.lerpVectors(a.seat, b.seat, t);
  blendMissile(a.missile, b.missile, t, out.missile);

  for (let i = 0; i < out.limbs.length; i++) {
    blendLimb(a.limbs[i], b.limbs[i], t, out.limbs[i]);
  }
};

export const copyHunt = (from: HuntState, to: HuntState): void => {
  blendHunt(from, from, 1, to);
};

export const shiftHunt = ({ position, hand, seat, limbs, missile }: HuntState, dx: number, dy: number, dz: number): void => {
  for (const point of [position, hand, seat, missile.position, ...limbs.flatMap(({ from, at }) => [from, at])]) {
    point.x += dx;
    point.y += dy;
    point.z += dz;
  }
};
