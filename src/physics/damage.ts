import { clamp, saturate } from '../core/math';
import type { DamageState } from '../core/types';
import { BikePart } from './RigidBike';

export const totalDamage = (damage: DamageState): number => {
  const worst =
    damage.scrapeLeft * 0.12 +
    damage.scrapeRight * 0.12 +
    Math.abs(damage.barBend) * 2.2 +
    damage.gauge * 0.12 +
    damage.leverLeft * 0.1 +
    damage.leverRight * 0.12 +
    damage.mirrorLeft * 0.04 +
    damage.mirrorRight * 0.04 +
    damage.indicatorLeft * 0.05 +
    damage.indicatorRight * 0.05 +
    damage.headlight * 0.12 +
    damage.tank * 0.14 +
    damage.fork * 0.2 +
    damage.engine * 0.2;

  return saturate(worst);
};

const grow = (value: number, amount: number): number => value + (1 - value) * saturate(amount);

export const hurtSide = (damage: DamageState, side: number, energy: number): void => {
  const hit = saturate((energy - 160) / 3400);

  if (side > 0) {
    damage.leverLeft = grow(damage.leverLeft, hit * 0.34);
    damage.indicatorLeft = grow(damage.indicatorLeft, hit * 0.7);
  } else {
    damage.leverRight = grow(damage.leverRight, hit * 0.34);
    damage.indicatorRight = grow(damage.indicatorRight, hit * 0.7);
  }

  damage.barBend = clamp(damage.barBend - side * hit * 0.024, -0.1, 0.1);
  damage.total = totalDamage(damage);
};

export const hurtFront = (damage: DamageState, energy: number): void => {
  const hit = saturate((energy - 500) / 8200);
  damage.fork = grow(damage.fork, hit * 0.7);
  damage.headlight = grow(damage.headlight, hit * 1.1);
  damage.gauge = grow(damage.gauge, hit * 0.6);
  damage.total = totalDamage(damage);
};

export const wearSide = (damage: DamageState, side: number, amount: number): void => {
  if (side > 0) {
    damage.scrapeLeft = grow(damage.scrapeLeft, amount);
  } else {
    damage.scrapeRight = grow(damage.scrapeRight, amount);
  }

  damage.total = totalDamage(damage);
};

export const hurtPart = (damage: DamageState, part: BikePart, impulse: number, slide: number): void => {
  const hit = saturate((impulse - 60) / 720);
  const wear = slide * 0.13;

  switch (part) {
    case BikePart.FrontWheel:
      damage.fork = grow(damage.fork, hit * 0.45);
      break;
    case BikePart.BarLeft:
      damage.leverLeft = grow(damage.leverLeft, hit * 0.9);
      damage.indicatorLeft = grow(damage.indicatorLeft, hit * 1.3);
      damage.barBend = clamp(damage.barBend - hit * 0.045, -0.1, 0.1);
      damage.scrapeLeft = grow(damage.scrapeLeft, wear);
      break;
    case BikePart.BarRight:
      damage.leverRight = grow(damage.leverRight, hit * 0.9);
      damage.indicatorRight = grow(damage.indicatorRight, hit * 1.3);
      damage.barBend = clamp(damage.barBend + hit * 0.045, -0.1, 0.1);
      damage.scrapeRight = grow(damage.scrapeRight, wear);
      break;
    case BikePart.PegLeft:
    case BikePart.Swingarm:
      damage.scrapeLeft = grow(damage.scrapeLeft, wear);
      break;
    case BikePart.PegRight:
    case BikePart.Exhaust:
      damage.scrapeRight = grow(damage.scrapeRight, wear);
      break;
    case BikePart.EngineLeft:
      damage.scrapeLeft = grow(damage.scrapeLeft, wear);
      damage.engine = grow(damage.engine, hit * 0.3);
      break;
    case BikePart.EngineRight:
      damage.scrapeRight = grow(damage.scrapeRight, wear);
      damage.engine = grow(damage.engine, hit * 0.3);
      break;
    case BikePart.Headlight:
      damage.headlight = grow(damage.headlight, hit * 1.4);
      break;
    case BikePart.Gauge:
      damage.gauge = grow(damage.gauge, hit * 1.2);
      break;
    case BikePart.TankLeft:
    case BikePart.TankRight:
      damage.tank = grow(damage.tank, hit * 0.8);
      break;
    default:
      break;
  }

  damage.total = totalDamage(damage);
};
