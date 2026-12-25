import { smoothstep } from '../core/math';
import type { Course } from '../road/course';
import { PartName, RoadEventKind } from '../road/events/types';

const REACH = 180;
const HALF_LENGTH = 12.4;
const EAVE = 5.7;
const BACK = 13.6;

export const eventRoof = {
  id: 0,
  s: 0,
  middle: 0,
  halfLength: HALF_LENGTH,
  halfDepth: (BACK - EAVE) / 2,
};

export const findEventRoof = (course: Course, s: number): number => {
  if (course.trial !== 0) {
    for (const { id, kind, side, parts } of course.events) {
      if (kind !== RoadEventKind.FalseShelter) continue;

      for (const part of parts) {
        if (part.name !== PartName.Hall || Math.abs(part.s - s) > REACH) continue;

        eventRoof.id = id;
        eventRoof.s = part.s;
        eventRoof.middle = (side * (EAVE + BACK)) / 2;

        return side;
      }
    }
  }

  eventRoof.id = 0;

  return 0;
};

export const underEventRoof = (side: number, s: number, d: number): number => {
  if (side === 0) return 0;

  const away = Math.abs(s - eventRoof.s);
  const outward = d * side;

  return (1 - smoothstep(HALF_LENGTH - 1, HALF_LENGTH + 4, away)) * smoothstep(EAVE - 0.55, EAVE + 0.65, outward) * (1 - smoothstep(BACK - 0.6, BACK + 0.6, outward));
};
