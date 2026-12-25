import { GLSL3, type IUniform, Mesh, type ShaderMaterial } from 'three';
import { clamp, lerp, smoothstep } from '../../core/math';
import { Quality } from '../../core/types';
import { atmosphere, SkyMaterial } from '../../render/atmosphere';
import { type Course, ROAD, createFrame } from '../../road/course';
import type { Detour } from '../../road/events/types';
import type { SceneryKit } from './EventScenery';
import { type GridPlan, SurfaceGrid } from './SurfaceGrid';
import { SIDE_FRAGMENT, SIDE_VERTEX } from './sideShader';
import { TRACE_UNIFORMS } from './wetGlsl';

const COLUMNS = 25;
const TUCK = 0.4;
const SUNK = 0.014;
const MARGIN = 0.7;
const FAR_EDGE = 9;
const SHARED = ['uCracked', 'uCrackedNormal', 'uAggregate', 'uAggregateNormal', ...TRACE_UNIFORMS] as const;

const STEPS: Record<Quality, number> = {
  [Quality.Low]: 0,
  [Quality.Medium]: 12,
  [Quality.High]: 18,
  [Quality.Ultra]: 26,
};

export const shareUniforms = (kit: SceneryKit, names: readonly string[]): Record<string, IUniform> => {
  return Object.fromEntries(names.map((name) => [name, kit.road[name] ?? { value: null }]));
};

export const createSideMaterial = (kit: SceneryKit): ShaderMaterial => {
  return new SkyMaterial({
    glslVersion: GLSL3,
    vertexShader: SIDE_VERTEX,
    fragmentShader: SIDE_FRAGMENT,
    defines: { MARCH_STEPS: STEPS[Quality.High] },
    uniforms: {
      ...atmosphere,
      ...shareUniforms(kit, SHARED),
      uGroundColor: { value: kit.ground.color },
      uGroundDetail: { value: kit.ground.detail },
      uPropColor: { value: kit.props.textures[0] },
    },
  });
};

export const tuneReflections = (material: ShaderMaterial, quality: Quality): void => {
  if (material.defines.MARCH_STEPS === STEPS[quality]) return;

  material.defines.MARCH_STEPS = STEPS[quality];
  material.needsUpdate = true;
};

const edgeDistance = (detour: Detour, s: number, a: number): number => {
  const inner = detour.innerAt(s);
  const gap = inner - ROAD.halfPaved;
  const outside = detour.outerAt(s) - a;
  const nose = (detour.coverAt(s, a * detour.side) - 0.5) * 1.1;
  const within = a >= inner ? lerp(FAR_EDGE, a - inner + 0.2, smoothstep(0.4, 1.6, gap)) : lerp(FAR_EDGE, nose, smoothstep(0.2, 0.9, gap));

  return Math.min(outside, within);
};

const planOf = (course: Course, detour: Detour): GridPlan => {
  const frame = createFrame();
  const start = Math.ceil(detour.from);
  const rows = Math.floor(detour.to) - start + 1;

  return {
    rows,
    columns: COLUMNS,
    step: 1,
    start,
    extras: [
      { name: 'aLane', width: 4 },
      { name: 'aRim', width: 4 },
    ],
    lateral(s, column) {
      const outer = Math.max(ROAD.halfPaved + 0.1, detour.outerAt(s) + MARGIN);
      const inner = detour.innerAt(s);
      const low = lerp(ROAD.halfPaved - TUCK, inner - MARGIN, smoothstep(1.8, 2.6, inner - ROAD.halfPaved));
      const t = column / (COLUMNS - 1);
      const eased = lerp(t, t * t * (3 - 2 * t), 0.35);

      return lerp(low, outer, eased) * detour.side;
    },
    lift(_s, d) {
      return -SUNK * (1 - smoothstep(ROAD.halfPaved + 0.02, ROAD.halfPaved + 0.3, Math.abs(d)));
    },
    fill(s, d, vertex, [lane, rim]) {
      const a = d * detour.side;
      lane[vertex * 4] = s - start;
      lane[vertex * 4 + 1] = a - Math.abs(detour.centerAt(s));
      lane[vertex * 4 + 2] = detour.halfAt(s);
      lane[vertex * 4 + 3] = clamp(detour.wearAt(s), 0, 2);
      rim[vertex * 4] = clamp(edgeDistance(detour, s, a), -2, FAR_EDGE);
      rim[vertex * 4 + 1] = a - ROAD.halfPaved;
      rim[vertex * 4 + 2] = course.frameAt(s, frame).yaw;
      rim[vertex * 4 + 3] = detour.side;
    },
  };
};

export class SideRoad {
  readonly mesh: Mesh;

  private readonly grid: SurfaceGrid;

  constructor(
    private readonly course: Course,
    detour: Detour,
    material: ShaderMaterial,
  ) {
    this.grid = new SurfaceGrid(course, planOf(course, detour));
    this.mesh = new Mesh(undefined, material);
    this.mesh.renderOrder = 3;
    this.mesh.visible = false;
    this.settle();
  }

  get done(): boolean {
    return this.grid.geometry !== null;
  }

  advance(whole: boolean): void {
    if (this.done || !this.grid.advance(whole) || !this.grid.geometry) return;

    this.mesh.geometry = this.grid.geometry;
    this.mesh.visible = true;
  }

  settle(): void {
    const { origin } = this.grid;
    this.mesh.position.set(origin.x - this.course.origin.x, origin.y, origin.z - this.course.origin.z);
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
  }
}
