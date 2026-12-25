import { Quaternion, Vector3 } from 'three';
import { settleTwists } from './twist';

export const DIGITS = ['thumb', 'index', 'middle', 'ring', 'little'] as const;

export type Digit = (typeof DIGITS)[number];

export type Side = 'L' | 'R';

const digits = (side: Side): string[] => DIGITS.flatMap((name) => [1, 2, 3].map((k) => `${name}${k}${side}`));

const arm = (side: Side): string[] => ['clavi', 'upper', 'fore', 'hand'].map((name) => name + side).concat(digits(side));

const leg = (side: Side): string[] => ['thigh', 'shin', 'foot', 'toes'].map((name) => name + side);

export const JOINTS: readonly string[] = [
  'root', 'pelvis', 'spine1', 'spine2', 'chest', 'neck1', 'neck2', 'head', 'jaw', 'eyeL', 'eyeR',
  ...arm('L'), ...arm('R'), ...leg('L'), ...leg('R'),
  'strapA1', 'strapA2', 'strapA3', 'strapB1', 'strapB2', 'strapB3', 'strapC1', 'strapC2', 'strapC3',
  'hair1', 'hair2', 'hair3',
  ...(['L', 'R'] as const).flatMap((side) => [`upperTwist${side}`, `foreTwist${side}`, `thighTwist${side}`]),
];

export interface JointSeed {
  name: string;
  parent: string | null;
  rest: Vector3;
}

const spare = new Quaternion();
const spanAt = new Vector3();

export class Joint {
  readonly turn = new Quaternion();
  readonly slide = new Vector3();
  readonly facing = new Quaternion();
  readonly point = new Vector3();
  readonly span = new Vector3();

  constructor(
    readonly name: string,
    readonly parent: Joint | null,
    readonly rest: Vector3,
  ) {
    this.point.copy(rest);
    this.span.copy(rest);
    if (parent) this.span.sub(parent.rest);
  }

  solve(): void {
    const { parent } = this;
    spanAt.copy(this.span).add(this.slide);

    if (!parent) {
      this.facing.copy(this.turn);
      this.point.copy(spanAt);

      return;
    }

    this.facing.multiplyQuaternions(parent.facing, this.turn);
    this.point.copy(spanAt).applyQuaternion(parent.facing).add(parent.point);
  }

  carry(restPoint: Vector3, out: Vector3): Vector3 {
    return out.subVectors(restPoint, this.rest).applyQuaternion(this.facing).add(this.point);
  }

  face(facing: Quaternion): void {
    this.turn.copy(facing);
    if (this.parent) this.turn.premultiply(spare.copy(this.parent.facing).invert());
    this.facing.copy(facing);
  }
}

const missing = (what: string): Error => new Error(`추격 장면 모델에 필요한 부분이 없습니다 (${what}).`);

export class Skeleton {
  readonly joints: readonly Joint[];

  private readonly byName = new Map<string, Joint>();
  private readonly ends = new Map<string, Vector3>();

  constructor(seeds: readonly JointSeed[], ends: ReadonlyMap<string, Vector3>) {
    const known = new Map(seeds.map((seed) => [seed.name, seed]));

    for (const name of JOINTS) {
      if (!known.has(name)) throw missing(name);
    }

    const visit = (seed: JointSeed): Joint => {
      const met = this.byName.get(seed.name);
      if (met) return met;

      const parent = seed.parent === null ? null : known.get(seed.parent);
      const joint = new Joint(seed.name, parent ? visit(parent) : null, seed.rest.clone());
      this.byName.set(seed.name, joint);

      return joint;
    };

    for (const seed of seeds) {
      visit(seed);
    }

    this.joints = [...this.byName.values()];

    for (const [name, end] of ends) {
      this.ends.set(name, end.clone());
    }

    for (const { name, parent, rest } of this.joints) {
      const end = ends.get(name);
      if (!end && parent) this.ends.set(name, new Vector3().subVectors(rest, parent.rest).multiplyScalar(0.8).add(rest));
    }
  }

  joint(name: string): Joint {
    const joint = this.byName.get(name);
    if (!joint) throw missing(name);

    return joint;
  }

  end(name: string): Vector3 {
    return this.ends.get(name) as Vector3;
  }

  tip(digit: Digit, side: Side, out: Vector3): Vector3 {
    const name = `${digit}3${side}`;

    return this.joint(name).carry(this.end(name), out);
  }

  readonly find = (name: string): Joint => this.joint(name);

  solve(): void {
    settleTwists(this.find);

    for (const joint of this.joints) {
      joint.solve();
    }
  }
}
