import { BufferAttribute, DynamicDrawUsage, GLSL3, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute, Mesh, type Vector3 } from 'three';
import { Random, saturate } from '../../core/math';
import { SurfaceKind } from '../../core/types';
import { ATMOSPHERE_FUNCTIONS, ATMOSPHERE_PARS, atmosphere, SkyMaterial } from '../../render/atmosphere';

enum Kind {
  Drop = 0,
  Puff = 1,
  Grit = 2,
}

const CAPACITY = 900;
const STRIDE = 12;
const LASTING = 1.6;

const VERTEX = /* glsl */ `
in vec4 aStart;
in vec4 aPace;
in vec4 aLook;
out vec2 vQuad;
out vec4 vTint;
flat out float vKind;
flat out float vSeed;
out float vHigh;
${ATMOSPHERE_PARS}
${ATMOSPHERE_FUNCTIONS}

void main() {
  vQuad = position.xy;
  vHigh = 1.0;
  vTint = vec4(0.0);
  vKind = aLook.y;
  vSeed = fract(aStart.w * 13.7 + aLook.x * 91.3);
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);

  float age = uTime - aStart.w;
  float phase = age / max(aPace.w, 1e-3);
  if (phase < 0.0 || phase >= 1.0) return;

  bool soft = aLook.y > 0.5 && aLook.y < 1.5;
  float drag = soft ? 3.4 : 0.9;
  float fall = soft ? 1.4 : 9.81;
  float keep = exp(-drag * age);
  float reach = (1.0 - keep) / drag;
  float sink = -fall / drag;
  vec3 p = aStart.xyz;
  vec3 v = aPace.xyz;
  p.xz += v.xz * reach;
  p.y += sink * age + (v.y - sink) * reach;
  v.xz *= keep;
  v.y = sink + (v.y - sink) * keep;
  if (!soft && p.y < aLook.z - 0.01 && v.y < 0.0) return;

  float size = aLook.x * (soft ? 1.0 + 3.6 * (1.0 - exp(-age * 4.5)) : 1.0);
  if (soft) p.y = max(p.y, aLook.z + size * 0.35);

  vec3 ray = p - cameraPosition;
  float range = length(ray);
  vec3 view = (viewMatrix * vec4(p, 1.0)).xyz;
  if (view.z > -0.2) return;

  vec3 along = mat3(viewMatrix) * v * (soft ? 0.0 : 0.019);
  float stretch = min(length(along.xy), 0.3);
  vec2 way = stretch > 1e-4 ? along.xy / length(along.xy) : vec2(0.0, 1.0);
  float least = range * 0.0011;
  float wide = max(size * 0.55, least);
  vec2 offset = soft
    ? position.xy * size
    : vec2(way.y, -way.x) * position.x * wide + way * position.y * (wide + stretch * 0.5);
  vec3 corner = view + vec3(offset, 0.0);
  gl_Position = projectionMatrix * vec4(corner, 1.0);
  if (soft) vHigh = (p.y + (vec3(offset, 0.0) * mat3(viewMatrix)).y - aLook.z) / size;

  float fade = soft ? (1.0 - phase) * (1.0 - phase) * smoothstep(0.0, 0.1, phase) : 1.0 - smoothstep(0.7, 1.0, phase);
  float alpha = aLook.w * fade * (soft ? 1.0 : clamp(size * 0.55 / wide, 0.12, 1.0) * mix(0.75, 0.4, clamp(stretch * 6.0, 0.0, 1.0)));
  alpha *= smoothstep(0.25, 0.9, range);
  vec3 light = uAmbientSky * 0.55 + uHorizon * 0.12;

#ifdef CHASE
  float facing = max(dot(normalize(ray), normalize(p - uFront.xyz)), 0.0);
  light += HEAD_TINT * headBeam(p) * mix(0.55, 1.5, facing * facing);
  light += TAIL_TINT * tailBeam(p) * 1.3;

  for (int i = 0; i < 4; i++) {
    if (uGlows[i].w <= 0.0) break;

    vec3 street;
    light += glowAt(i, p, street) * 0.5;
  }
#endif

  if (aLook.y > 1.5) light *= vec3(0.12, 0.11, 0.095);

  float optical = stormExtinction(cameraPosition, ray / max(range, 1e-3), range);
  vTint = vec4(light, alpha * exp(-optical));
}
`;

const FRAGMENT = /* glsl */ `
in vec2 vQuad;
in vec4 vTint;
flat in float vKind;
flat in float vSeed;
in float vHigh;
out vec4 outColor;
uniform sampler2D uNoise;

void main() {
  float inside = dot(vQuad, vQuad);
  if (inside > 1.0) discard;

  float alpha = vTint.a;

  if (vKind > 0.5 && vKind < 1.5) {
    float grain = texture(uNoise, vQuad * 0.14 + vSeed * vec2(0.71, 0.37)).g;
    float fine = texture(uNoise, vQuad * 0.43 + vSeed * vec2(0.29, 0.83)).b;
    float body = smoothstep(1.0, 0.1, inside + (0.5 - grain) * 0.9);
    alpha *= body * (0.45 + 0.75 * fine) * smoothstep(0.03, 0.55, vHigh);
  } else {
    alpha *= 1.0 - inside * inside;
  }

  outColor = vec4(vTint.rgb * alpha, alpha);
}
`;

export class Splash {
  readonly mesh: Mesh;

  private readonly data = new Float32Array(CAPACITY * STRIDE);
  private readonly buffer = new InstancedInterleavedBuffer(this.data, STRIDE, 1);
  private readonly material: SkyMaterial;
  private random = new Random(4211);
  private cursor = 0;
  private until = 0;
  private dirty = false;

  constructor() {
    this.buffer.setUsage(DynamicDrawUsage);
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), 3));
    geometry.setIndex([0, 1, 2, 2, 1, 3]);
    geometry.setAttribute('aStart', new InterleavedBufferAttribute(this.buffer, 4, 0));
    geometry.setAttribute('aPace', new InterleavedBufferAttribute(this.buffer, 4, 4));
    geometry.setAttribute('aLook', new InterleavedBufferAttribute(this.buffer, 4, 8));
    geometry.instanceCount = CAPACITY;

    this.material = new SkyMaterial({
      glslVersion: GLSL3,
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: { ...atmosphere },
      transparent: true,
      premultipliedAlpha: true,
      depthWrite: false,
    });
    this.mesh = this.twin(geometry);
    this.mesh.visible = false;
    this.clear();
  }

  twin(geometry = this.mesh.geometry as InstancedBufferGeometry): Mesh {
    const mesh = new Mesh(geometry, this.material);
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.renderOrder = 8;

    return mesh;
  }

  private add(kind: Kind, at: Readonly<Vector3>, vx: number, vy: number, vz: number, size: number, alpha: number, life: number): void {
    const { data, random } = this;
    const i = this.cursor * STRIDE;
    this.cursor = (this.cursor + 1) % CAPACITY;
    data[i] = at.x + random.range(-0.05, 0.05);
    data[i + 1] = at.y + random.range(0.004, 0.03);
    data[i + 2] = at.z + random.range(-0.05, 0.05);
    data[i + 3] = this.now;
    data[i + 4] = vx;
    data[i + 5] = vy;
    data[i + 6] = vz;
    data[i + 7] = life;
    data[i + 8] = size;
    data[i + 9] = kind;
    data[i + 10] = at.y;
    data[i + 11] = alpha;
    this.until = Math.max(this.until, this.now + life);
    this.dirty = true;
  }

  burst(at: Readonly<Vector3>, along: Readonly<Vector3>, force: number, spread: number, water: number, surface: SurfaceKind): void {
    const { random } = this;
    const loose = surface === SurfaceKind.Asphalt ? 0 : surface === SurfaceKind.Gravel ? 1 : 0.6;
    const wet = saturate(0.45 + water * 0.9) * (1 - loose * 0.55);
    const drops = Math.round((10 + 30 * wet) * force * spread);
    const puffs = Math.round((1.4 + 4.6 * wet) * force * spread);
    const stones = Math.round(20 * loose * force);

    for (let i = 0; i < drops; i++) {
      const turn = random.range(0, Math.PI * 2);
      const out = random.range(0.6, 2.7 + 2.4 * water) * spread;
      const carry = random.range(0.08, 0.5);
      this.add(Kind.Drop, at, along.x * carry + Math.cos(turn) * out, random.range(0.7, 2.6 + 1.6 * force) * (0.7 + 0.6 * water), along.z * carry + Math.sin(turn) * out, random.range(0.003, 0.0095) * (0.8 + 0.5 * water), random.range(0.5, 0.95), random.range(0.28, 0.75));
    }

    for (let i = 0; i < puffs; i++) {
      const turn = random.range(0, Math.PI * 2);
      const out = random.range(0.2, 1.3) * spread;
      const carry = random.range(0.15, 0.5);
      this.add(Kind.Puff, at, along.x * carry + Math.cos(turn) * out, random.range(0.5, 1.7) * (0.6 + 0.5 * force), along.z * carry + Math.sin(turn) * out, random.range(0.045, 0.1) * (0.7 + 0.5 * spread), random.range(0.16, 0.34) * (0.6 + 0.6 * water), random.range(0.32, 0.75));
    }

    for (let i = 0; i < stones; i++) {
      const turn = random.range(0, Math.PI * 2);
      const out = random.range(0.4, 2.4);
      const carry = random.range(-0.12, 0.35);
      this.add(Kind.Grit, at, along.x * carry + Math.cos(turn) * out, random.range(0.8, 3.4) * force, along.z * carry + Math.sin(turn) * out, random.range(0.004, 0.011), 1, random.range(0.4, 0.9));
    }
  }

  fling(at: Readonly<Vector3>, pace: Readonly<Vector3>, count: number, spread: number, size: number): void {
    const { random } = this;

    for (let i = 0; i < count; i++) {
      const share = random.range(0.35, 1);
      this.add(Kind.Drop, at, pace.x * share + random.range(-spread, spread), pace.y * share + random.range(-spread, spread) * 0.7, pace.z * share + random.range(-spread, spread), size * random.range(0.6, 1.3), random.range(0.5, 0.9), random.range(0.25, 0.6));
    }
  }

  private get now(): number {
    return atmosphere.uTime.value;
  }

  update(): void {
    const left = this.until - this.now;
    this.mesh.visible = left > 0 && left < LASTING * 2;
    if (!this.dirty) return;

    this.buffer.needsUpdate = true;
    this.dirty = false;
  }

  clear(): void {
    this.random = new Random(4211);
    this.cursor = 0;
    this.until = 0;

    for (let i = 3; i < this.data.length; i += STRIDE) {
      this.data[i] = -1e6;
    }

    this.dirty = true;
  }

  shift(dx: number, dy: number, dz: number): void {
    for (let i = 0; i < this.data.length; i += STRIDE) {
      this.data[i] += dx;
      this.data[i + 1] += dy;
      this.data[i + 2] += dz;
      this.data[i + 10] += dy;
    }

    this.dirty = true;
  }
}
