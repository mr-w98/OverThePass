import { type PerspectiveCamera, Quaternion, Vector3 } from 'three';

export class Head {
  private readonly eye = new Vector3();
  private readonly turn = new Quaternion();

  follow(camera: PerspectiveCamera): void {
    this.eye.copy(camera.position);
    this.turn.copy(camera.quaternion).invert();
  }

  local(point: Readonly<Vector3>, out: Vector3): Vector3 {
    return out.copy(point).sub(this.eye).applyQuaternion(this.turn);
  }

  distance(point: Readonly<Vector3>): number {
    return this.eye.distanceTo(point);
  }
}
