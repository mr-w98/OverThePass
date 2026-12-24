import { BufferAttribute, type BufferGeometry, Vector3 } from 'three';
import { clamp, smoothstep } from '../core/math';
import { type RigSource, toSide } from './riderRigData';

export const FLEX_COUNT = 16;
export const WRIST_FLEX = 15;

const JOINT_WIDTH = 0.0098;
const WRIST_WIDTH = 0.034;
const JOINT_REACH = 0.021;
const PANEL_SPAN = 0.03;

const PANEL: [number, number][] = [
  [0.3646, 0.3141],
  [0.3711, 0.3092],
  [0.3939, 0.3131],
  [0.4232, 0.3262],
  [0.4395, 0.3288],
  [0.4622, 0.3434],
  [0.4824, 0.3613],
  [0.4772, 0.3906],
  [0.4818, 0.446],
  [0.485, 0.4915],
  [0.4811, 0.512],
  [0.472, 0.5169],
  [0.4606, 0.5104],
  [0.4362, 0.4746],
  [0.4069, 0.4372],
  [0.3841, 0.4062],
  [0.3678, 0.3678],
  [0.3626, 0.332],
];

interface FoldJoint {
  slot: number;
  finger: number;
  at: Vector3;
  along: Vector3;
  back: Vector3;
  width: number;
  reach: number;
}

const panelDepth = (u: number, v: number): number => {
  let inside = false;
  let nearest = 1;

  for (let i = 0, j = PANEL.length - 1; i < PANEL.length; j = i++) {
    const [ax, ay] = PANEL[i];
    const [bx, by] = PANEL[j];
    if (ay > v !== by > v && u < ((bx - ax) * (v - ay)) / (by - ay) + ax) inside = !inside;

    const ex = bx - ax;
    const ey = by - ay;
    const t = clamp(((u - ax) * ex + (v - ay) * ey) / (ex * ex + ey * ey), 0, 1);
    nearest = Math.min(nearest, Math.hypot(u - ax - ex * t, v - ay - ey * t));
  }

  return clamp(0.5 + ((inside ? nearest : -nearest) / PANEL_SPAN) * 0.5, 0, 1);
};

const foldJoints = (rig: RigSource, right: boolean): FoldJoint[] => {
  const at = (values: readonly number[]): Vector3 => toSide(values, right);
  const forward = at(rig.left.forward);
  const dorsal = at(rig.left.dorsal);
  const flex = new Vector3().crossVectors(forward, dorsal);
  const joints: FoldJoint[] = [];

  const add = (slot: number, finger: number, point: Vector3, before: Vector3, after: Vector3, width: number, reach: number): void => {
    const along = new Vector3().addVectors(before, after).normalize();
    joints.push({ slot, finger, at: point, along, back: new Vector3().crossVectors(flex, along).normalize(), width, reach });
  };

  for (let finger = 1; finger <= 5; finger++) {
    const points = [1, 2, 3, 4].map((joint) => at(rig.left.joints[`f${finger}${joint}`]));
    const spans = [0, 1, 2].map((i) => new Vector3().subVectors(points[i + 1], points[i]).normalize());

    for (let k = 0; k < 3; k++) {
      add((finger - 1) * 3 + k, finger, points[k], k === 0 ? forward : spans[k - 1], spans[k], JOINT_WIDTH, JOINT_REACH);
    }
  }

  const wrist = at(rig.left.wrist);
  add(WRIST_FLEX, 0, wrist, new Vector3().subVectors(wrist, at(rig.left.elbow)).normalize(), forward, WRIST_WIDTH, 0.06);

  return joints;
};

export const addGloveFolds = (geometry: BufferGeometry, rig: RigSource): void => {
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const tangent = geometry.getAttribute('tangent');
  const uv = geometry.getAttribute('uv');
  const skinIndex = geometry.getAttribute('skinIndex');
  const skinWeight = geometry.getAttribute('skinWeight');
  const folds = new Float32Array(position.count * 4);
  const sides = [foldJoints(rig, false), foldJoints(rig, true)];
  const fingerOf = rig.bones.map((name) => (/^f\d\d\./.test(name) ? Number(name[1]) : 0));
  const point = new Vector3();
  const face = new Vector3();
  const across = new Vector3();
  const side = new Vector3();
  const offset = new Vector3();

  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i);
    face.fromBufferAttribute(normal, i);
    let finger = 0;
    let most = 0;

    for (let k = 0; k < 4; k++) {
      const weight = skinWeight.getComponent(i, k);

      if (weight > most) {
        most = weight;
        finger = fingerOf[skinIndex.getComponent(i, k)];
      }
    }

    let best: FoldJoint | null = null;
    let strength = 0;
    let along = 0;

    for (const joint of sides[point.x > 0 ? 1 : 0]) {
      if (finger > 0 && joint.finger !== finger) continue;

      offset.subVectors(point, joint.at);
      const t = offset.dot(joint.along);
      const share = Math.exp(-((t / joint.width) ** 2)) * (1 - smoothstep(joint.reach * 0.8, joint.reach * 1.25, offset.length()));

      if (share <= strength) continue;

      best = joint;
      strength = share;
      along = t;
    }

    const u = uv.getX(i);
    const v = uv.getY(i);
    const panel = panelDepth(u, v);
    const o = i * 4;
    folds[o + 2] = panel * 0.9;

    if (!best) continue;

    across.fromBufferAttribute(tangent, i);
    side.crossVectors(face, across).multiplyScalar(tangent.getW(i));
    folds[o] = along;
    folds[o + 1] = strength * clamp(face.dot(best.back) * 1.5, -1, 1);
    folds[o + 2] = best.slot + panel * 0.9;
    folds[o + 3] = Math.atan2(best.along.dot(side), best.along.dot(across));
  }

  geometry.setAttribute('riderFold', new BufferAttribute(folds, 4));
};
