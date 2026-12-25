import { Matrix4, Quaternion, Vector3 } from 'three';

const axisX = new Vector3();
const axisY = new Vector3();
const axisZ = new Vector3();
const basis = new Matrix4();

export const flip = (point: Vector3, side: number): Vector3 => {
  if (side > 0) point.x = -point.x;

  return point;
};

export const flipTurn = (turn: Quaternion, side: number): Quaternion => {
  if (side > 0) turn.set(turn.x, -turn.y, -turn.z, turn.w);

  return turn;
};

export const frameOf = (x: Vector3, y: Vector3, out: Quaternion): Quaternion => {
  axisX.copy(x).normalize();
  axisY.copy(y).addScaledVector(axisX, -y.dot(axisX)).normalize();
  axisZ.crossVectors(axisX, axisY);
  basis.makeBasis(axisX, axisY, axisZ);

  return out.setFromRotationMatrix(basis);
};

export class Frame {
  readonly at = new Vector3();
  readonly turn = new Quaternion();

  set(at: Vector3, turn: Quaternion): this {
    this.at.copy(at);
    this.turn.copy(turn);

    return this;
  }

  out(point: Vector3, result: Vector3): Vector3 {
    return result.copy(point).applyQuaternion(this.turn).add(this.at);
  }

  into(point: Vector3, result: Vector3): Vector3 {
    return result.subVectors(point, this.at).applyQuaternion(back.copy(this.turn).invert());
  }

  face(turn: Quaternion, result: Quaternion): Quaternion {
    return result.multiplyQuaternions(this.turn, turn);
  }

  matrix(out: Matrix4): Matrix4 {
    return out.compose(this.at, this.turn, ONE);
  }
}

const back = new Quaternion();
const ONE = new Vector3(1, 1, 1);
