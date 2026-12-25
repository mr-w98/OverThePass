import { type BufferGeometry, Matrix4, Mesh, type Object3D, type ShaderMaterial, Vector3 } from 'three';
import { smoothstep } from '../../../core/math';
import type { RideState, WeatherState } from '../../../core/types';
import { type Course, createFrame } from '../../../road/course';
import type { LiveEvent, RoadEvent } from '../../../road/events/types';
import type { Flares } from '../Flares';
import type { GlowList } from '../GlowList';
import type { PieceField } from '../PieceField';
import type { Spatter } from '../Spatter';
import type { Leafage, Piece } from '../pieces';

export interface SceneTools {
  readonly course: Course;
  readonly pieces: PieceField;
  readonly solids: ReadonlyMap<Piece, readonly BufferGeometry[]>;
  readonly leaves: ReadonlyMap<Leafage, BufferGeometry>;
  readonly glows: GlowList;
  readonly flares: Flares;
  readonly spatter: Spatter;
  readonly side: ShaderMaterial;
  readonly water: ShaderMaterial;
  readonly standing: ShaderMaterial;
  readonly hanging: ShaderMaterial;
  readonly litter: ShaderMaterial;
  readonly shade: ShaderMaterial;
  createStreak(): ShaderMaterial;
  show(node: Object3D): void;
}

export interface Moment {
  readonly live: LiveEvent | null;
  readonly state: Readonly<RideState>;
  readonly weather: Readonly<WeatherState>;
  readonly dt: number;
}

const frame = createFrame();
const front = new Vector3();
const rear = new Vector3();
const left = new Vector3();
const right = new Vector3();
const forward = new Vector3();
const across = new Vector3();
const up = new Vector3();
const UPRIGHT = new Vector3(0, 1, 0);

export const headingAt = (course: Course, s: number): number => course.frameAt(s, frame).yaw;

export const returnedLight = (at: Readonly<Vector3>, state: Readonly<RideState>): number => {
  const dx = at.x - state.position.x;
  const dz = at.z - state.position.z;
  const range = Math.hypot(dx, dz);
  const facing = (-Math.sin(state.yaw) * dx - Math.cos(state.yaw) * dz) / Math.max(range, 0.1);

  return smoothstep(0.8, 0.985, facing) * smoothstep(11, 42, range) * (1 - smoothstep(170, 260, range)) * (1 - state.damage.headlight);
};

export const poseOn = (course: Course, s: number, d: number, turn: number, halfLong: number, halfWide: number, out: Matrix4): Matrix4 => {
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  course.toWorld(s + cos * halfLong, d + sin * halfLong, front);
  course.toWorld(s - cos * halfLong, d - sin * halfLong, rear);
  course.toWorld(s - sin * halfWide, d + cos * halfWide, left);
  course.toWorld(s + sin * halfWide, d - cos * halfWide, right);
  const height = (front.y + rear.y + left.y + right.y) / 4;
  forward.subVectors(front, rear).normalize();
  across.subVectors(right, left).normalize();
  up.crossVectors(across, forward).normalize();
  if (up.y < 0) up.negate();
  across.crossVectors(forward, up).normalize();
  forward.negate();
  course.toWorld(s, d, front);
  out.makeBasis(across, up, forward);
  out.setPosition(front.x, height, front.z);

  return out;
};

export const spanMatrix = (from: Vector3, to: Vector3, stretch: number, girth: number, spin: number, out: Matrix4): Matrix4 => {
  forward.subVectors(to, from).normalize();
  across.crossVectors(UPRIGHT, forward);
  if (across.lengthSq() < 1e-6) across.set(1, 0, 0);
  across.normalize();
  up.crossVectors(forward, across).normalize();

  if (spin !== 0) {
    across.applyAxisAngle(forward, spin);
    up.applyAxisAngle(forward, spin);
  }

  out.makeBasis(forward.multiplyScalar(stretch), up.multiplyScalar(girth), across.multiplyScalar(-girth));
  out.setPosition(from);

  return out;
};

export abstract class EventScene {
  protected readonly slots: number[] = [];
  protected readonly matrix = new Matrix4();
  protected readonly origin = new Vector3();
  private readonly nodes: Mesh[] = [];
  private readonly anchors: Vector3[] = [];
  private stage = 0;

  constructor(
    readonly event: RoadEvent,
    protected readonly tools: SceneTools,
  ) {
    const { course } = tools;
    course.toWorld((event.from + event.to) / 2, 0, this.origin);
    this.origin.x += course.origin.x;
    this.origin.z += course.origin.z;
  }

  protected abstract readonly steps: readonly (() => boolean)[];

  get ready(): boolean {
    return this.stage >= this.steps.length;
  }

  advance(whole: boolean): void {
    while (!this.ready) {
      if (this.steps[this.stage]()) this.stage++;
      if (!whole) return;
    }
  }

  abstract update(moment: Moment): void;

  protected place(piece: Piece, matrix: Matrix4): number {
    const slot = this.tools.pieces.add(piece, matrix);
    this.slots.push(slot);

    return slot;
  }

  protected attach(mesh: Mesh): Mesh {
    return this.attachAt(mesh, this.origin);
  }

  protected attachAt(mesh: Mesh, anchor: Vector3): Mesh {
    mesh.matrixAutoUpdate = false;
    this.nodes.push(mesh);
    this.anchors.push(anchor);
    this.tools.show(mesh);
    this.settleNode(mesh, anchor);

    return mesh;
  }

  protected darken(geometry: BufferGeometry): Mesh {
    const mesh = this.attach(new Mesh(geometry, this.tools.shade));
    mesh.renderOrder = 1;

    return mesh;
  }

  private settleNode(mesh: Mesh, anchor: Vector3): void {
    const { origin } = this.tools.course;
    mesh.position.set(anchor.x - origin.x, anchor.y, anchor.z - origin.z);
    mesh.updateMatrix();
  }

  shift(_dx: number, _dy: number, _dz: number): void {
    this.nodes.forEach((mesh, i) => {
      this.settleNode(mesh, this.anchors[i]);
    });
  }

  dispose(): void {
    for (const slot of this.slots) {
      this.tools.pieces.remove(slot);
    }

    for (const mesh of this.nodes) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
    }

    this.slots.length = 0;
    this.nodes.length = 0;
    this.anchors.length = 0;
  }
}
