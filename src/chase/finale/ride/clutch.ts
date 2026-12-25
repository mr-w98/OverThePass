import { Quaternion, Vector3 } from 'three';
import { fitHand, type Hand, SLOTS } from '../Hand';
import { type Frame, frameOf } from '../frame';

export interface Clutch {
  readonly wrist: Vector3;
  readonly facing: Quaternion;
  readonly fingers: Float32Array;
}

const CINCH = { along: 0.221, radius: 0.0425 };

const FINGERS = [1, 2, 3, 4].flatMap((i) => [0, 1, 2, 3].map((k) => i * SLOTS + k));
const THUMB = [0, 1, 2, 3, 4];
const spot = new Vector3();
const other = new Vector3();
const rest = new Quaternion();
const start = new Quaternion();
const drift = new Quaternion();

const snapshot = (hand: Hand): Clutch => ({ wrist: hand.wrist.clone(), facing: hand.facing.clone(), fingers: hand.fingers.slice() });

const gapTo = (point: Vector3, radius: number): number => Math.hypot(point.y, point.z) - CINCH.radius - radius;

export const clutchArm = (hand: Hand): { grip: Clutch; open: Clutch; error: number } => {
  hand.shape([
    [0.2, 0.35, 0.35, 0.35, 0.5],
    [0.7, 0.75, 0.5, 0.1, 0],
    [0.75, 0.8, 0.5, 0.02, 0],
    [0.75, 0.8, 0.5, -0.05, 0],
    [0.7, 0.75, 0.5, -0.12, 0],
  ]);
  frameOf(hand.along, hand.inward, rest).invert();
  frameOf(new Vector3(-0.12, 0.66, 0.74), new Vector3(0, -0.75, 0.66), hand.facing).multiply(rest);
  spot.subVectors(hand.digits[2].rest[0], hand.root).multiplyScalar(0.62).applyQuaternion(hand.facing);
  hand.wrist.set(CINCH.along + 0.012, 0.047, -0.033).sub(spot);
  hand.solve();
  const seed = hand.fingers.slice();
  start.copy(hand.facing);
  const stations = [0, 0.030, 0.008, -0.014, -0.034];

  const error = fitHand({
    hand,
    free: [...THUMB, ...FINGERS],
    score: (out) => {
      for (let i = 1; i < 5; i++) {
        hand.pad(i, spot);
        out.push(gapTo(spot, 0) * 90, (spot.x - CINCH.along - stations[i]) * 16);

        for (const [k, share, weight] of [[0, 0.35, 30], [0, 0.9, 40], [1, 0.5, 50]] as const) {
          other.lerpVectors(hand.digits[i].points[k], hand.digits[i].points[k + 1], share);
          out.push(gapTo(other, hand.digits[i].radius[k]) * weight);
        }
      }

      hand.pad(0, spot);
      out.push(gapTo(spot, 0) * 90, (spot.x - CINCH.along - 0.03) * 18, (Math.atan2(spot.z, -spot.y) + 0.35) * 0.6);

      for (const { points, radius } of hand.digits) {
        for (const k of [0, 1, 2]) {
          for (const share of [0.2, 0.6, 0.95]) {
            other.lerpVectors(points[k], points[k + 1], share);
            out.push(Math.min(0, gapTo(other, radius[k])) * 110);
          }
        }
      }

      for (const i of [1, 2, 3, 4]) {
        other.lerpVectors(hand.wrist, hand.digits[i].points[0], 0.65);
        out.push(Math.min(0, gapTo(other, 0.0118)) * 90);
        other.lerpVectors(hand.wrist, hand.digits[i].points[0], 0.95);
        out.push(gapTo(other, 0.0118) * 40);
      }

      for (let i = 0; i < hand.fingers.length; i++) out.push((hand.fingers[i] - seed[i]) * 0.07);

      drift.copy(hand.facing).invert().multiply(start);
      out.push(drift.x * 0.5, drift.y * 0.5, drift.z * 0.5);
    },
  }, 60);

  for (let i = 1; i < 5; i++) hand.wrap(i, gapTo, [1.5, 1.6, 1.25], 0.0014);
  const grip = snapshot(hand);

  hand.shape([
    [-0.35, 0.05, 0.1, 0.5, 0.2],
    [-0.15, 0.16, 0.2, 0.2, 0],
    [-0.12, 0.15, 0.2, 0.04, 0],
    [-0.12, 0.18, 0.2, -0.12, 0],
    [-0.08, 0.18, 0.2, -0.28, 0],
  ]);

  return { grip, open: snapshot(hand), error };
};

export const carry = (frame: Frame, clutch: Clutch, hand: Hand): void => {
  frame.out(clutch.wrist, hand.wrist);
  frame.face(clutch.facing, hand.facing);
};
