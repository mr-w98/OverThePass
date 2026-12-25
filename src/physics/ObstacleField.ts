import { ObstacleKind, type Obstacle } from '../core/types';

export type { Obstacle } from '../core/types';

export type ObstacleKey = string | number;

export interface ObstacleHit {
  obstacle: Obstacle;
  normalS: number;
  normalD: number;
  depth: number;
}

export interface ObstacleMaterial {
  friction: number;
  restitution: number;
  hardness: number;
  height: number;
}

const BUCKET = 20;
const MARGIN = 2.5;
const NOTHING: readonly Obstacle[] = [];

const MATERIALS: Record<ObstacleKind, ObstacleMaterial> = {
  [ObstacleKind.Solid]: { friction: 0.42, restitution: 0.1, hardness: 0.85, height: 2.6 },
  [ObstacleKind.Rail]: { friction: 0.24, restitution: 0.16, hardness: 1, height: 0.8 },
  [ObstacleKind.Breakable]: { friction: 0.3, restitution: 0.06, hardness: 0.5, height: 1.5 },
  [ObstacleKind.Soft]: { friction: 0.3, restitution: 0, hardness: 0.15, height: 1.1 },
};

const DEFAULT_BREAK_IMPULSE = 340;
const DEFAULT_SOFT_DRAG = 7;

export const kindOf = (obstacle: Obstacle): ObstacleKind => obstacle.kind ?? ObstacleKind.Solid;

export const materialOf = (obstacle: Obstacle): ObstacleMaterial => MATERIALS[kindOf(obstacle)];

export const obstacleHeight = (obstacle: Obstacle): number => {
  if (obstacle.height !== undefined) return obstacle.height;

  const { height } = materialOf(obstacle);

  if (kindOf(obstacle) !== ObstacleKind.Solid) return height;

  return obstacle.radius > 0.4 && obstacle.endS === undefined ? Math.max(0.7, Math.min(height, obstacle.radius * 1.3)) : height;
};

export const breakImpulse = (obstacle: Obstacle): number => {
  return kindOf(obstacle) === ObstacleKind.Breakable ? obstacle.strength ?? DEFAULT_BREAK_IMPULSE : Infinity;
};

export const softDrag = (obstacle: Obstacle): number => obstacle.strength ?? DEFAULT_SOFT_DRAG;

export class ObstacleField {
  private readonly buckets = new Map<number, Obstacle[]>();
  private readonly groups = new Map<ObstacleKey, readonly Obstacle[]>();
  private readonly broken = new Set<Obstacle>();
  version = 0;

  private readonly hit: ObstacleHit = { obstacle: { s: 0, d: 0, radius: 0 }, normalS: 0, normalD: 0, depth: 0 };

  add(key: ObstacleKey, list: readonly Obstacle[]): void {
    this.remove(key);
    this.version++;
    this.groups.set(key, list);

    for (const obstacle of list) {
      this.visitBuckets(obstacle, (index) => {
        const bucket = this.buckets.get(index);

        if (bucket) {
          bucket.push(obstacle);
        } else {
          this.buckets.set(index, [obstacle]);
        }
      });
    }
  }

  remove(key: ObstacleKey): void {
    const list = this.groups.get(key);

    if (!list) return;

    this.version++;
    this.groups.delete(key);

    for (const obstacle of list) {
      this.broken.delete(obstacle);
      this.visitBuckets(obstacle, (index) => {
        const bucket = this.buckets.get(index);
        const at = bucket ? bucket.indexOf(obstacle) : -1;

        if (!bucket || at < 0) return;

        bucket[at] = bucket[bucket.length - 1];
        bucket.pop();

        if (bucket.length === 0) this.buckets.delete(index);
      });
    }
  }

  clear(): void {
    this.version++;
    this.buckets.clear();
    this.groups.clear();
    this.broken.clear();
  }

  private visitBuckets(obstacle: Obstacle, visit: (index: number) => void): void {
    const size = obstacle.radius + (obstacle.box ? Math.hypot(obstacle.box.halfLength, obstacle.box.halfWidth) : 0) + MARGIN;
    const from = Math.min(obstacle.s, obstacle.endS ?? obstacle.s) - size;
    const to = Math.max(obstacle.s, obstacle.endS ?? obstacle.s) + size;

    for (let index = Math.floor(from / BUCKET); index <= Math.floor(to / BUCKET); index++) {
      visit(index);
    }
  }

  near(s: number): readonly Obstacle[] {
    return this.buckets.get(Math.floor(s / BUCKET)) ?? NOTHING;
  }

  collect(s: number, reach: number, out: Set<Obstacle>): Set<Obstacle> {
    out.clear();

    for (let index = Math.floor((s - reach) / BUCKET); index <= Math.floor((s + reach) / BUCKET); index++) {
      for (const obstacle of this.buckets.get(index) ?? NOTHING) {
        if (!this.broken.has(obstacle)) out.add(obstacle);
      }
    }

    return out;
  }

  break(obstacle: Obstacle): void {
    this.version++;
    this.broken.add(obstacle);
    if ('snapped' in obstacle) obstacle.snapped = true;
  }

  uproot(id: number, s: number): void {
    const obstacle = this.near(s).find((item) => item.id === id);
    if (obstacle) this.break(obstacle);
  }

  mend(): void {
    this.version++;
    this.broken.clear();
  }

  isBroken(obstacle: Obstacle): boolean {
    return this.broken.has(obstacle);
  }

  isClear(s: number, d: number, ahead: number, reach: number): boolean {
    for (const obstacle of this.collect(s + ahead / 2, ahead / 2 + 3, new Set())) {
      if (kindOf(obstacle) === ObstacleKind.Soft) continue;

      for (let along = -1; along <= ahead; along += 0.5) {
        if (this.touch(obstacle, s + along, d, reach)) return false;
      }
    }

    return true;
  }

  private touchBox(obstacle: Obstacle, s: number, d: number, reach: number): ObstacleHit | null {
    const { halfLength, halfWidth, turn } = obstacle.box!;
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    const along = (s - obstacle.s) * cos + (d - obstacle.d) * sin;
    const across = (d - obstacle.d) * cos - (s - obstacle.s) * sin;
    const gapLong = Math.max(0, Math.abs(along) - halfLength);
    const gapWide = Math.max(0, Math.abs(across) - halfWidth);
    const distance = Math.hypot(gapLong, gapWide);
    const limit = obstacle.radius + reach;

    if (distance >= limit) return null;

    const { hit } = this;
    hit.obstacle = obstacle;
    hit.depth = limit - distance;
    hit.normalS = 0;
    hit.normalD = 1;

    return hit;
  }

  touch(obstacle: Obstacle, s: number, d: number, reach: number): ObstacleHit | null {
    if (obstacle.box) return this.touchBox(obstacle, s, d, reach);

    const spanS = (obstacle.endS ?? obstacle.s) - obstacle.s;
    const spanD = (obstacle.endD ?? obstacle.d) - obstacle.d;
    const span = spanS * spanS + spanD * spanD;
    const along = span > 0 ? Math.min(1, Math.max(0, ((s - obstacle.s) * spanS + (d - obstacle.d) * spanD) / span)) : 0;
    const awayS = s - obstacle.s - spanS * along;
    const awayD = d - obstacle.d - spanD * along;
    const limit = obstacle.radius + reach;
    const squared = awayS * awayS + awayD * awayD;

    if (squared >= limit * limit) return null;

    const distance = Math.sqrt(squared);
    const { hit } = this;
    hit.obstacle = obstacle;
    hit.depth = limit - distance;
    hit.normalS = distance > 1e-4 ? awayS / distance : 0;
    hit.normalD = distance > 1e-4 ? awayD / distance : 1;

    return hit;
  }
}
