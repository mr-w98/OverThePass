import { type Object3D, type PerspectiveCamera, Vector3 } from 'three';
import { CHASE_CURVE } from '../../bike/bikeMaterial';
import { BIKE } from '../../bike/dimensions';
import { smoothstep } from '../../core/math';
import type { DamageState, RideState } from '../../core/types';

const FACE = new Vector3(0.29, 0.134, 0.947).normalize();
const CURVE = CHASE_CURVE;
const REACH = Array.from({ length: 11 }, (_, i) => (i - 5) * 0.01);
const RISE = Array.from({ length: 7 }, (_, i) => (i - 3) * 0.011);
const TOLERANCE = Math.cos(0.042);
const EDGE = 0.97;
const VEILED = [0.78, 0.97] as const;
const GLASS = [0.053, 0.036] as const;

export const SIGHT_POINTS = [0.24, 0.2, 0.16, 0.14, 0.14, 0.12] as const;

const spot = new Vector3();
const normal = new Vector3();
const sight = new Vector3();
const toward = new Vector3();
const seenAt = new Vector3();

const whole = ({ mirrorLeft, mirrorRight, leverLeft, leverRight, scrapeLeft, scrapeRight }: Readonly<DamageState>, side: number): boolean => {
  return side < 0 ? Math.max(mirrorLeft, leverLeft / 0.5, scrapeLeft / 0.6) < 1 : Math.max(mirrorRight, leverRight / 0.5, scrapeRight / 0.6) < 1;
};

export class Sight {
  left = 0;
  right = 0;
  readonly points = SIGHT_POINTS.map(() => new Vector3());

  private bars: Object3D | null = null;
  private readonly caught = SIGHT_POINTS.map(() => false);

  forget(): void {
    this.bars = null;
    this.left = 0;
    this.right = 0;
  }

  look(cockpit: Object3D | null, camera: PerspectiveCamera, state: Readonly<RideState>, veil: number): void {
    this.bars ??= cockpit?.getObjectByName('bars__cockpit')?.parent ?? null;
    this.left = 0;
    this.right = 0;
    if (!this.bars) return;

    const clear = 1 - smoothstep(VEILED[0], VEILED[1], veil);
    if (clear <= 0) return;

    this.bars.updateWorldMatrix(true, false);
    if (whole(state.damage, -1)) this.left = clear * this.reflects(-1, this.bars, camera);
    if (whole(state.damage, 1)) this.right = clear * this.reflects(1, this.bars, camera);
  }

  private reflects(side: number, bars: Object3D, camera: PerspectiveCamera): number {
    this.caught.fill(false);

    for (const across of REACH) {
      for (const up of RISE) {
        if ((across / GLASS[0]) ** 2 + (up / GLASS[1]) ** 2 > 1.2) continue;

        const deep = (FACE.x * across * side - FACE.y * up) / FACE.z;
        spot.copy(BIKE.mirrorCenter).sub(BIKE.barClampCenter);
        spot.x *= side;
        spot.add(sight.set(across, up, deep)).applyMatrix4(bars.matrixWorld);
        seenAt.copy(spot).project(camera);
        if (seenAt.z > 1 || Math.abs(seenAt.x) > EDGE || Math.abs(seenAt.y) > EDGE) continue;

        normal.set(-FACE.x * side + across * CURVE, FACE.y + up * CURVE, FACE.z + deep * CURVE).normalize().transformDirection(bars.matrixWorld);
        sight.subVectors(spot, camera.position).normalize().reflect(normal);

        this.points.forEach((target, i) => {
          this.caught[i] ||= sight.dot(toward.subVectors(target, spot).normalize()) > TOLERANCE;
        });
      }
    }

    return SIGHT_POINTS.reduce((sum, weight, i) => sum + (this.caught[i] ? weight : 0), 0);
  }
}
