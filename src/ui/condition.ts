import { BIKE_ZONES, BikeZone, zoneDamage } from '../bike/bikeZones';
import type { DamageState } from '../core/types';

export enum ConditionPart {
  Mirrors = 'mirrors',
  Gauge = 'gauge',
  Bars = 'bars',
  Headlight = 'headlight',
  Indicators = 'indicators',
  Front = 'front',
  Tank = 'tank',
  Engine = 'engine',
  Exhaust = 'exhaust',
  Side = 'side',
  Rear = 'rear',
}

export const PARTS: readonly ConditionPart[] = Object.values(ConditionPart);

interface PartInfo {
  name: string;
  zones: readonly BikeZone[];
  sided?: boolean;
  loose?: boolean;
  words: readonly [number, string][];
}

export const PART_INFO: Record<ConditionPart, PartInfo> = {
  [ConditionPart.Mirrors]: {
    name: '백미러',
    zones: [BikeZone.MirrorLeft, BikeZone.MirrorRight],
    sided: true,
    loose: true,
    words: [[0.45, '긁힘'], [0.995, '헐거움'], [1, '떨어짐']],
  },
  [ConditionPart.Gauge]: {
    name: '계기판',
    zones: [BikeZone.Gauge],
    words: [[0.3, '실금'], [0.7, '금 감'], [1, '깨짐']],
  },
  [ConditionPart.Bars]: {
    name: '핸들과 레버',
    zones: [BikeZone.BarLeft, BikeZone.BarRight],
    sided: true,
    words: [[0.3, '긁힘'], [0.7, '휨'], [1, '심하게 휨']],
  },
  [ConditionPart.Headlight]: {
    name: '전조등',
    zones: [BikeZone.Headlight],
    words: [[0.3, '긁힘'], [0.75, '금 감'], [0.92, '깨짐'], [1, '꺼짐']],
  },
  [ConditionPart.Indicators]: {
    name: '방향지시등',
    zones: [BikeZone.IndicatorLeft, BikeZone.IndicatorRight],
    sided: true,
    loose: true,
    words: [[0.4, '긁힘'], [0.995, '금 감'], [1, '떨어짐']],
  },
  [ConditionPart.Front]: {
    name: '포크와 앞바퀴',
    zones: [BikeZone.Fork, BikeZone.FrontWheel],
    words: [[0.25, '긁힘'], [0.75, '뒤틀림'], [1, '심하게 뒤틀림']],
  },
  [ConditionPart.Tank]: {
    name: '연료 탱크',
    zones: [BikeZone.Tank],
    words: [[0.31, '긁힘'], [0.65, '찌그러짐'], [1, '크게 찌그러짐']],
  },
  [ConditionPart.Engine]: {
    name: '엔진',
    zones: [BikeZone.Engine],
    words: [[0.35, '긁힘'], [0.7, '커버 손상'], [1, '크게 손상']],
  },
  [ConditionPart.Exhaust]: {
    name: '배기관',
    zones: [BikeZone.Exhaust],
    words: [[0.35, '긁힘'], [0.7, '찌그러짐'], [1, '크게 찌그러짐']],
  },
  [ConditionPart.Side]: {
    name: '옆면',
    zones: [BikeZone.SideLeft, BikeZone.SideRight],
    sided: true,
    words: [[0.4, '긁힘'], [0.995, '깊게 긁힘'], [1, '커버 떨어짐']],
  },
  [ConditionPart.Rear]: {
    name: '뒤쪽',
    zones: [BikeZone.Rear, BikeZone.RearWheel],
    words: [[0.3, '긁힘'], [0.55, '흔들림'], [1, '번호판 떨어짐']],
  },
};

export const SOUND = 0.02;
const TANK_SCRAPE = 0.3;
const SIDE_GAP = 0.18;

export interface PartCondition {
  level: number;
  percent: number;
  text: string;
}

export const partOfZone = (zone: BikeZone): ConditionPart | null => {
  return PARTS.find((part) => PART_INFO[part].zones.includes(zone)) ?? null;
};

export class Condition {
  readonly parts: Record<ConditionPart, PartCondition>;
  percent = 0;

  private readonly zones = new Float32Array(BIKE_ZONES);

  constructor() {
    this.parts = Object.fromEntries(PARTS.map((part) => [part, { level: 0, percent: 0, text: '멀쩡함' }])) as Record<ConditionPart, PartCondition>;
  }

  read(damage: Readonly<DamageState>): void {
    zoneDamage(damage, this.zones);
    this.zones[BikeZone.Tank] = Math.max(this.zones[BikeZone.Tank], Math.max(damage.scrapeLeft, damage.scrapeRight) * TANK_SCRAPE);

    for (const part of PARTS) {
      const { zones } = PART_INFO[part];
      const level = Math.max(...zones.map((zone) => this.zones[zone]));
      const percent = level > SOUND ? Math.max(1, Math.round(level * 100)) : 0;
      const known = this.parts[part];
      known.level = level;

      if (percent === known.percent) continue;

      known.percent = percent;
      known.text = this.describe(part, level);
    }

    const worst = Math.max(...PARTS.map((part) => this.parts[part].percent));
    this.percent = worst > 0 ? Math.max(1, Math.round(damage.total * 100)) : 0;
  }

  zone(zone: BikeZone): number {
    return this.zones[zone];
  }

  private describe(part: ConditionPart, level: number): string {
    if (level <= SOUND) return '멀쩡함';

    const { zones, sided, words } = PART_INFO[part];
    const word = (words.find(([limit]) => level < limit) ?? words[words.length - 1])[1];
    if (!sided) return word;

    const [left, right] = zones.map((zone) => this.zones[zone]);
    if (Math.min(left, right) > SOUND && Math.abs(left - right) < SIDE_GAP) return '양쪽 ' + word;

    return (left > right ? '왼쪽 ' : '오른쪽 ') + word;
  }
}
