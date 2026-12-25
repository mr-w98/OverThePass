import { type Obstacle, ObstacleKind } from '../../core/types';
import { DOOR, TOUCH_KIND } from './parts';
import type { Stone } from './stoneMotion';
import { type EventObstacle, type EventPart, type LivePart, PartName } from './types';

const ROUND = 0.06;
const TRUNK_PIECES = 4;
const BUTT_RISE = 0.6;
const BRANCH_DRAG = 1.4;
const TWIG_STRENGTH = 16;
const DOOR_STRENGTH = 240;

export const moveDoor = (part: EventPart, swing: number, out: Obstacle): void => {
  const verge = Math.sign(part.d) || 1;
  const cos = Math.cos(part.turn);
  const sin = Math.sin(part.turn);
  const tipAlong = DOOR.hingeAlong - DOOR.width * Math.sin(swing);
  const tipAcross = verge * (DOOR.hingeAcross - DOOR.width * Math.cos(swing));
  const hingeAcross = verge * DOOR.hingeAcross;
  out.s = part.s + DOOR.hingeAlong * cos - hingeAcross * sin;
  out.d = part.d + DOOR.hingeAlong * sin + hingeAcross * cos;
  out.endS = part.s + tipAlong * cos - tipAcross * sin;
  out.endD = part.d + tipAlong * sin + tipAcross * cos;
};

const solid = (shape: Obstacle): EventObstacle => ({ snapped: false, ...shape });

const trunk = (part: EventPart): EventObstacle[] => {
  const { s, d, endS, endD, radius, endRadius } = part;

  return Array.from({ length: TRUNK_PIECES }, (_, i) => {
    const from = i / TRUNK_PIECES;
    const to = (i + 1) / TRUNK_PIECES;
    const thick = radius + (endRadius - radius) * ((from + to) / 2);

    return solid({ s: s + (endS - s) * from, d: d + (endD - d) * from, endS: s + (endS - s) * to, endD: d + (endD - d) * to, radius: thick, height: thick * 1.9 + BUTT_RISE * to ** 2, kind: ObstacleKind.Solid });
  });
};

export const collidersOf = (parts: readonly LivePart[], stone: Stone | null): EventObstacle[] => {
  const list: EventObstacle[] = [];
  if (stone) list.push(solid({ s: stone.s, d: stone.d, radius: stone.radius * 1.02, height: stone.radius * 1.86, kind: ObstacleKind.Solid }));

  for (const { part } of parts) {
    const kind = TOUCH_KIND[part.name];
    if (kind === undefined || part.prop) continue;

    const { s, d, radius, height } = part;

    if (part.name === PartName.VanBody) {
      list.push(solid({ s, d, radius: ROUND, height, kind, box: { halfLength: part.halfLength - ROUND, halfWidth: part.halfWidth - ROUND, turn: part.turn } }));
    } else if (part.name === PartName.VanDoor) {
      const door = solid({ s, d, radius, height, kind, strength: DOOR_STRENGTH });
      moveDoor(part, DOOR.rest, door);
      list.push(door);
    } else if (part.name === PartName.Trunk) {
      list.push(...trunk(part));
    } else {
      const strength = kind === ObstacleKind.Soft ? BRANCH_DRAG : kind === ObstacleKind.Breakable ? TWIG_STRENGTH : undefined;
      list.push(solid({ s, d, radius, height, kind, strength }));
    }
  }

  return list;
};

export const pebbleColliders = (stones: readonly Stone[]): EventObstacle[] => {
  return stones.slice(1).filter(({ d }) => Math.abs(d) < 3.6).map(({ s, d, radius }) => solid({ s, d, radius, height: radius * 1.6, kind: ObstacleKind.Solid }));
};
