import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { BIKE, RIDER } from '../../bike/dimensions';
import { clamp } from '../../core/math';
import { RideMode, type RideState } from '../../core/types';
import { BikePiece, Struck } from './types';

interface Volume {
  readonly a: Vector3;
  readonly b: Vector3;
  readonly radius: number;
  readonly struck: Struck;
  readonly piece: BikePiece;
}

export interface Touch {
  clearance: number;
  struck: Struck;
  piece: BikePiece;
  side: number;
}

const EPSILON = 1e-9;
const STRIDE = 0.04;
const { mirrorCenter, gripCenter, gaugeCenter } = BIKE;
const { shoulder, eye } = RIDER;

const volume = (a: Vector3, b: Vector3, radius: number, struck: Struck, piece = BikePiece.None): Volume => ({ a, b, radius, struck, piece });
const at = (point: Vector3, side: number, up = 0, back = 0): Vector3 => new Vector3(point.x * side, point.y + up, point.z + back);

const VOLUMES: readonly Volume[] = [
  volume(new Vector3(0, 0.96, 0.36), new Vector3(0, 1.27, 0.25), 0.17, Struck.Body),
  volume(at(shoulder, -1), at(shoulder, 1), 0.085, Struck.Body),
  volume(at(eye, 0, -0.02, 0.04), at(eye, 0, 0.05, 0.04), 0.15, Struck.Body),
  volume(at(mirrorCenter, -1), at(mirrorCenter, -1), 0.07, Struck.Part, BikePiece.MirrorLeft),
  volume(at(mirrorCenter, 1), at(mirrorCenter, 1), 0.07, Struck.Part, BikePiece.MirrorRight),
  volume(at(gripCenter, -1, 0, -0.06), at(gripCenter, -1.2, 0, -0.05), 0.05, Struck.Part, BikePiece.LeverLeft),
  volume(at(gripCenter, 1, 0, -0.06), at(gripCenter, 1.2, 0, -0.05), 0.05, Struck.Part, BikePiece.LeverRight),
  volume(gaugeCenter, gaugeCenter, 0.1, Struck.Part, BikePiece.Gauge),
  volume(new Vector3(0, 0.78, 0.74), new Vector3(0, 0.84, 0.98), 0.12, Struck.Part, BikePiece.Tail),
];

const between = (a0: Vector3, a1: Vector3, b0: Vector3, b1: Vector3): number => {
  const ux = a1.x - a0.x;
  const uy = a1.y - a0.y;
  const uz = a1.z - a0.z;
  const vx = b1.x - b0.x;
  const vy = b1.y - b0.y;
  const vz = b1.z - b0.z;
  const wx = a0.x - b0.x;
  const wy = a0.y - b0.y;
  const wz = a0.z - b0.z;
  const a = ux * ux + uy * uy + uz * uz;
  const b = ux * vx + uy * vy + uz * vz;
  const c = vx * vx + vy * vy + vz * vz;
  const d = ux * wx + uy * wy + uz * wz;
  const e = vx * wx + vy * wy + vz * wz;
  const scale = a * c - b * b;
  let p = scale > EPSILON ? clamp((b * e - c * d) / scale, 0, 1) : 0;
  const q = c > EPSILON ? clamp((b * p + e) / c, 0, 1) : 0;
  if (a > EPSILON) p = clamp((b * q - d) / a, 0, 1);

  return Math.hypot(wx + ux * p - vx * q, wy + uy * p - vy * q, wz + uz * p - vz * q);
};

export class Shape {
  readonly pose = new Matrix4();
  readonly touch: Touch = { clearance: Infinity, struck: Struck.Graze, piece: BikePiece.None, side: 1 };

  private readonly inverse = new Matrix4();
  private readonly euler = new Euler(0, 0, 0, 'YXZ');
  private readonly turn = new Quaternion();
  private readonly one = new Vector3(1, 1, 1);
  private readonly near = new Vector3();
  private readonly far = new Vector3();
  private readonly nearBefore = new Vector3();
  private readonly farBefore = new Vector3();
  private readonly p = new Vector3();
  private readonly q = new Vector3();
  private fresh = true;

  mount(state: Readonly<RideState>): void {
    if (state.mode === RideMode.Riding) {
      this.turn.setFromEuler(this.euler.set(state.pitch, state.yaw, state.lean));
      this.pose.compose(state.position, this.turn, this.one);
    } else {
      this.pose.compose(state.crash.bike.position, state.crash.bike.quaternion, this.one);
    }

    this.inverse.copy(this.pose).invert();
  }

  renew(): void {
    this.fresh = true;
    this.touch.clearance = Infinity;
    this.touch.piece = BikePiece.None;
  }

  sweep(from: Readonly<Vector3>, to: Readonly<Vector3>, radius: number): Touch {
    const { near, far, nearBefore, farBefore, p, q } = this;
    near.copy(from).applyMatrix4(this.inverse);
    far.copy(to).applyMatrix4(this.inverse);

    if (this.fresh) {
      nearBefore.copy(near);
      farBefore.copy(far);
      this.fresh = false;
    }

    const count = clamp(Math.ceil(Math.max(near.distanceTo(nearBefore), far.distanceTo(farBefore)) / STRIDE), 1, 12);

    for (let i = 1; i <= count && this.touch.clearance > 0; i++) {
      p.lerpVectors(nearBefore, near, i / count);
      q.lerpVectors(farBefore, far, i / count);
      this.probe(p, q, radius);
    }

    nearBefore.copy(near);
    farBefore.copy(far);

    return this.touch;
  }

  private probe(from: Vector3, to: Vector3, radius: number): void {
    const { touch } = this;

    for (const { a, b, radius: size, struck, piece } of VOLUMES) {
      const clearance = between(from, to, a, b) - size - radius;
      if (clearance >= touch.clearance) continue;

      touch.clearance = clearance;
      touch.struck = struck;
      touch.piece = piece;
      touch.side = -Math.sign(from.x + to.x) || 1;
    }
  }
}
