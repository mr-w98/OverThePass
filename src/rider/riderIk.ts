import { Matrix4, Quaternion, Vector3 } from 'three';

const axisA = new Vector3();
const axisB = new Vector3();
const axisC = new Vector3();
const basis = new Matrix4();
const turn = new Quaternion();

export const makeFrame = (forward: Vector3, normal: Vector3, out: Quaternion): Quaternion => {
  axisA.copy(forward).normalize();
  axisB.copy(normal).addScaledVector(axisA, -normal.dot(axisA)).normalize();
  axisC.crossVectors(axisA, axisB);
  basis.makeBasis(axisA, axisB, axisC);

  return out.setFromRotationMatrix(basis);
};

export const solveJoint = (
  root: Vector3,
  tip: Vector3,
  pole: Vector3,
  first: number,
  second: number,
  out: Vector3,
): Vector3 => {
  axisA.subVectors(tip, root);
  const reach = Math.max(Math.min(axisA.length(), (first + second) * 0.9995), Math.abs(first - second) + 1e-4);
  axisA.normalize();

  const along = (first * first - second * second + reach * reach) / (2 * reach);
  const height = Math.sqrt(Math.max(0, first * first - along * along));
  axisB.copy(pole).addScaledVector(axisA, -pole.dot(axisA)).normalize();

  return out.copy(root).addScaledVector(axisA, along).addScaledVector(axisB, height);
};

export const twistAngle = (rotation: Quaternion, axis: Vector3): number => {
  const projection = rotation.x * axis.x + rotation.y * axis.y + rotation.z * axis.z;
  const angle = 2 * Math.atan2(projection, rotation.w);

  return angle - Math.PI * 2 * Math.round(angle / (Math.PI * 2));
};

export const signedAngle = (from: Vector3, to: Vector3, axis: Vector3): number => {
  axisA.copy(from).addScaledVector(axis, -from.dot(axis));
  axisB.copy(to).addScaledVector(axis, -to.dot(axis));

  return Math.atan2(axisC.crossVectors(axisA, axisB).dot(axis), axisA.dot(axisB));
};

export const limitTurn = (rotation: Quaternion, limit: number): Quaternion => {
  if (rotation.w < 0) rotation.set(-rotation.x, -rotation.y, -rotation.z, -rotation.w);

  const angle = 2 * Math.acos(Math.min(1, rotation.w));

  if (angle > limit) {
    turn.identity().slerp(rotation, limit / angle);
    rotation.copy(turn);
  }

  return rotation;
};
