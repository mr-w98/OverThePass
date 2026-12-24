import { Vector2, Vector3 } from 'three';
import { type Bay, createFrame } from '../road/course';
import type { Route } from '../road/route';

const INNER = -4.4;
const OUTER = -9.2;
const HEIGHT = 3.35;
const REACH = 160;

export class ShelterRoof {
  readonly center = new Vector3(0, -1e5, 0);
  readonly tangent = new Vector2(0, -1);
  readonly half = new Vector2(0, 0);

  private readonly frame = createFrame();
  private current: Bay | null = null;

  constructor(private readonly course: Route) {}

  follow(s: number): void {
    const bay = this.course.nearestBay(s);
    const near = s > bay.shelterStart - REACH && s < bay.shelterEnd + REACH ? bay : null;

    if (near === this.current) return;

    this.current = near;

    if (!near) {
      this.center.y = -1e5;

      return;
    }

    const middle = (near.shelterStart + near.shelterEnd) / 2;
    this.course.frameAt(middle, this.frame);
    this.course.toWorld(middle, (INNER + OUTER) / 2, this.center);
    this.center.y += HEIGHT;
    this.tangent.set(-Math.sin(this.frame.yaw), -Math.cos(this.frame.yaw));
    this.half.set((near.shelterEnd - near.shelterStart) / 2, (INNER - OUTER) / 2);
  }

  covers(x: number, y: number, z: number, velocity: Vector3): boolean {
    if (y > this.center.y) return false;

    const time = (this.center.y - y) / Math.max(1, -velocity.y);
    const dx = x - velocity.x * time - this.center.x;
    const dz = z - velocity.z * time - this.center.z;
    const along = dx * this.tangent.x + dz * this.tangent.y;
    const across = dx * this.tangent.y - dz * this.tangent.x;

    return Math.abs(along) < this.half.x && Math.abs(across) < this.half.y;
  }

  shift(dx: number, dy: number, dz: number): void {
    this.center.x += dx;
    this.center.y += dy;
    this.center.z += dz;
  }

  forget(): void {
    this.current = null;
    this.center.y = -1e5;
  }
}
