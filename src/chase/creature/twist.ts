import { Quaternion, Vector3 } from 'three';

export interface Turning {
  readonly turn: Quaternion;
  readonly rest: Vector3;
}

interface Twist {
  bone: string;
  source: string;
  from: string;
  to: string;
  share: number;
}

const TWISTS: readonly Twist[] = (['L', 'R'] as const).flatMap((side) => [
  { bone: `upperTwist${side}`, source: `upper${side}`, from: `upper${side}`, to: `fore${side}`, share: -0.75 },
  { bone: `foreTwist${side}`, source: `hand${side}`, from: `fore${side}`, to: `hand${side}`, share: 0.6 },
  { bone: `thighTwist${side}`, source: `thigh${side}`, from: `thigh${side}`, to: `shin${side}`, share: -0.75 },
]);

const axis = new Vector3();

export const settleTwists = (joint: (name: string) => Turning): void => {
  for (const { bone, source, from, to, share } of TWISTS) {
    const { turn } = joint(source);
    axis.subVectors(joint(to).rest, joint(from).rest).normalize();
    const along = turn.x * axis.x + turn.y * axis.y + turn.z * axis.z;
    let angle = 2 * Math.atan2(along, turn.w);
    if (angle > Math.PI) angle -= Math.PI * 2;
    if (angle < -Math.PI) angle += Math.PI * 2;

    joint(bone).turn.setFromAxisAngle(axis, angle * share);
  }
};
