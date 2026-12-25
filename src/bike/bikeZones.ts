import { BufferAttribute, type BufferGeometry, Vector3 } from 'three';
import { saturate } from '../core/math';
import type { DamageState } from '../core/types';
import { SPACE } from './bikeAsset';

export enum BikeZone {
  Frame = 0,
  FrontWheel = 1,
  Fork = 2,
  Headlight = 3,
  Gauge = 4,
  BarLeft = 5,
  BarRight = 6,
  MirrorLeft = 7,
  MirrorRight = 8,
  IndicatorLeft = 9,
  IndicatorRight = 10,
  Tank = 11,
  Engine = 12,
  Exhaust = 13,
  SideLeft = 14,
  SideRight = 15,
  Seat = 16,
  Rear = 17,
  RearWheel = 18,
}

export const BIKE_ZONES = 19;

const HEADLIGHT_SLOTS = new Set([26, 36, 37, 38, 51]);
const SEAT_SLOTS = new Set([13, 40, 41]);
const ENGINE_SLOTS = new Set([10, 22, 27, 28, 31, 42, 46, 49]);
const EXHAUST_SLOTS = new Set([11, 12, 32, 33]);
const TAIL_SLOTS = new Set([34, 35]);

const PIECE_ZONES: Partial<Record<number, BikeZone>> = {
  1: BikeZone.MirrorLeft,
  2: BikeZone.MirrorRight,
  3: BikeZone.IndicatorLeft,
  4: BikeZone.IndicatorRight,
  5: BikeZone.IndicatorLeft,
  6: BikeZone.IndicatorRight,
  7: BikeZone.BarLeft,
  8: BikeZone.BarRight,
  9: BikeZone.Headlight,
  10: BikeZone.Rear,
  11: BikeZone.Fork,
  12: BikeZone.SideLeft,
  13: BikeZone.SideRight,
};

const zoneOf = (group: string, kind: string, piece: number, slot: number, at: Vector3): BikeZone => {
  const tagged = PIECE_ZONES[piece];

  if (tagged !== undefined) return tagged;

  switch (group) {
    case 'frontWheel':
      return BikeZone.FrontWheel;
    case 'forkLower':
      return BikeZone.Fork;
    case 'gauge':
      return BikeZone.Gauge;
    case 'steering':
      return HEADLIGHT_SLOTS.has(slot) ? BikeZone.Headlight : BikeZone.Fork;
    case 'bars':
    case 'throttle':
    case 'leverR':
    case 'leverL':
    case 'cable':
    case 'keyring':
      return at.x < 0 ? BikeZone.BarLeft : BikeZone.BarRight;
    case 'swing':
    case 'rearWheel':
      return BikeZone.RearWheel;
    default:
      break;
  }

  if (kind === 'cockpit') return SEAT_SLOTS.has(slot) ? BikeZone.Seat : BikeZone.Tank;
  if (EXHAUST_SLOTS.has(slot)) return BikeZone.Exhaust;
  if (ENGINE_SLOTS.has(slot)) return BikeZone.Engine;
  if (TAIL_SLOTS.has(slot) || at.z > 0.55) return BikeZone.Rear;

  return BikeZone.Frame;
};

export const markZones = (name: string, geometry: BufferGeometry): Uint8Array => {
  const known = geometry.getAttribute('aZone');

  if (known) return known.array as Uint8Array;

  const [group, kind] = name.split('__');
  const points = geometry.getAttribute('position');
  const tags = geometry.getAttribute('aTag').array;
  const zones = new Uint8Array(points.count);
  const point = new Vector3();

  for (let i = 0; i < points.count; i++) {
    point.fromBufferAttribute(points, i).multiplyScalar(SPACE.span).add(SPACE.low);
    zones[i] = zoneOf(group, kind, tags[i * 4 + 1], tags[i * 4], point);
  }

  geometry.setAttribute('aZone', new BufferAttribute(zones, 1));

  return zones;
};

export const zoneDamage = (damage: Readonly<DamageState>, out: Float32Array = new Float32Array(BIKE_ZONES)): Float32Array => {
  const bend = Math.abs(damage.barBend) * 7;
  const worst = Math.max(damage.scrapeLeft, damage.scrapeRight);

  out[BikeZone.Frame] = 0;
  out[BikeZone.FrontWheel] = damage.fork * 0.55;
  out[BikeZone.Fork] = damage.fork;
  out[BikeZone.Headlight] = damage.headlight;
  out[BikeZone.Gauge] = damage.gauge;
  out[BikeZone.BarLeft] = Math.max(damage.leverLeft, bend, damage.scrapeLeft * 0.5);
  out[BikeZone.BarRight] = Math.max(damage.leverRight, bend, damage.scrapeRight * 0.5);
  out[BikeZone.MirrorLeft] = Math.max(damage.mirrorLeft, damage.leverLeft / 0.5, damage.scrapeLeft / 0.6);
  out[BikeZone.MirrorRight] = Math.max(damage.mirrorRight, damage.leverRight / 0.5, damage.scrapeRight / 0.6);
  out[BikeZone.IndicatorLeft] = damage.indicatorLeft / 0.6;
  out[BikeZone.IndicatorRight] = damage.indicatorRight / 0.6;
  out[BikeZone.Tank] = damage.tank;
  out[BikeZone.Engine] = Math.max(damage.engine, worst * 0.35);
  out[BikeZone.Exhaust] = Math.max(damage.scrapeRight * 0.85, damage.engine * 0.3);
  out[BikeZone.SideLeft] = Math.max(damage.scrapeLeft, (damage.tank + damage.scrapeLeft) / 1.35);
  out[BikeZone.SideRight] = Math.max(damage.scrapeRight, (damage.tank + damage.scrapeRight) / 1.35);
  out[BikeZone.Seat] = 0;
  out[BikeZone.Rear] = Math.max(0, damage.total - 0.25);
  out[BikeZone.RearWheel] = worst * 0.3;

  for (let zone = 0; zone < BIKE_ZONES; zone++) {
    out[zone] = saturate(out[zone]);
  }

  return out;
};
