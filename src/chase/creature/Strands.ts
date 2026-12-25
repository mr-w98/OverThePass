import { Quaternion, Vector3 } from 'three';
import type { Joint, Skeleton } from './Skeleton';

const STEP = 1 / 120;
const MOST = 6;
const FALL = 9.81;

interface Lock {
  joints: readonly Joint[];
  spans: readonly Vector3[];
  lengths: readonly number[];
  points: Vector3[];
  before: Vector3[];
  drag: number;
  phase: number;
  shell: number;
  pivot: Vector3 | null;
  foot: Vector3;
}

const HAIR = [
  { name: 'hair1', pivot: [-0.012, -0.1, 0.014], span: [-0.022, -0.15, 0.034], drag: 1.5 },
  { name: 'hair2', pivot: [-0.007, -0.122, 0.018], span: [-0.003, -0.227, 0.01], drag: 1.1 },
  { name: 'hair3', pivot: [-0.018, -0.066, -0.022], span: [0.032, -0.226, 0.088], drag: 1.2 },
] as const;

const way = new Vector3();
const from = new Vector3();
const core = new Vector3();
const swing = new Quaternion();

export class Strands {
  private readonly locks: readonly Lock[];
  private readonly chest: Joint;
  private readonly head: Joint;
  private readonly crown = new Vector3();
  private readonly anchors: Vector3[];
  private owed = 0;
  private clock = 0;
  private fresh = true;

  constructor(skeleton: Skeleton) {
    const lock = (names: readonly string[], drag: number, phase: number, shell: number): Lock => {
      const joints = names.map((name) => skeleton.joint(name));
      const ends = joints.map((joint, i) => (i + 1 < joints.length ? joints[i + 1].rest : skeleton.end(joint.name)));
      const spans = joints.map(({ rest }, i) => new Vector3().subVectors(ends[i], rest));

      return { joints, spans, lengths: spans.map((span) => Math.max(0.015, span.length())), points: joints.map(() => new Vector3()), before: joints.map(() => new Vector3()), drag, phase, shell, pivot: null, foot: new Vector3() };
    };
    const hair = HAIR.map(({ name, pivot, span, drag }, k): Lock => {
      const spans = [new Vector3(...span)];

      return { joints: [skeleton.joint(name)], spans, lengths: [spans[0].length()], points: [new Vector3()], before: [new Vector3()], drag, phase: 7 + k * 1.7, shell: 0.098, pivot: new Vector3(...pivot), foot: new Vector3() };
    });

    this.locks = [
      ...['A', 'B', 'C'].map((name, i) => lock([1, 2, 3].map((k) => `strap${name}${k}`), 0.62, i * 2.1, 0.13)),
      ...hair,
    ];
    this.anchors = this.locks.map(() => new Vector3());
    this.chest = skeleton.joint('chest');
    this.head = skeleton.joint('head');
    this.crown.subVectors(skeleton.end('head') ?? this.head.rest, this.head.rest).multiplyScalar(0.55);
  }

  reset(): void {
    this.fresh = true;
    this.owed = 0;
    this.clock = 0;
  }

  update(speed: number, dt: number): void {
    const { locks, anchors } = this;

    locks.forEach(({ joints, spans, points, before, pivot, foot }, i) => {
      const [root] = joints;
      root.turn.identity();
      root.slide.set(0, 0, 0);
      root.solve();
      foot.copy(root.point);
      if (pivot) foot.add(way.copy(pivot).applyQuaternion(root.facing));

      if (this.fresh) {
        anchors[i].copy(foot);
        from.copy(foot);

        points.forEach((point, k) => {
          from.add(way.copy(spans[k]).applyQuaternion(root.facing));
          point.copy(from);
          before[k].copy(from);
        });
      }
    });

    this.fresh = false;
    this.owed += dt;
    const steps = Math.min(MOST, Math.floor(this.owed / STEP));
    this.owed = steps === MOST ? 0 : this.owed - steps * STEP;

    for (let n = 1; n <= steps; n++) {
      this.clock += STEP;

      for (let i = 0; i < locks.length; i++) {
        this.advance(locks[i], anchors[i].lerp(locks[i].foot, 1 / (steps - n + 1)), speed);
      }
    }

    for (const lock of locks) {
      this.hang(lock);
    }
  }

  private advance({ points, before, lengths, drag, phase, shell }: Lock, anchor: Vector3, speed: number): void {
    const { chest, head, clock } = this;
    const flutter = Math.sin(clock * 31 + phase) * 0.6 + Math.sin(clock * 53 + phase * 1.9) * 0.4;

    points.forEach((point, k) => {
      way.subVectors(point, before[k]).clampLength(0, 0.2);
      before[k].copy(point);
      const vx = way.x / STEP;
      const vy = way.y / STEP;
      const vz = way.z / STEP;
      point.add(way);
      point.x += (-vx * drag + flutter * speed * 0.35 * drag) * STEP * STEP * 1.4;
      point.y += (-vy * drag - FALL + flutter * speed * 0.16 * drag) * STEP * STEP;
      point.z += (speed - vz) * drag * STEP * STEP;
    });

    for (let pass = 0; pass < 2; pass++) {
      points.forEach((point, k) => {
        const hook = k === 0 ? anchor : points[k - 1];
        way.subVectors(point, hook);
        point.copy(hook).addScaledVector(way, lengths[k] / Math.max(way.length(), 1e-4));
        this.push(point, chest.point, 0.125);
        this.push(point, core.copy(this.crown).applyQuaternion(head.facing).add(head.point), shell);
        point.y = Math.max(point.y, 0.012);
      });
    }
  }

  private push(point: Vector3, center: Vector3, radius: number): void {
    way.subVectors(point, center);
    const away = way.length();
    if (away >= radius || away < 1e-4) return;

    point.addScaledVector(way, radius / away - 1);
  }

  private hang({ joints, spans, points, pivot, foot }: Lock): void {
    joints.forEach((joint, k) => {
      joint.turn.identity();
      joint.solve();
      way.subVectors(points[k], pivot ? foot : joint.point);
      if (way.lengthSq() < 1e-8) return;

      way.normalize();
      from.copy(spans[k]).normalize().applyQuaternion(joint.facing);
      if (from.dot(way) < -0.999) from.x += 0.02;

      joint.face(swing.setFromUnitVectors(from.normalize(), way).multiply(joint.facing));
      if (!pivot) return;

      joint.slide.copy(pivot).sub(way.copy(pivot).applyQuaternion(joint.turn));
      joint.solve();
    });
  }
}
