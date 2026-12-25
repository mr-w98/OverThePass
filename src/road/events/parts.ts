import { ObstacleKind } from '../../core/types';
import { type EventPart, PartName } from './types';

export const partOf = (name: PartName, s: number, d: number, shape: Partial<EventPart> = {}): EventPart => ({
  name,
  s,
  d,
  turn: 0,
  endS: s,
  endD: d,
  radius: 0,
  endRadius: shape.radius ?? 0,
  halfLength: 0,
  halfWidth: 0,
  height: 0,
  prop: false,
  ...shape,
});

export const TOUCH_KIND: Partial<Record<PartName, ObstacleKind>> = {
  [PartName.VanBody]: ObstacleKind.Solid,
  [PartName.VanDoor]: ObstacleKind.Breakable,
  [PartName.Trunk]: ObstacleKind.Solid,
  [PartName.Stump]: ObstacleKind.Solid,
  [PartName.Support]: ObstacleKind.Solid,
  [PartName.Branch]: ObstacleKind.Soft,
  [PartName.Twig]: ObstacleKind.Breakable,
};

export const DOOR = {
  width: 0.74,
  hingeAlong: -2.3,
  hingeAcross: 0.74,
  shut: 0.32,
  open: 1.36,
  rest: 0.96,
};
