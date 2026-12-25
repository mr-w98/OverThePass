import { Matrix4, Quaternion, Vector3, Vector4 } from 'three';
import type { PropField } from '../../world/props/PropField';
import { MODEL_INDEX } from '../../world/props/models';
import type { Missile } from '../hunt/types';
import type { PostGrip } from './PostGrip';

const HALF = 0.5;
const FORGET = 140;
const NONE = -1;

const base = new Vector3();
const one = new Vector3(1, 1, 1);

export class Post {
  readonly place = new Vector3();
  readonly turn = new Quaternion();

  private readonly matrix = new Matrix4();
  private readonly look = new Vector4(1, 1, 1, 0.96);
  private field: PropField | null = null;
  private slot = NONE;
  private id = 0;

  follow(field: PropField | null, missile: Readonly<Missile>, grip: PostGrip, world: Matrix4, eye: Vector3): void {
    if (this.field !== field) this.drop();
    if (!field) return;

    if (missile.held || missile.flying) {
      this.place.copy(missile.position);
      this.turn.copy(missile.quaternion);
      if (missile.held && grip.held > 0) grip.place(world, this.place, this.turn);

      if (this.slot === NONE || missile.id !== this.id) {
        this.drop();
        this.field = field;
        this.id = missile.id;
        this.slot = field.add(MODEL_INDEX.delineator, this.pose(), this.look);
      }

      field.setMatrix(this.slot, this.pose());

      return;
    }

    if (this.slot !== NONE && this.place.distanceTo(eye) > FORGET) this.drop();
  }

  private pose(): Matrix4 {
    base.set(0, -HALF, 0).applyQuaternion(this.turn).add(this.place);

    return this.matrix.compose(base, this.turn, one);
  }

  drop(): void {
    if (this.slot !== NONE) this.field?.remove(this.slot);

    this.slot = NONE;
    this.field = null;
  }

  shift(dx: number, dy: number, dz: number): void {
    this.place.x += dx;
    this.place.y += dy;
    this.place.z += dz;
  }
}
