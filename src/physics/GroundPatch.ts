import type { Vector3 } from 'three';
import type { Route } from '../road/route';

const CELL = 0.5;
const SPAN = 1024;

export interface GroundHit {
  height: number;
  x: number;
  y: number;
  z: number;
}

export class GroundPatch {
  private readonly heights = new Map<number, number>();
  private readonly hit: GroundHit = { height: 0, x: 0, y: 1, z: 0 };
  private originX = 0;
  private originZ = 0;
  private hint = 0;

  constructor(private readonly course: Route) {}

  center(position: Vector3, s: number): void {
    this.heights.clear();
    this.originX = position.x - (SPAN * CELL) / 2;
    this.originZ = position.z - (SPAN * CELL) / 2;
    this.hint = s;
  }

  follow(s: number): void {
    this.hint = s;
  }

  shift(dx: number, dy: number, dz: number): void {
    this.originX += dx;
    this.originZ += dz;

    if (dy === 0) return;

    for (const [key, height] of this.heights) {
      this.heights.set(key, height + dy);
    }
  }

  private corner(ix: number, iz: number): number {
    const key = iz * 65536 + ix;
    const known = this.heights.get(key);

    if (known !== undefined) return known;

    const height = this.course.groundHeight(this.originX + ix * CELL, this.originZ + iz * CELL, this.hint);
    this.heights.set(key, height);

    return height;
  }

  sample(x: number, z: number): GroundHit {
    const gx = (x - this.originX) / CELL;
    const gz = (z - this.originZ) / CELL;
    const ix = Math.floor(gx);
    const iz = Math.floor(gz);
    const fx = gx - ix;
    const fz = gz - iz;

    const h00 = this.corner(ix, iz);
    const h10 = this.corner(ix + 1, iz);
    const h01 = this.corner(ix, iz + 1);
    const h11 = this.corner(ix + 1, iz + 1);

    const slopeX = ((h10 - h00) * (1 - fz) + (h11 - h01) * fz) / CELL;
    const slopeZ = ((h01 - h00) * (1 - fx) + (h11 - h10) * fx) / CELL;
    const scale = 1 / Math.sqrt(1 + slopeX * slopeX + slopeZ * slopeZ);
    const { hit } = this;

    hit.height = (h00 * (1 - fx) + h10 * fx) * (1 - fz) + (h01 * (1 - fx) + h11 * fx) * fz;
    hit.x = -slopeX * scale;
    hit.y = scale;
    hit.z = -slopeZ * scale;

    return hit;
  }
}
