import { BufferAttribute, DoubleSide, GLSL3, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, type ShaderMaterial, Sphere, Vector3 } from 'three';
import { Random } from '../../core/math';
import { atmosphere, SkyMaterial } from '../../render/atmosphere';
import type { Course } from '../../road/course';
import { LITTER_FRAGMENT, LITTER_VERTEX } from './lightShaders';

export interface LitterPlan {
  readonly seed: number;
  readonly count: number;
  readonly tints?: readonly (readonly [number, number, number])[];
  readonly small?: number;
  readonly large?: number;
  lay(random: Random, i: number): { s: number; d: number };
}

const TINTS: readonly (readonly [number, number, number])[] = [
  [0.27, 0.15, 0.035],
  [0.33, 0.23, 0.05],
  [0.17, 0.08, 0.025],
  [0.12, 0.13, 0.035],
  [0.21, 0.12, 0.03],
];

const BUDGET = 0.35;
const BATCH = 8;

const leafShape = (): InstancedBufferGeometry => {
  const rows: readonly (readonly [number, number, number])[] = [
    [-1, 0.03, 0.16],
    [-0.55, 0.34, 0.03],
    [0.05, 0.42, 0],
    [0.6, 0.24, 0.05],
    [1, 0.02, 0.2],
  ];
  const position: number[] = [];
  const normal: number[] = [];
  const index: number[] = [];

  rows.forEach(([z, wide, lift], i) => {
    position.push(-wide, lift + wide * 0.32, z, 0, lift, z, wide, lift + wide * 0.32, z);
    normal.push(0.3, 0.95, 0, 0, 1, 0, -0.3, 0.95, 0);
    if (i === 0) return;

    const a = (i - 1) * 3;
    index.push(a, a + 3, a + 1, a + 1, a + 3, a + 4, a + 1, a + 4, a + 2, a + 2, a + 4, a + 5);
  });

  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3));
  geometry.setIndex(index);

  return geometry;
};

export const createLitterMaterial = (): ShaderMaterial => {
  return new SkyMaterial({ glslVersion: GLSL3, vertexShader: LITTER_VERTEX, fragmentShader: LITTER_FRAGMENT, uniforms: { ...atmosphere }, side: DoubleSide });
};

export const sampleLitter = (material: ShaderMaterial): Mesh => {
  const geometry = leafShape();
  geometry.setAttribute('aSpot', new InstancedBufferAttribute(new Float32Array(4), 4));
  geometry.setAttribute('aTurn', new InstancedBufferAttribute(new Float32Array(4), 4));
  geometry.setAttribute('aTint', new InstancedBufferAttribute(new Float32Array(3), 3));
  geometry.instanceCount = 1;

  return new Mesh(geometry, material);
};

export class LitterBed {
  private readonly random: Random;
  private readonly spots: Float32Array;
  private readonly turns: Float32Array;
  private readonly tints: Float32Array;
  private readonly here = new Vector3();
  private readonly ahead = new Vector3();
  private readonly aside = new Vector3();
  private laid = 0;
  private radius = 0;

  constructor(
    private readonly course: Course,
    private readonly origin: Vector3,
    private readonly plan: LitterPlan,
  ) {
    this.random = new Random(plan.seed);
    this.spots = new Float32Array(plan.count * 4);
    this.turns = new Float32Array(plan.count * 4);
    this.tints = new Float32Array(plan.count * 3);
  }

  advance(material: ShaderMaterial): Mesh | null {
    const until = performance.now() + BUDGET;

    while (this.laid < this.plan.count) {
      this.lay(this.laid++);
      if (this.laid % BATCH === 0 && performance.now() > until) return null;
    }

    return this.assemble(material);
  }

  private lay(i: number): void {
    const { course, origin, plan, random, here, ahead, aside } = this;
    const { tints: palette = TINTS, small = 0.026, large = 0.062 } = plan;
    const { s, d } = plan.lay(random, i);
    course.toWorld(s, d, here);
    course.toWorld(s + 0.2, d, ahead).sub(here);
    course.toWorld(s, d + 0.2, aside).sub(here);
    ahead.crossVectors(ahead, aside).normalize();
    if (ahead.y < 0) ahead.negate();

    const x = here.x + course.origin.x - origin.x;
    const y = here.y + 0.006 - origin.y;
    const z = here.z + course.origin.z - origin.z;
    const size = random.range(small, large);
    const tint = palette[Math.floor(random.next() * palette.length)];
    const tone = random.range(0.6, 1.15);
    this.spots.set([x, y, z, size], i * 4);
    this.turns.set([random.range(0, Math.PI * 2), random.range(0.3, 1.5), -ahead.x / ahead.y, -ahead.z / ahead.y], i * 4);
    this.tints.set([tint[0] * tone, tint[1] * tone, tint[2] * tone], i * 3);
    this.radius = Math.max(this.radius, Math.hypot(x, y, z) + 0.1);
  }

  private assemble(material: ShaderMaterial): Mesh {
    const geometry = leafShape();
    geometry.setAttribute('aSpot', new InstancedBufferAttribute(this.spots, 4));
    geometry.setAttribute('aTurn', new InstancedBufferAttribute(this.turns, 4));
    geometry.setAttribute('aTint', new InstancedBufferAttribute(this.tints, 3));
    geometry.instanceCount = this.plan.count;
    geometry.boundingSphere = new Sphere(new Vector3(), this.radius);
    const mesh = new Mesh(geometry, material);
    mesh.renderOrder = 3;

    return mesh;
  }
}
