import { Quaternion, Vector3 } from 'three';
import type { FreeArm, RiderArm } from '../../rider/RiderArm';
import type { RiderRig } from '../../rider/RiderRig';
import { flip, flipTurn, Frame, frameOf } from './frame';

const along = new Vector3();
const dorsal = new Vector3();
const turn = new Quaternion();

export class MyArm {
  readonly wrist = new Vector3();
  readonly hand = new Quaternion();
  readonly pole = new Vector3();
  readonly shoulder = new Vector3();
  readonly fingers = new Float32Array(15);
  readonly loose = new Float32Array(5);
  readonly live = { wrist: new Vector3(), hand: new Quaternion(), shoulder: new Vector3(), pole: new Vector3() };
  readonly elbowAt = new Vector3();
  readonly wristAt = new Vector3();
  readonly fore = new Frame();

  private readonly home = new Frame();
  share = 0;

  private readonly sent: { -readonly [K in keyof FreeArm]: FreeArm[K] } = {
    shoulder: new Vector3(),
    wrist: new Vector3(),
    hand: new Quaternion(),
    pole: new Vector3(),
    fingers: this.fingers,
    loose: this.loose,
    share: 0,
  };

  private rig: RiderRig | null = null;
  private index = 0;
  private side = -1;

  constructor(private readonly outer: boolean) {}

  take(rig: RiderRig, side: number): void {
    this.rig = rig;
    this.side = side;
    this.index = this.outer === side < 0 ? 1 : 0;
    this.share = 0;
    this.loose.fill(0);
  }

  get arm(): RiderArm {
    return (this.rig as RiderRig).arms[this.index];
  }

  seat(at: Vector3, facing: Quaternion): void {
    this.home.set(at, facing);
  }

  enter(point: Vector3): Vector3 {
    return flip(this.home.into(point, point), this.side);
  }

  private leave(point: Vector3): Vector3 {
    return this.home.out(flip(point, this.side), point);
  }

  private enterTurn(facing: Quaternion): Quaternion {
    return flipTurn(facing.premultiply(turn.copy(this.home.turn).invert()), this.side);
  }

  observe(): void {
    const { arm, live } = this;
    this.enter(live.wrist.copy(arm.wrist));
    this.enter(live.shoulder.copy(arm.shoulder));
    this.enter(live.pole.copy(arm.pole).add(this.home.at));
    this.enterTurn(live.hand.copy(arm.handTurn));
    this.wrist.copy(live.wrist);
    this.hand.copy(live.hand);
    this.shoulder.copy(live.shoulder);
    this.pole.copy(live.pole);
  }

  aim(forward: Vector3, back: Vector3, out: Quaternion): Quaternion {
    flip(along.copy(forward), this.side);
    flip(dorsal.copy(back), this.side);

    return flipTurn(this.arm.aim(along, dorsal, out), this.side);
  }

  place(): void {
    if (this.share <= 0) return;

    this.send();
    (this.rig as RiderRig).free(this.index, this.sent);
    this.leave(this.arm.shoulder.copy(this.live.shoulder));
    this.leave(this.arm.pole.copy(this.live.pole)).sub(this.home.at);
  }

  private send(): void {
    const { sent, side, home } = this;
    this.leave(sent.shoulder.copy(this.shoulder));
    this.leave(sent.wrist.copy(this.wrist));
    this.leave(sent.pole.copy(this.pole)).sub(home.at);
    flipTurn(sent.hand.copy(this.hand), side).premultiply(home.turn);
    sent.share = this.share;
  }

  commit(): void {
    const { sent, arm, home } = this;

    if (this.share > 0) {
      this.send();
      (this.rig as RiderRig).free(this.index, sent);
    }

    this.enter(this.elbowAt.copy(arm.elbow));
    this.enter(this.wristAt.copy(arm.wrist));
    this.enter(arm.dorsalAt(0.72, dorsal).add(home.at));
    along.subVectors(this.elbowAt, this.wristAt).normalize();
    this.fore.set(this.wristAt, frameOf(along, dorsal, turn));
  }
}
