import { BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, type IUniform, Mesh, MeshPhysicalMaterial, Vector3 } from 'three';
import { clamp, lerp, saturate, smoothstep } from '../../../core/math';
import { useAtmosphere } from '../../../render/atmosphere';
import type { Frame } from '../frame';
import { RIDE as R } from './beats';
import { DIM } from './flesh';
import { LIMB_NOISE } from './sleeve';

const RINGS = 15;
const SPOKES = 8;
const FEED = 0.9;

interface Strand {
  readonly y: number;
  readonly z: number;
  readonly wide: number;
  readonly flat: number;
  readonly pale: number;
  readonly at: number;
  readonly snap: number;
  readonly slack: number;
  readonly seed: number;
}

const seeded = (n: number): number => {
  const x = Math.sin(n * 127.1 + 11.7) * 43758.5453;

  return x - Math.floor(x);
};

const STRANDS: readonly Strand[] = Array.from({ length: 22 }, (_, i) => {
  const angle = i * 2.399 + 0.6;
  const out = Math.sqrt((i + 0.6) / 22);
  const kind = i % 4;
  const [a, b, c, d] = R.strands;
  const times = [a - 0.12, a, a + 0.08, a + 0.16, b - 0.05, b, b + 0.04, b + 0.1, c - 0.03, c, c + 0.05, c + 0.09, d - 0.03, d, d + 0.03, d + 0.08];

  return {
    y: Math.cos(angle) * 0.0235 * out,
    z: Math.sin(angle) * 0.0275 * out,
    wide: kind === 0 ? 0.0015 + 0.0009 * seeded(i) : kind === 3 ? 0.0006 + 0.0006 * seeded(i) : 0.0030 + 0.0022 * seeded(i),
    flat: kind === 0 ? 0.55 : 0.45 + 0.4 * seeded(i + 40),
    pale: kind === 0 ? 1 : kind === 3 ? 0.8 : 0.1 + 0.25 * seeded(i + 9),
    at: 0.35 + 0.3 * seeded(i + 3),
    snap: i === 0 ? R.sever : i === 4 ? R.sever - 0.02 : times[Math.floor(seeded(i + 77) * times.length)],
    slack: 0.6 + 0.8 * seeded(i + 21),
    seed: i,
  };
});

const COUNT = STRANDS.length * 2 * RINGS * SPOKES;

const a = new Vector3();
const b = new Vector3();
const wayA = new Vector3();
const wayB = new Vector3();
const spot = new Vector3();
const next = new Vector3();
const along = new Vector3();
const aside = new Vector3();
const above = new Vector3();
const face = new Vector3();
const DOWN = new Vector3(0, -1, 0.55).normalize();

const COMMON = /* glsl */ `
#include <common>
varying vec3 vStrand;
varying float vPale;
uniform float uClock;
float strandWet = 0.0;
${LIMB_NOISE}
`;

const COLOR = /* glsl */ `
#include <color_fragment>
{
  float fibre = limbNoise(vec2(vStrand.x * 5.0 + vStrand.z * 9.0, vStrand.y * 60.0)) * 0.6 + limbNoise(vec2(vStrand.x * 13.0 + vStrand.z * 3.0, vStrand.y * 110.0)) * 0.4;
  vec3 meat = mix(vec3(0.085, 0.007, 0.008), vec3(0.225, 0.034, 0.030), smoothstep(0.25, 0.75, fibre));
  vec3 cord = mix(vec3(0.30, 0.13, 0.105), vec3(0.52, 0.37, 0.30), smoothstep(0.25, 0.7, fibre));
  diffuseColor.rgb = mix(meat, cord, clamp(vPale, 0.0, 1.0));
  strandWet = smoothstep(0.46, 0.66, limbNoise(vec2(vStrand.x * 1.6 + vStrand.z * 5.0, vStrand.y * 95.0 - uClock * 1.5)) + 0.12);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.105, 0.003, 0.0035), strandWet * 0.88);
}
`;

export class Sinew {
  readonly mesh: Mesh;

  private readonly points = new BufferAttribute(new Float32Array(COUNT * 3), 3).setUsage(DynamicDrawUsage);
  private readonly faces = new BufferAttribute(new Float32Array(COUNT * 3), 3).setUsage(DynamicDrawUsage);
  private readonly cells = new BufferAttribute(new Float32Array(COUNT * 4), 4).setUsage(DynamicDrawUsage);
  private gone = 0;
  private readonly lengths = new Float32Array(STRANDS.length);

  constructor(clock: IUniform<number>) {
    const geometry = new BufferGeometry();
    const index: number[] = [];

    for (let s = 0; s < STRANDS.length * 2; s++) {
      for (let i = 0; i < RINGS - 1; i++) {
        for (let k = 0; k < SPOKES; k++) {
          const at = (s * RINGS + i) * SPOKES;
          const over = (k + 1) % SPOKES;
          index.push(at + k, at + SPOKES + k, at + over, at + over, at + SPOKES + k, at + SPOKES + over);
        }
      }
    }

    geometry.setAttribute('position', this.points);
    geometry.setAttribute('normal', this.faces);
    geometry.setAttribute('strand', this.cells);
    geometry.setIndex(index);
    const material = new MeshPhysicalMaterial({ metalness: 0, roughness: 0.3, clearcoat: 0.9, clearcoatRoughness: 0.1, side: DoubleSide });
    material.defines = { ...material.defines, CHASE: 1, CLOSE_SKIN: '' };
    useAtmosphere(
      material,
      (shader) => {
        shader.uniforms.uClock = clock;
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nattribute vec4 strand;\nvarying vec3 vStrand;\nvarying float vPale;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvStrand = strand.xyz;\nvPale = strand.w;');
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', COMMON)
          .replace('#include <color_fragment>', COLOR)
          .replace('#include <lights_fragment_maps>', DIM)
          .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.34, 0.12, strandWet);');
      },
      'ride-sinew',
    );
    this.mesh = new Mesh(geometry, material);
    this.mesh.name = 'ride-sinew';
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  reset(): void {
    this.mesh.visible = false;
    this.lengths.fill(0);
  }

  pull(still: Frame, torn: Frame, twist: number, open: boolean, time: number, _dt: number): void {
    this.mesh.visible = open;
    if (!open) return;

    this.gone = smoothstep(0.1, 0.55, time - R.sever);

    const turned = twist * 0.86;
    const cos = Math.cos(turned);
    const sin = Math.sin(turned);

    STRANDS.forEach((strand, i) => {
      const y = strand.y * cos - strand.z * sin;
      const z = strand.y * sin + strand.z * cos;
      still.out(a.set(0.157, y, z), a);
      torn.out(b.set(0.176, y, z), b);
      wayA.set(1, y * 6, z * 6).normalize().applyQuaternion(still.turn);
      wayB.set(-1, y * 6, z * 6).normalize().applyQuaternion(torn.turn);
      const span = a.distanceTo(b);
      const broken = time >= strand.snap;
      if (!broken) this.lengths[i] = span;

      const whole = broken ? Math.max(this.lengths[i], 0.03) : span;
      this.half(i, i * 2, strand, a, wayA, b, whole, strand.at, broken, time);
      this.half(i, i * 2 + 1, strand, b, wayB, a, whole, 1 - strand.at, broken, time);
    });
    this.points.needsUpdate = true;
    this.faces.needsUpdate = true;
    this.cells.needsUpdate = true;
  }

  private half(i: number, slot: number, strand: Strand, base: Vector3, way: Vector3, other: Vector3, whole: number, share: number, broken: boolean, time: number): void {
    const { points, faces, cells } = this;
    const since = Math.max(0, time - strand.snap);
    const thinned = Math.sqrt(0.024 / Math.max(whole, 0.02));
    const strain = smoothstep(0.03, 0.1, whole) * smoothstep(strand.snap - 0.25, strand.snap, time);
    const rest = whole * share;
    const kept = i % 7 === 0 ? 1 : 1 - this.gone;
    const recoil = broken ? kept * lerp(1, 0.42 + 0.2 * strand.slack, 1 - Math.exp(-since * 26) * Math.cos(since * 60)) : 1;
    const length = rest * recoil;
    const hang = broken ? (1 - Math.exp(-since * 7)) * strand.slack : 0;
    const whip = broken ? Math.exp(-since * 5) * Math.sin(since * 38 + strand.seed) * 0.9 : 0;
    aside.set(seeded(strand.seed + 5) - 0.5, seeded(strand.seed + 6) - 0.5, seeded(strand.seed + 7) - 0.5).normalize();
    spot.copy(base);
    along.copy(way);
    const step = length / (RINGS - 1);

    for (let r = 0; r < RINGS; r++) {
      const s = r / (RINGS - 1);

      if (broken) {
        if (r > 0) {
          along.addScaledVector(DOWN, hang * 0.34 * s).addScaledVector(aside, whip * 0.3 * s + (seeded(strand.seed * 7 + r) - 0.5) * 0.28).normalize();
          spot.addScaledVector(along, step);
        }
      } else {
        const t = s * share;
        const h1 = 2 * t ** 3 - 3 * t ** 2 + 1;
        const h2 = t ** 3 - 2 * t ** 2 + t;
        const h3 = 3 * t ** 2 - 2 * t ** 3;
        spot.copy(base).multiplyScalar(h1).addScaledVector(way, h2 * whole * 0.55).addScaledVector(other, h3);
        const t2 = Math.min(1, t + 0.02);
        next.copy(base).multiplyScalar(2 * t2 ** 3 - 3 * t2 ** 2 + 1).addScaledVector(way, (t2 ** 3 - 2 * t2 ** 2 + t2) * whole * 0.55).addScaledVector(other, 3 * t2 ** 2 - 2 * t2 ** 3);
        along.subVectors(next, spot).normalize();
      }

      const neck = 1 - 0.8 * strain * smoothstep(0.35, 1, s);
      const frayed = broken ? Math.pow(saturate(1 - s), 0.45) * (0.75 + 0.35 * seeded(strand.seed * 3 + r)) : 1;
      const root = 1 + 0.5 * (1 - smoothstep(0, 0.16, s));
      const wide = strand.wide * clamp(thinned * (broken ? 1.25 : 1), 0.3, 1.1) * neck * frayed * root * FEED * (broken ? Math.max(0.05, kept) : 1) * (1 + 0.14 * Math.sin(s * 19 + strand.seed * 2));
      face.crossVectors(along, aside).normalize();
      above.crossVectors(face, along).normalize();
      const at0 = (slot * RINGS + r) * SPOKES;

      for (let k = 0; k < SPOKES; k++) {
        const angle = (k / SPOKES) * Math.PI * 2;
        const c = Math.cos(angle);
        const n = Math.sin(angle);
        const at = at0 + k;
        const lump = 1 + 0.2 * Math.sin(angle * 3 + strand.seed + s * 5);
        points.setXYZ(at, spot.x + (face.x * c + above.x * n * strand.flat) * wide * lump, spot.y + (face.y * c + above.y * n * strand.flat) * wide * lump, spot.z + (face.z * c + above.z * n * strand.flat) * wide * lump);
        next.copy(face).multiplyScalar(c * strand.flat).addScaledVector(above, n).normalize();
        faces.setXYZ(at, next.x, next.y, next.z);
        cells.setXYZW(at, k, s * rest, strand.seed, strand.pale + strain * 0.22 * s);
      }
    }
  }
}
