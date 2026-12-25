import { Matrix4, type Object3D, Quaternion, Vector3 } from 'three';
import { clamp, lerp, saturate, smoothstep } from '../../core/math';
import type { RideState } from '../../core/types';
import type { Arm, Surface } from './Arm';
import { REACHES } from './holds';

enum Part {
  Seat = 0,
  Tank = 1,
  Sleeve = 2,
  Helmet = 3,
}

const PARTS = [Part.Seat, Part.Tank, Part.Sleeve, Part.Helmet] as const;
const FLESH = 0.008;
const SEAT_END = 0.751;
const SEAT_ROUND = 0.022;
const SEAT = [
  { z: 0.5, wide: 0.13, top: 0.856, under: 0.795 },
  { z: 0.6, wide: 0.125, top: 0.867, under: 0.805 },
  { z: 0.66, wide: 0.112, top: 0.878, under: 0.816 },
  { z: 0.7, wide: 0.098, top: 0.884, under: 0.823 },
  { z: 0.73, wide: 0.082, top: 0.881, under: 0.824 },
  { z: 0.75, wide: 0.068, top: 0.868, under: 0.828 },
] as const;
const TANK = [
  { z: -0.34, wide: 0.12, top: 0.985 },
  { z: -0.28, wide: 0.133, top: 0.992 },
  { z: -0.22, wide: 0.153, top: 0.987 },
  { z: -0.16, wide: 0.158, top: 0.98 },
  { z: -0.1, wide: 0.162, top: 0.972 },
  { z: -0.04, wide: 0.156, top: 0.956 },
  { z: 0.02, wide: 0.141, top: 0.932 },
  { z: 0.08, wide: 0.13, top: 0.896 },
] as const;
const TANK_ROUND = 0.075;
const TANK_DEEP = 0.2;
const LAMP = { y: 0.829, z: 0.79, wide: 0.076, high: 0.017, deep: 0.032 };
const ELBOW = new Vector3(0.39, 1.075, 0.1);
const CUFF = new Vector3(0.366, 1.118, -0.19);
const SLEEVE = 0.04;
const SHELL = 0.158;
const BEHIND_EYE = 0.045;
const PALM_OFF = 0.012;
const CROOKED = 0.32;
const HOVER = [
  [0.16, 0.1, 0.05],
  [0.13, 0.16, -0.02],
  [0.14, 0.12, -0.42],
] as const;

const spot = new Vector3();
const along = new Vector3();
const inward = new Vector3();
const normal = new Vector3();
const palm = new Vector3();
const nextPalm = new Vector3();
const nextFacing = new Quaternion();
const turn = new Quaternion();
const ONE = new Vector3(1, 1, 1);

const box = (x: number, y: number, z: number, round: number): number => {
  const ax = Math.max(x + round, 0);
  const ay = Math.max(y + round, 0);
  const az = Math.max(z + round, 0);

  return Math.hypot(ax, ay, az) + Math.min(Math.max(x, y, z) + round, 0) - round;
};

const rung = <T extends { readonly z: number }>(table: readonly T[], z: number): readonly [T, T, number] => {
  let at = 1;

  while (at < table.length - 1 && z > table[at].z) {
    at++;
  }

  const [a, b] = [table[at - 1], table[at]];

  return [a, b, clamp((z - a.z) / (b.z - a.z), 0, 1)];
};

const seatGap = ({ x, y, z }: Vector3): number => {
  const [a, b, t] = rung(SEAT, z);
  const top = lerp(a.top, b.top, t);
  const under = lerp(a.under, b.under, t);
  const seat = box(Math.abs(x) - lerp(a.wide, b.wide, t), Math.abs(y - (top + under) / 2) - (top - under) / 2, z - SEAT_END, SEAT_ROUND);
  const lamp = box(Math.abs(x) - LAMP.wide, Math.abs(y - LAMP.y) - LAMP.high, Math.abs(z - LAMP.z) - LAMP.deep, 0.008);

  return Math.min(seat, lamp);
};

const tankGap = ({ x, y, z }: Vector3): number => {
  const [a, b, t] = rung(TANK, z);
  const top = lerp(a.top, b.top, t);

  return box(Math.abs(x) - lerp(a.wide, b.wide, t), Math.abs(y - top + TANK_DEEP / 2) - TANK_DEEP / 2, Math.abs(z + 0.13) - 0.24, TANK_ROUND);
};

export class BikeGrip implements Surface {
  readonly palm = new Vector3();
  readonly facing = new Quaternion();
  readonly tail = new Vector3();
  held = 0;

  private readonly fromBike = new Matrix4();
  private readonly toBike = new Matrix4();
  private readonly bikeTurn = new Quaternion();
  private readonly eye = new Vector3();
  private chassis: Object3D | null = null;
  private part = Part.Seat;
  private side = 1;
  private round = 0;

  forget(): void {
    this.chassis = null;
    this.held = 0;
  }

  follow(cockpit: Object3D | null, state: Readonly<RideState>, toRoot: Matrix4, gaze: Readonly<Vector3>): void {
    this.chassis ??= cockpit?.getObjectByName('chassis__cockpit')?.parent ?? null;

    if (this.chassis) {
      this.chassis.updateWorldMatrix(true, false);
      this.fromBike.multiplyMatrices(toRoot, this.chassis.matrixWorld);
    } else {
      turn.setFromAxisAngle(spot.set(0, 1, 0), state.yaw);
      this.fromBike.compose(state.position, turn, ONE).premultiply(toRoot);
    }

    this.toBike.copy(this.fromBike).invert();
    this.bikeTurn.setFromRotationMatrix(this.fromBike);
    this.eye.copy(gaze).applyMatrix4(this.toBike);
    this.tail.set(0, 0.88, 0.74).applyMatrix4(this.fromBike);
  }

  enter(point: Vector3): Vector3 {
    return point.applyMatrix4(this.fromBike);
  }

  private place(arm: Arm, part: Part, out: Vector3, facing: Quaternion): void {
    const x = -this.side;

    if (part === Part.Seat) {
      out.set(x * 0.03, 0.892, 0.735);
      along.set(-x * 0.62, -0.06, -0.78);
      inward.set(0, -1, -0.06);
    } else if (part === Part.Tank) {
      out.set(x * 0.118, 1.004, -0.255);
      along.set(-x * 0.5, 0.02, -0.86);
      inward.set(-x * 0.4, -0.9, 0);
    } else if (part === Part.Sleeve) {
      out.lerpVectors(ELBOW, CUFF, 0.98);
      out.x *= x;
      normal.set(x * 0.5, 0.86, 0.05).normalize();
      out.addScaledVector(normal, SLEEVE + PALM_OFF);
      inward.copy(normal).negate();
      along.set(-x * 0.86, -0.1, -0.42);
    } else {
      this.cap(x, out);
    }

    arm.orient(along.normalize(), inward.addScaledVector(along, -inward.dot(along)).normalize(), facing);
  }

  private cap(x: number, out: Vector3): void {
    const { eye, round } = this;
    normal.set(x * CROOKED, Math.cos(round), -Math.sin(round)).normalize();
    out.copy(eye);
    out.z += BEHIND_EYE;
    out.addScaledVector(normal, SHELL + PALM_OFF);
    inward.copy(normal).negate();
    along.set(-x * 0.2, -Math.sin(round), -Math.cos(round));
  }

  hold(arm: Arm, climb: number, side: number, slip: number, flung: number): void {
    this.side = side;
    this.round = lerp(0.5, 0.98, smoothstep(0.72, 1, climb)) - slip * 0.4;
    let at = 0;

    while (at < REACHES.length && climb >= REACHES[at][1]) {
      at++;
    }

    const share = at < REACHES.length ? smoothstep(REACHES[at][0], REACHES[at][1], climb) : 0;
    this.part = PARTS[share < 0.5 ? at : at + 1];
    this.place(arm, PARTS[at], palm, nextFacing);
    if (at === Part.Seat) palm.z += slip * 0.075;
    if (at === Part.Tank) palm.set(palm.x - side * slip * 0.03, palm.y - slip * 0.01, palm.z + slip * 0.13);
    if (at === Part.Sleeve) palm.z += slip * 0.12;

    this.facing.copy(nextFacing);

    if (share > 0) {
      this.place(arm, PARTS[at + 1], nextPalm, nextFacing);
      const arch = Math.sin(share * Math.PI);
      const [out, up, back] = HOVER[at];
      palm.lerp(nextPalm, share);
      palm.x += -side * arch * out;
      palm.y += arch * up;
      palm.z += arch * back;
      this.facing.slerp(nextFacing, smoothstep(0, 0.75, share));
    }

    this.held = (1 - saturate(Math.sin(share * Math.PI) * 1.7)) * (1 - 0.7 * flung);
    this.palm.copy(palm).applyMatrix4(this.fromBike);
    this.facing.premultiply(this.bikeTurn);
  }

  shortAt(climb: number, side: number, out: Vector3): Vector3 {
    const up = smoothstep(0.46, 0.56, climb);
    const over = smoothstep(0.76, 0.86, climb);
    out.set(-0.082, 0.86, 0.785).lerp(spot.set(side > 0 ? -0.2 : -0.12, 1.02, 0.63), up).lerp(spot.set(side > 0 ? -0.24 : -0.07, 1.27, 0.5), over);
    out.y += 0.08 * (Math.sin(up * Math.PI) + Math.sin(over * Math.PI));

    return out.applyMatrix4(this.fromBike);
  }

  gap(point: Vector3): number {
    spot.copy(point).applyMatrix4(this.toBike);
    if (this.part === Part.Seat) return seatGap(spot) - FLESH;

    if (this.part === Part.Tank) return tankGap(spot) - FLESH;

    if (this.part === Part.Sleeve) {
      spot.x = Math.abs(spot.x);
      along.subVectors(CUFF, ELBOW);
      const t = clamp(inward.subVectors(spot, ELBOW).dot(along) / along.lengthSq(), 0, 1);

      return inward.addScaledVector(along, -t).length() - SLEEVE - FLESH;
    }

    const { eye } = this;

    return Math.hypot(spot.x - eye.x, spot.y - eye.y, spot.z - eye.z - BEHIND_EYE) - SHELL - FLESH;
  }
}
