import { type PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { smoothstep } from '../../../core/math';
import { Frame } from '../frame';
import { Track } from '../track';
import { EASY, RIDE as R } from './beats';

const DEGREE = Math.PI / 180;
const UP = new Vector3(0, 1, 0);
const ACROSS = new Vector3(1, 0, 0);
const AHEAD = new Vector3(0, 0, 1);

const AT = new Track([
  [0, 0, 1.45, 0.16], [0.07, 0, 1.4, 0.07], [0.24, 0, 1.468, 0.215], [0.5, 0.01, 1.445, 0.15], [0.9, 0.03, 1.445, 0.15], [R.clamp, 0.045, 1.44, 0.14], [R.twist, 0.06, 1.43, 0.13],
  [R.snap - 0.05, 0.085, 1.4, 0.105], [R.snap + 0.06, 0.05, 1.435, 0.14], [R.snap + 0.35, 0.075, 1.41, 0.12], [R.rip, 0.085, 1.4, 0.115], [R.rip + 0.4, 0.115, 1.365, 0.085], [R.sever - 0.02, 0.105, 1.385, 0.12],
  [R.sever + 0.12, -0.03, 1.47, 0.235], [4.78, 0.05, 1.41, 0.13], [R.surge, 0.06, 1.4, 0.115], [R.surge + 0.1, 0.05, 1.41, 0.145], [R.surge + 0.3, 0.06, 1.4, 0.12], [5.45, 0.055, 1.405, 0.125], [5.85, 0.005, 1.445, 0.17], [R.loom, 0, 1.445, 0.165], [R.stare, 0, 1.45, 0.175],
  [R.unhinge[0], 0, 1.45, 0.17], [R.engulf, 0, 1.45, 0.178], [R.scrape, 0, 1.43, 0.165], [R.cracks[0], 0, 1.435, 0.165], [R.swallow, 0, 1.44, 0.17], [R.swallow + 0.3, 0, 1.475, 0.2], [R.burst, 0, 1.47, 0.2], [R.black, 0, 1.48, 0.21],
]);

const LOOK = new Track([
  [0, 0, -4, 0], [0.07, 0, -20, 0], [0.24, -2, 13, 5], [0.45, 4, -7, -3], [0.7, 22, -13, -2], [0.98, 37, -22, -3], [R.clamp, 45, -31, -3], [1.6, 47, -33, -4], [R.twist, 48, -34, -4], [R.snap - 0.05, 52, -38, -9],
  [R.snap + 0.07, 47, -29, 3], [R.snap + 0.35, 50, -34, -2], [R.rip, 52, -36, -3], [R.rip + 0.4, 58, -37, -4], [R.sever - 0.03, 55, -34, -2], [R.sever + 0.12, 24, 4, 10], [4.78, 27, -27, 3], [R.surge - 0.04, 26, -29, 0], [R.surge + 0.08, 25, -25, -2], [R.surge + 0.25, 27, -30, 0], [5.45, 27, -30, 0],
  [5.8, 24, -20, 0], [6.15, 23, -20, 0], [R.loom, 8, -10, 0], [R.stare - 0.3, 1, -3, 0], [R.stare, 0, -4, 0], [R.unhinge[0], 0, -3, 0], [R.unhinge[2] + 0.2, 0, 2, 0], [R.engulf, 0, 3, 0], [R.engulf + 0.28, 1, 14, 0],
  [R.scrape, 5, -4, 0], [R.scrape + 0.3, 10, -17, 0], [R.scrape + 0.7, 13, -20, 0], [R.swallow, 14, -20, 0], [R.swallow + 0.3, 12, -17, 5], [R.burst, 13, -18, 4], [R.black, 8, -12, 12],
]);

const FIELD = new Track([
  [0, 72], [0.07, 86], [0.4, 70], [0.98, 64], [R.clamp, 58], [R.twist, 52], [R.snap - 0.04, 45], [R.snap + 0.06, 54], [R.rip, 46], [R.rip + 0.4, 36], [R.sever - 0.05, 38], [R.sever + 0.1, 72], [4.78, 54], [R.surge, 47], [R.surge + 0.12, 53], [R.surge + 0.35, 46], [5.45, 46],
  [5.85, 57], [6.15, 56], [R.loom, 66], [R.stare, 54], [R.unhinge[0], 50], [R.unhinge[2] + 0.2, 46], [R.engulf, 50], [R.scrape, 70], [R.swallow, 66], [R.burst, 60], [R.black, 52],
]);

const EASY_AT = new Track([[0, 0, 1.45, 0.16], [0.07, 0, 1.4, 0.07], [0.24, 0, 1.468, 0.215], [0.5, 0, 1.445, 0.15], [0.95, 0, 1.448, 0.165], [EASY.stare, 0, 1.45, 0.175], [EASY.black, 0, 1.45, 0.172]]);
const EASY_LOOK = new Track([[0, 0, -4, 0], [0.07, 0, -20, 0], [0.24, -2, 13, 5], [0.5, 2, -9, -3], [0.95, 0, -7, 0], [EASY.loom, 0, -5, 0], [EASY.stare - 0.3, 0, -3, 0], [EASY.stare, 0, -4, 0], [EASY.black, 0, -3, 0]]);
const EASY_FIELD = new Track([[0, 72], [0.07, 86], [0.4, 70], [EASY.loom, 67], [EASY.stare, 54], [EASY.black, 51]]);

const place = new Vector3();
const look = new Vector3();
const face = new Quaternion();
const turn = new Quaternion();

export class View {
  readonly head = new Frame();
  readonly eye = new Vector3();

  private readonly from = new Frame();
  private fieldFrom = 72;
  private calm = false;

  begin(camera: PerspectiveCamera, stage: Frame, calm: boolean): void {
    this.calm = calm;
    stage.into(camera.position, this.from.at);
    this.from.turn.copy(stage.turn).invert().multiply(camera.quaternion);
    this.fieldFrom = camera.fov;
  }

  pose(time: number, side: number): void {
    (this.calm ? EASY_AT : AT).into(time, this.eye);
    (this.calm ? EASY_LOOK : LOOK).into(time, look);
    const early = 1 - smoothstep(0.3, 0.9, time);
    this.eye.x += 0.05 * side * early * smoothstep(0, 0.07, time);
    this.head.turn.setFromAxisAngle(UP, -look.x * DEGREE);
    this.head.turn.multiply(turn.setFromAxisAngle(ACROSS, look.y * DEGREE));
    this.head.turn.multiply(turn.setFromAxisAngle(AHEAD, -(look.z * (time < 0.6 ? -side : 1)) * DEGREE));
    this.head.at.copy(this.eye);
  }

  show(time: number, camera: PerspectiveCamera, stage: Frame, lean: number): void {
    const own = smoothstep(0, 1, Math.min(1, time / 0.4));
    place.copy(this.eye).lerp(this.from.at, 1 - own);
    face.copy(this.head.turn).slerp(this.from.turn, 1 - own);
    face.multiply(turn.setFromAxisAngle(AHEAD, -lean * 0.45 * own));
    this.head.at.copy(place);
    this.head.turn.copy(face);
    stage.out(place, camera.position);
    camera.quaternion.multiplyQuaternions(stage.turn, face);
    camera.fov = (this.calm ? EASY_FIELD : FIELD).at(time) + (this.fieldFrom - 72) * (1 - own);
    camera.updateMatrixWorld(true);
  }
}
