import { Bone, Matrix4, Quaternion, Skeleton, Vector3 } from 'three';

const ONE = new Vector3(1, 1, 1);

export class RiderSkeleton {
  readonly skeleton: Skeleton;
  readonly names: readonly string[];
  readonly pivots: Vector3[];
  readonly turns: Quaternion[];
  readonly points: Vector3[];

  private readonly slots = new Map<string, number>();
  private readonly heldTurns: Quaternion[];
  private readonly heldPoints: Vector3[];
  private readonly offset = new Vector3();

  constructor(names: string[], pivots: Record<string, Vector3>) {
    this.names = names;
    names.forEach((name, i) => this.slots.set(name, i));
    this.pivots = names.map((name) => pivots[name] ?? new Vector3());
    this.turns = names.map(() => new Quaternion());
    this.points = this.pivots.map((pivot) => pivot.clone());
    this.heldTurns = names.map(() => new Quaternion());
    this.heldPoints = names.map(() => new Vector3());

    this.skeleton = new Skeleton(
      names.map((name) => {
        const bone = new Bone();
        bone.name = name;
        bone.matrixAutoUpdate = false;
        bone.matrixWorldAutoUpdate = false;

        return bone;
      }),
      names.map(() => new Matrix4()),
    );
  }

  slot(name: string): number {
    return this.slots.get(name) ?? 0;
  }

  place(slot: number, turn: Quaternion, point: Vector3): void {
    this.turns[slot].copy(turn);
    this.points[slot].copy(point);
  }

  carry(slot: number, bindPoint: Vector3, out: Vector3): Vector3 {
    return out.subVectors(bindPoint, this.pivots[slot]).applyQuaternion(this.turns[slot]).add(this.points[slot]);
  }

  hold(origin: Vector3, turn: Quaternion): void {
    for (let i = 0; i < this.turns.length; i++) {
      this.heldTurns[i].copy(this.turns[i]).premultiply(turn);
      this.heldPoints[i].copy(this.points[i]).sub(origin).applyQuaternion(turn);
    }
  }

  blendFromHeld(origin: Vector3, share: number): void {
    for (let i = 0; i < this.turns.length; i++) {
      this.turns[i].slerp(this.heldTurns[i], share);
      this.offset.copy(this.heldPoints[i]).add(origin);
      this.points[i].lerp(this.offset, share);
    }
  }

  commit(): void {
    for (let i = 0; i < this.turns.length; i++) {
      const matrix = this.skeleton.bones[i].matrixWorld.compose(this.points[i], this.turns[i], ONE);
      const e = matrix.elements;
      const { x, y, z } = this.pivots[i];
      e[12] -= e[0] * x + e[4] * y + e[8] * z;
      e[13] -= e[1] * x + e[5] * y + e[9] * z;
      e[14] -= e[2] * x + e[6] * y + e[10] * z;
    }
  }
}
