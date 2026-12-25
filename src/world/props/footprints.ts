import { Vector3 } from 'three';
import type { Course } from '../../road/course';
import { layoutsBetween } from './layout';
import { traitsOf } from './models';

export interface PropFootprint {
  x: number;
  z: number;
  radius: number;
}

const REACH = 14;
const REAL_SHELTER = -8.95;

export const propFootprints = (course: Course, from: number, to: number): PropFootprint[] => {
  const footprints: PropFootprint[] = [];
  const point = new Vector3();

  const add = (s: number, d: number, radius: number): void => {
    course.toWorld(s, d, point);
    footprints.push({ x: point.x + course.origin.x, z: point.z + course.origin.z, radius });
  };

  for (const layout of layoutsBetween(course, Math.max(0, from - REACH), to + REACH)) {
    for (const placement of layout.placements) {
      const { s, d, span, turn } = placement;
      if (s + span < from - REACH || s > to + REACH) continue;

      const traits = traitsOf(placement.model);

      if (placement.model === 'shelter' || placement.model === 'shelterb') {
        for (const offset of [-10.5, -6.3, -2.1, 2.1, 6.3, 10.5]) {
          add(s + offset, d === REAL_SHELTER ? -12 : d + Math.sign(d) * 3.05, 5);
        }

        continue;
      }

      if (span > 0) {
        if (traits.clear) add(s + span / 2, (d + placement.endD) / 2, Math.max(traits.clear, span * 0.42));
        continue;
      }

      if (!traits.half) {
        if (traits.clear) add(s, d, traits.clear);
        continue;
      }

      const [along, across] = traits.half;
      const [middleAlong, middleAcross] = traits.center ?? [0, 0];
      const narrow = Math.min(along, across);
      const wide = Math.max(along, across);
      const steps = wide > narrow * 1.15 ? Math.max(2, Math.ceil((wide - narrow) / (narrow * 1.3)) + 1) : 1;
      const sideways = Math.sin(turn);
      const forward = Math.cos(turn);

      for (let i = 0; i < steps; i++) {
        const offset = steps === 1 ? 0 : ((i / (steps - 1)) * 2 - 1) * (wide - narrow);
        const x = middleAlong + (along >= across ? offset : 0);
        const z = middleAcross + (along >= across ? 0 : offset);
        add(s + x * sideways - z * forward, d - x * forward - z * sideways, narrow * 1.45 + (traits.clear ?? 0));
      }
    }
  }

  return footprints;
};
