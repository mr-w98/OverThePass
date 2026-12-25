import { type BufferAttribute, type InterleavedBufferAttribute, Quaternion, type SkinnedMesh, Vector3 } from 'three';
import { DIGITS, type Joint, type Side, type Skeleton } from '../creature/Skeleton';

export const SLOTS = 5;

export type Shape = readonly (readonly [base: number, middle: number, tip: number, spread: number, roll: number])[];

export type Sense = (point: Vector3, radius: number) => number;

interface Digit {
  joints: readonly [Joint, Joint, Joint];
  rest: readonly [Vector3, Vector3, Vector3, Vector3];
  curl: Vector3;
  volar: Vector3;
  radius: [number, number, number];
  points: readonly [Vector3, Vector3, Vector3, Vector3];
  turns: readonly [Quaternion, Quaternion, Quaternion];
}

const LEAST = 0.0045;
const WIDEST = 0.014;

const span = new Vector3();
const spot = new Vector3();
const probe = new Vector3();
const spreadTurn = new Quaternion();
const rollTurn = new Quaternion();
const curlTurn = new Quaternion();

export class Hand {
  readonly wrist = new Vector3();
  readonly facing = new Quaternion();
  readonly along = new Vector3();
  readonly inward = new Vector3();
  readonly fingers = new Float32Array(DIGITS.length * SLOTS);
  readonly root: Vector3;
  readonly digits: readonly Digit[];

  private readonly spreadAxis = new Vector3();

  constructor(skeleton: Skeleton, side: Side, mesh: SkinnedMesh) {
    const joint = (name: string): Joint => skeleton.joint(name + side);
    this.root = joint('hand').rest;
    this.along.subVectors(joint('middle1').rest, this.root).normalize();
    const across = new Vector3().subVectors(joint('index1').rest, joint('little1').rest).normalize();
    this.inward.crossVectors(this.along, across).normalize();
    spot.set(0, 0, 0);

    for (const name of DIGITS.slice(1)) {
      span.subVectors(skeleton.end(`${name}3${side}`), joint(`${name}1`).rest);
      spot.add(span.addScaledVector(this.along, -span.dot(this.along)));
    }

    if (spot.dot(this.inward) < 0) this.inward.negate();
    this.spreadAxis.copy(this.inward).multiplyScalar(Math.sign(span.crossVectors(this.inward, this.along).dot(across)) || 1);

    this.digits = DIGITS.map((name, i) => {
      const joints = [joint(`${name}1`), joint(`${name}2`), joint(`${name}3`)] as const;
      const end = skeleton.end(`${name}3${side}`).clone();
      const line = new Vector3().subVectors(end, joints[0].rest).normalize();
      const press = i === 0 ? new Vector3().copy(this.inward).multiplyScalar(0.64).addScaledVector(across, -0.76) : this.inward;
      const curl = new Vector3().crossVectors(line, press).normalize();
      span.subVectors(end, joints[2].rest).normalize();

      return {
        joints,
        rest: [joints[0].rest, joints[1].rest, joints[2].rest, end] as const,
        curl,
        volar: new Vector3().crossVectors(curl, span).normalize(),
        radius: [0.009, 0.008, 0.0072],
        points: [new Vector3(), new Vector3(), new Vector3(), new Vector3()] as const,
        turns: [new Quaternion(), new Quaternion(), new Quaternion()] as const,
      };
    });

    this.measure(mesh);
    this.wrist.copy(this.root);
    this.solve();
  }

  private measure({ geometry, skeleton }: SkinnedMesh): void {
    const points = geometry.getAttribute('position') as BufferAttribute | InterleavedBufferAttribute;
    const slots = geometry.getAttribute('skinIndex');
    const weights = geometry.getAttribute('skinWeight');
    const owner = new Map<string, [Digit, number]>();
    const found = new Map<number[], [Digit, number]>();
    const heaps = new Map<string, number[]>();

    for (const digit of this.digits) {
      digit.joints.forEach(({ name }, k) => {
        const heap: number[] = [];
        owner.set(name, [digit, k]);
        heaps.set(name, heap);
        found.set(heap, [digit, k]);
      });
    }

    for (let i = 0; i < points.count; i++) {
      let best = 0;

      for (let k = 1; k < 4; k++) {
        if (weights.getComponent(i, k) > weights.getComponent(i, best)) best = k;
      }

      const name = skeleton.bones[slots.getComponent(i, best)]?.name ?? '';
      const own = owner.get(name);
      if (!own || weights.getComponent(i, best) < 0.55) continue;

      const [{ rest, curl }, k] = own;
      span.subVectors(rest[k + 1], rest[k]);
      spot.fromBufferAttribute(points, i).sub(rest[k]);
      const t = spot.dot(span) / span.lengthSq();
      if (t < 0.2 || t > 0.85) continue;

      spot.addScaledVector(span, -t);
      probe.crossVectors(curl, span).normalize();
      const deep = spot.dot(probe);
      if (deep > 0) heaps.get(name)?.push(deep);
    }

    for (const [heap, [digit, k]] of found) {
      if (heap.length < 6) continue;

      heap.sort((a, b) => a - b);
      digit.radius[k] = Math.min(WIDEST, Math.max(LEAST, heap[Math.floor(heap.length * 0.86)]));
    }
  }

  shape(shape: Shape, share = 1): void {
    shape.forEach((digit, i) => {
      for (let k = 0; k < SLOTS; k++) {
        this.fingers[i * SLOTS + k] += (digit[k] - this.fingers[i * SLOTS + k]) * share;
      }
    });
  }

  solve(only = -1): void {
    for (let i = 0; i < this.digits.length; i++) {
      if (only < 0 || only === i) this.bend(i);
    }
  }

  private bend(i: number): void {
    const { rest, curl, points, turns } = this.digits[i];
    const at = i * SLOTS;
    points[0].subVectors(rest[0], this.root).applyQuaternion(this.facing).add(this.wrist);
    spreadTurn.setFromAxisAngle(this.spreadAxis, this.fingers[at + 3]);
    rollTurn.setFromAxisAngle(this.along, this.fingers[at + 4]);

    for (let k = 0; k < 3; k++) {
      curlTurn.setFromAxisAngle(curl, this.fingers[at + k]);
      if (k === 0) turns[0].copy(this.facing).multiply(spreadTurn).multiply(rollTurn).multiply(curlTurn);
      else turns[k].copy(turns[k - 1]).multiply(curlTurn);

      points[k + 1].subVectors(rest[k + 1], rest[k]).applyQuaternion(turns[k]).add(points[k]);
    }
  }

  apply(): void {
    this.digits.forEach(({ joints, curl }, i) => {
      const at = i * SLOTS;
      spreadTurn.setFromAxisAngle(this.spreadAxis, this.fingers[at + 3]);
      rollTurn.setFromAxisAngle(this.along, this.fingers[at + 4]);

      joints.forEach((joint, k) => {
        joint.turn.setFromAxisAngle(curl, this.fingers[at + k]);
        if (k === 0) joint.turn.premultiply(rollTurn).premultiply(spreadTurn);
      });
    });
  }

  volar(i: number, out: Vector3): Vector3 {
    return out.copy(this.digits[i].volar).applyQuaternion(this.digits[i].turns[2]);
  }

  pad(i: number, out: Vector3, share = 0.58): Vector3 {
    const { points, radius } = this.digits[i];
    this.volar(i, probe);

    return out.lerpVectors(points[2], points[3], share).addScaledVector(probe, radius[2]);
  }

  gap(i: number, sense: Sense, from = 0): number {
    const { points, radius } = this.digits[i];
    let least = Infinity;

    for (let k = from; k < 3; k++) {
      for (const share of [0.25, 0.5, 0.75, 1]) {
        if (k === 2 && share > 0.8) continue;

        probe.lerpVectors(points[k], points[k + 1], share);
        least = Math.min(least, sense(probe, radius[k]));
      }
    }

    return least;
  }

  wrap(i: number, sense: Sense, limits: readonly [number, number, number], sunk: number): void {
    const at = i * SLOTS;
    const { points, radius } = this.digits[i];

    for (let k = 0; k < 3; k++) {
      let low = k === 0 ? -0.6 : -0.04;
      let high = limits[k];
      for (let n = k + 1; n < 3; n++) this.fingers[at + n] = 0;

      for (let n = 0; n < 9; n++) {
        const angle = (low + high) / 2;
        this.fingers[at + k] = angle;
        this.bend(i);
        let least = Infinity;

        for (const share of [0.4, 0.7, 1]) {
          probe.lerpVectors(points[k], points[k + 1], k === 2 ? share * 0.8 : share);
          least = Math.min(least, sense(probe, radius[k]));
        }

        if (least > -sunk) low = angle;
        else high = angle;
      }

      this.fingers[at + k] = low;
    }

    this.bend(i);
  }
}

export interface Fit {
  hand: Hand;
  free: readonly number[];
  still?: boolean;
  score: (out: number[]) => void;
}

const AXES = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)] as const;
const NUDGE = 1e-3;

export const fitHand = ({ hand, free, still = false, score }: Fit, rounds = 40): number => {
  const body = still ? 0 : 6;
  const count = body + free.length;
  const base = { wrist: new Vector3(), facing: new Quaternion(), fingers: new Float32Array(hand.fingers.length) };
  const turn = new Quaternion();
  const keep = (): void => {
    base.wrist.copy(hand.wrist);
    base.facing.copy(hand.facing);
    base.fingers.set(hand.fingers);
  };

  const move = (step: ArrayLike<number>): void => {
    hand.wrist.copy(base.wrist);
    hand.facing.copy(base.facing);
    hand.fingers.set(base.fingers);

    for (let k = 0; k < 3 && !still; k++) {
      hand.wrist.addScaledVector(AXES[k], step[k] * 0.1);
      hand.facing.premultiply(turn.setFromAxisAngle(AXES[k], step[k + 3]));
    }

    free.forEach((slot, k) => {
      hand.fingers[slot] += step[body + k];
    });
    hand.facing.normalize();
    hand.solve();
  };

  const read = (): number[] => {
    const out: number[] = [];
    score(out);

    return out;
  };

  const total = (values: readonly number[]): number => values.reduce((sum, value) => sum + value * value, 0);
  const step = new Float64Array(count);
  let damping = 1e-3;
  keep();
  hand.solve();
  let now = read();
  let cost = total(now);

  for (let round = 0; round < rounds; round++) {
    const slopes: number[][] = [];

    for (let k = 0; k < count; k++) {
      step.fill(0);
      step[k] = NUDGE;
      move(step);
      slopes.push(read().map((value, i) => (value - now[i]) / NUDGE));
    }

    let better = false;

    for (let tries = 0; tries < 6 && !better; tries++) {
      const rows = slopes.map((a, i) => {
        const row = slopes.map((b) => a.reduce((sum, value, n) => sum + value * b[n], 0));
        row[i] = row[i] * (1 + damping) + 1e-7;
        row.push(-a.reduce((sum, value, n) => sum + value * now[n], 0));

        return row;
      });

      for (let i = 0; i < count; i++) {
        let pivot = i;
        for (let j = i + 1; j < count; j++) if (Math.abs(rows[j][i]) > Math.abs(rows[pivot][i])) pivot = j;
        [rows[i], rows[pivot]] = [rows[pivot], rows[i]];

        for (let j = i + 1; j < count; j++) {
          const share = rows[j][i] / rows[i][i];
          for (let n = i; n <= count; n++) rows[j][n] -= rows[i][n] * share;
        }
      }

      for (let i = count - 1; i >= 0; i--) {
        let value = rows[i][count];
        for (let n = i + 1; n < count; n++) value -= rows[i][n] * step[n];
        step[i] = value / rows[i][i];
      }

      for (let i = 0; i < count; i++) step[i] = Math.max(-0.35, Math.min(0.35, step[i]));
      move(step);
      const next = read();
      const reached = total(next);

      if (reached < cost) {
        better = true;
        damping *= 0.4;
        const gain = cost - reached;
        now = next;
        cost = reached;
        keep();
        if (gain < cost * 1e-5) return cost;
      } else {
        damping *= 6;
      }
    }

    if (!better) break;
  }

  hand.wrist.copy(base.wrist);
  hand.facing.copy(base.facing);
  hand.fingers.set(base.fingers);
  hand.solve();

  return cost;
};
