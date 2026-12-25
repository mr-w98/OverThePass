import type { Vector3 } from 'three';
import { smoothstep } from '../../core/math';

interface Hold {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export const HOLDS: readonly Hold[] = [
  { x: 0.03, y: 0.89, z: 0.74 },
  { x: 0.115, y: 1, z: -0.26 },
  { x: 0.375, y: 1.16, z: -0.2 },
  { x: 0.05, y: 1.62, z: 0.12 },
];

export const REACHES = [
  [0.035, 0.1],
  [0.34, 0.45],
  [0.62, 0.74],
] as const;

export const MOUNT = 0.3;

const ARCH = 0.13;

export const holdOf = (climb: number): number => REACHES.filter(([, until]) => climb >= until).length;

export const holdAt = (climb: number, side: number, out: Vector3): Vector3 => {
  let at = HOLDS[0];
  out.set(at.x, at.y, at.z);

  REACHES.forEach(([from, until], i) => {
    if (climb <= from) return;

    const u = smoothstep(from, until, climb);
    const next = HOLDS[i + 1];
    const arch = Math.sin(u * Math.PI) * ARCH;
    out.set(at.x + (next.x - at.x) * u + arch * 0.6, at.y + (next.y - at.y) * u + arch, at.z + (next.z - at.z) * u);
    at = next;
  });

  out.x *= -side;

  return out;
};
