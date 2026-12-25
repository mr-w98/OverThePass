import type { DamageState } from '../../core/types';
import { totalDamage } from '../../physics/damage';
import { type Blow, BikePiece, Struck } from '../hunt/types';

const CRACKED = 0.62;
export const SHATTERING = 0.55;
const BENT = 0.44;
const SNAPPED = 0.74;
const LOOSE = 0.97;

const worsen = (value: number, first: number, then: number, hard: boolean): number => {
  return Math.max(value, hard || value >= first * 0.9 ? then : first);
};

export const strikeBike = (damage: DamageState, blow: Readonly<Blow>): void => {
  if (blow.struck !== Struck.Part) return;

  const hard = blow.power >= SHATTERING;

  switch (blow.piece) {
    case BikePiece.MirrorLeft:
      damage.mirrorLeft = worsen(damage.mirrorLeft, CRACKED, 1, hard);
      break;
    case BikePiece.MirrorRight:
      damage.mirrorRight = worsen(damage.mirrorRight, CRACKED, 1, hard);
      break;
    case BikePiece.LeverLeft:
      damage.leverLeft = worsen(damage.leverLeft, BENT, SNAPPED, hard);
      damage.indicatorLeft = Math.max(damage.indicatorLeft, 0.62);
      break;
    case BikePiece.LeverRight:
      damage.leverRight = worsen(damage.leverRight, BENT, SNAPPED, hard);
      damage.indicatorRight = Math.max(damage.indicatorRight, 0.62);
      break;
    case BikePiece.Gauge:
      damage.gauge = worsen(damage.gauge, 0.42, 0.85, hard);
      break;
    case BikePiece.Tail:
      if (blow.side >= 0) {
        damage.indicatorLeft = Math.max(damage.indicatorLeft, LOOSE);
      } else {
        damage.indicatorRight = Math.max(damage.indicatorRight, LOOSE);
      }
      break;
    default:
      break;
  }

  damage.total = totalDamage(damage);
};
