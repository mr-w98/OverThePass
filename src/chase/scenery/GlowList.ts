import { Vector3, Vector4 } from 'three';

const LIMIT = 4;

export interface SceneGlow {
  readonly place: Vector4;
  readonly tint: Vector3;
  round: number;
}

export class GlowList {
  readonly list: readonly SceneGlow[] = Array.from({ length: LIMIT }, () => ({ place: new Vector4(), tint: new Vector3(1, 1, 1), round: 0 }));
  count = 0;

  restart(): void {
    this.count = 0;
  }

  add(at: Readonly<Vector3>, power: number, tint: Readonly<Vector3>, round: number): void {
    if (power <= 0 || this.count >= LIMIT) return;

    const glow = this.list[this.count++];
    glow.place.set(at.x, at.y, at.z, power);
    glow.tint.copy(tint);
    glow.round = round;
  }
}
