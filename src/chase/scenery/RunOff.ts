import { Mesh, type ShaderMaterial, Vector3 } from 'three';
import { Random, clamp, lerp } from '../../core/math';
import { type Course, createFrame } from '../../road/course';
import type { Spatter } from './Spatter';
import { SurfaceGrid } from './SurfaceGrid';

const STEP = 0.5;
const ACROSS = 0.7;
const FOOT = 4.9;
const LIFT = 0.055;
const FALLING = 2;
const NEAR = 135;
const PAST = 12;

export interface Gully {
  readonly s: number;
  readonly half: number;
}

export interface RunOffPlan {
  readonly seed: number;
  readonly side: number;
  readonly top: number;
  readonly gullies: readonly Gully[];
  readonly pause: number;
  readonly force: number;
}

export class RunOff {
  readonly grid: SurfaceGrid;

  private readonly random: Random;
  private readonly spot = new Vector3();
  private readonly first: number;
  private readonly last: number;
  private wait = 0;

  constructor(
    private readonly course: Course,
    private readonly plan: RunOffPlan,
  ) {
    const { gullies, side, top } = plan;
    const frame = createFrame();
    this.random = new Random(plan.seed);
    this.first = Math.min(...gullies.map(({ s, half }) => s - half * 2));
    this.last = Math.max(...gullies.map(({ s, half }) => s + half * 2));
    const start = this.first;
    const columns = Math.ceil((top - FOOT) / ACROSS) + 1;
    this.grid = new SurfaceGrid(course, {
      rows: Math.ceil((this.last - this.first) / STEP) + 1,
      columns,
      step: STEP,
      start,
      extras: [{ name: 'aFlow', width: 4 }],
      lateral(_s, column) {
        return side * lerp(top, FOOT, column / (columns - 1));
      },
      lift() {
        return LIFT;
      },
      fill(s, d, vertex, [flow]) {
        const down = top - Math.abs(d);
        const spread = lerp(0.55, 1.25, down / (top - FOOT));
        const strength = gullies.reduce((most, gully) => Math.max(most, 1 - Math.abs(s - gully.s) / (gully.half * spread * 1.6)), 0);
        flow.set([s - start, down, FALLING + clamp(strength, 0, 1), course.frameAt(s, frame).yaw], vertex * 4);
      },
    });
  }

  advance(water: ShaderMaterial): Mesh | null {
    if (!this.grid.advance() || !this.grid.geometry) return null;

    const mesh = new Mesh(this.grid.geometry, water);
    mesh.renderOrder = 4;

    return mesh;
  }

  spray(spatter: Spatter, s: number, dt: number): void {
    if (dt <= 0 || s < this.first - NEAR || s > this.last + PAST) return;

    this.wait -= dt;
    if (this.wait > 0) return;

    const { plan, random, spot } = this;
    const { s: at, half } = plan.gullies[Math.floor(random.next() * plan.gullies.length)];
    this.wait = plan.pause * random.range(0.6, 1.4);
    this.course.toWorld(at + (random.next() - 0.5) * half, plan.side * random.range(FOOT, FOOT + 1.6), spot);
    spot.y += 0.08;
    spatter.throw(spot, half * 0.6, plan.force * random.range(0.6, 1.1));
  }
}
