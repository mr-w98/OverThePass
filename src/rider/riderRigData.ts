import { Vector3 } from 'three';

type Triple = [number, number, number];

export interface RigSource {
  bones: string[];
  trunk: Record<'pelvis' | 'lumbar' | 'thorax' | 'neck' | 'head' | 'skull', Triple>;
  right: Record<'hip' | 'knee' | 'ankle' | 'toe' | 'footForward' | 'footUp', Triple>;
  left: Record<'shoulder' | 'elbow' | 'wrist' | 'lever' | 'thumbward' | 'forward' | 'dorsal', Triple> & {
    joints: Record<string, Triple>;
  };
}

export const toVector = (values: readonly number[]): Vector3 => new Vector3(values[0], values[1], values[2]);

export const toSide = (values: readonly number[], flip: boolean): Vector3 => {
  return new Vector3(flip ? -values[0] : values[0], values[1], values[2]);
};

export const suffix = (sign: number): string => (sign < 0 ? '.L' : '.R');

export const bindPivots = (rig: RigSource): Record<string, Vector3> => {
  const pivots: Record<string, Vector3> = {
    hips: toVector(rig.trunk.pelvis),
    spine: toVector(rig.trunk.lumbar),
    chest: toVector(rig.trunk.thorax),
    neck: toVector(rig.trunk.neck),
    head: toVector(rig.trunk.head),
  };

  for (const sign of [-1, 1]) {
    const end = suffix(sign);
    const arm = (values: readonly number[]): Vector3 => toSide(values, sign > 0);
    const leg = (values: readonly number[]): Vector3 => toSide(values, sign < 0);

    for (const name of ['delt', 'upper']) {
      pivots[name + end] = arm(rig.left.shoulder);
    }

    for (const name of ['elbow', 'fore', 'twistA', 'twistB']) {
      pivots[name + end] = arm(rig.left.elbow);
    }

    pivots[`hand${end}`] = arm(rig.left.wrist);

    for (let finger = 1; finger <= 5; finger++) {
      for (let joint = 1; joint <= 3; joint++) {
        pivots[`f${finger}${joint}${end}`] = arm(rig.left.joints[`f${finger}${joint}`]);
      }
    }

    for (const name of ['groin', 'thigh']) {
      pivots[name + end] = leg(rig.right.hip);
    }

    for (const name of ['knee', 'shin']) {
      pivots[name + end] = leg(rig.right.knee);
    }

    pivots[`foot${end}`] = leg(rig.right.ankle);
    pivots[`toe${end}`] = leg(rig.right.toe);
  }

  return pivots;
};
