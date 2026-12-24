import { BufferAttribute, DynamicDrawUsage, GLSL3, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute, Mesh, NormalBlending, ShaderMaterial, type Vector3 } from 'three';
import { Random } from '../core/math';
import type { RideState, WeatherState } from '../core/types';
import type { CourseFrame } from '../road/course';
import type { Route, SurfaceMap } from '../road/route';
import { FX_FUNCTIONS, FX_PARS, type FxUniforms } from './fxShared';
import type { ShelterRoof } from './shelterRoof';

const CAPACITY = 5200;
const STRIDE = 8;
const REACH = 27;
const VERGE = 1.15;
const SLICES = 4;
const TWINS = 2;

const VERTEX = /* glsl */ `
in vec4 aSite;
in vec4 aGround;
out vec2 vShape;
out vec4 vLook;
out vec3 vColor;
${FX_PARS}
${FX_FUNCTIONS}

float hashed(float value) {
  return fract(sin(value * 91.345 + 13.7) * 4758.5453);
}

void main() {
  vShape = position.xy;
  vLook = vec4(0.0);
  vColor = vec3(0.0);
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);

  if (aGround.z < 0.0) return;

  float seed = fract(aSite.w + float(gl_InstanceID % TWINS) * 0.618034);
  float beat = uClock * (1.7 + 0.8 * seed) + seed * 97.0;
  float cycle = floor(beat);
  float chance = hashed(cycle * 0.317 + seed * 43.0);

  if (chance > uRain * mix(1.0, 0.62, uCanopy)) return;

  float vigor = hashed(cycle * 0.73 + seed * 17.0);
  float life = 0.3 + 0.16 * vigor;
  float age = fract(beat) / life;

  if (age >= 1.0) return;

  vec2 shake = (vec2(hashed(cycle + seed * 5.1), hashed(cycle * 1.7 + seed * 9.3)) - 0.5) * 0.78;
  float water = aGround.z;
  vec3 site = aSite.xyz + vec3(shake.x, dot(shake, aGround.xy) + 0.003, shake.y);
  float size = (0.0075 + 0.0135 * vigor * vigor * vigor) * (1.0 + water * 0.95) * aGround.w * mix(0.85, 1.12, uStorm);

  vec4 view = viewMatrix * vec4(site, 1.0);

  if (view.z > -0.3) return;

  vec4 clip = projectionMatrix * view;
  float focal = projectionMatrix[1][1] * uViewport.y * 0.5;
  float truePixels = size * focal / clip.w;
  float shown = max(truePixels, 1.7);
  float compensation = truePixels / shown;
  compensation = pow(compensation, 1.6);

  vec2 offset = vec2(position.x + uFall.x * viewMatrix[0][0] * 0.02, position.y + 0.8) * shown;
  gl_Position = vec4(clip.xy + offset * 2.0 / uViewport * clip.w, clip.z, clip.w);

  vec3 middle = site - cameraPosition;
  float range = length(middle);
  float strength = (0.17 + 0.36 * vigor * vigor) * aGround.w * compensation;
  float edge = 1.0 - smoothstep(REACH_LIMIT * 0.72, REACH_LIMIT, range);
  float ease = smoothstep(0.0, 0.16, age) * (1.0 - smoothstep(0.45, 1.0, age));
  vColor = skyLight(middle, 0.5) + headlightAt(site) * 0.7;
  vLook = vec4(age, smoothstep(2.0, 5.0, truePixels), hashed(cycle + seed), strength * edge * ease * exp(-range * uFogDensity));
}
`;

const FRAGMENT = /* glsl */ `
in vec2 vShape;
in vec4 vLook;
in vec3 vColor;
out vec4 outColor;

float dot2(vec2 v) {
  return dot(v, v);
}

void main() {
  float age = vLook.x;
  float seed = vLook.z;
  vec2 p = vec2(vShape.x, vShape.y * 0.82 + 0.5);
  float spread = sqrt(age);
  float rise = 0.12 + 2.3 * age * (1.0 - age) * (0.7 + 0.6 * seed);
  float flare = 0.1 + 0.42 * spread * clamp(p.y / rise, 0.0, 1.0);
  vec2 body = vec2(p.x / (flare + 0.08), (p.y - rise * 0.42) / (rise * 0.62));
  float hollow = 1.0 - 0.55 * vLook.y * exp(-dot2(vec2(p.x / (flare * 0.62 + 0.03), (p.y - rise * 0.75) / (rise * 0.4))));
  float shape = exp(-dot2(body) * 1.7) * hollow * 0.62;
  float ring = length(vec2(p.x, (p.y - 0.03) * 2.7)) / (0.12 + 0.72 * spread);
  shape += exp(-(ring - 1.0) * (ring - 1.0) * 70.0) * 0.34 * (1.0 - age) * vLook.y;

  for (int i = 0; i < 7; i++) {
    float pick = fract(seed * (17.13 + float(i) * 7.77) + float(i) * 0.381);
    float other = fract(seed * (31.7 + float(i) * 11.9) + float(i) * 0.617);
    float reach = (pick * 2.0 - 1.0) * (0.35 + 0.6 * other);
    float lift = 0.45 + 1.5 * other * (1.0 - 0.6 * abs(reach));
    vec2 center = vec2(reach * (0.08 + spread * 0.95), 0.04 + lift * 2.6 * age * (1.0 - age * (0.8 + 0.5 * pick)));
    float size = 0.0035 + 0.0165 * pick * other;
    shape += (1.0 - smoothstep(0.0, size, dot2((p - center) * vec2(1.0, 0.72)))) * (0.34 + 0.4 * pick) * vLook.y;
  }

  float alpha = clamp(shape * vLook.w, 0.0, 0.9);
  outColor = vec4(vColor * alpha, alpha);
}
`;

export class SplashField {
  readonly mesh: Mesh;
  private readonly geometry = new InstancedBufferGeometry();
  private readonly buffer: InstancedInterleavedBuffer;
  private readonly data = new Float32Array(CAPACITY * STRIDE);
  private readonly random = new Random(2203);
  private readonly frame: CourseFrame;
  private limit = CAPACITY;
  private slice = 0;
  private fresh = true;

  constructor(
    private readonly course: Route,
    private readonly roadMap: SurfaceMap,
    private readonly roof: ShelterRoof,
    shared: FxUniforms,
  ) {
    this.frame = course.frameAt(0);
    this.buffer = new InstancedInterleavedBuffer(this.data, STRIDE, TWINS);
    this.buffer.setUsage(DynamicDrawUsage);

    this.geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), 3));
    this.geometry.setIndex([0, 1, 2, 2, 1, 3]);
    this.geometry.setAttribute('aSite', new InterleavedBufferAttribute(this.buffer, 4, 0));
    this.geometry.setAttribute('aGround', new InterleavedBufferAttribute(this.buffer, 4, 4));
    this.geometry.instanceCount = CAPACITY * TWINS;

    const material = new ShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      defines: { REACH_LIMIT: REACH.toFixed(1), TWINS },
      uniforms: shared,
      transparent: true,
      premultipliedAlpha: true,
      depthWrite: false,
      blending: NormalBlending,
    });
    this.mesh = new Mesh(this.geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 36;
    this.mesh.matrixAutoUpdate = false;
  }

  setShare(share: number): void {
    this.limit = Math.round(CAPACITY * share);
    this.geometry.instanceCount = this.limit * TWINS;
    this.fresh = true;
  }

  update(eye: Vector3, state: RideState, weather: WeatherState, fall: Vector3): void {
    this.mesh.visible = weather.rain > 0.03;

    if (!this.mesh.visible) return;

    const forwardX = -Math.sin(state.yaw);
    const forwardZ = -Math.cos(state.yaw);
    const from = this.fresh ? 0 : this.slice;
    const step = this.fresh ? 1 : SLICES;
    this.fresh = false;
    this.slice = (this.slice + 1) % SLICES;
    let first = this.limit;
    let last = -1;

    for (let i = from; i < this.limit; i += step) {
      const at = i * STRIDE;
      const dx = this.data[at] - eye.x;
      const dz = this.data[at + 2] - eye.z;
      const ahead = dx * forwardX + dz * forwardZ;

      if (this.data[at + 7] > 0 && ahead > -0.6 && dx * dx + dz * dz < (REACH + 2) ** 2 && Math.abs(dx * forwardZ - dz * forwardX) < ahead * 2 + 3) continue;

      this.settle(at, state, weather, fall);
      first = Math.min(first, i);
      last = i;
    }

    if (last < 0) return;

    this.buffer.addUpdateRange(first * STRIDE, (last - first + 1) * STRIDE);
    this.buffer.needsUpdate = true;
  }

  private settle(at: number, state: RideState, weather: WeatherState, fall: Vector3): void {
    const { random, course, frame, data } = this;
    const range = 0.9 + REACH * Math.pow(random.next(), 1.75);
    const angle = state.headingError + (random.next() * 2 - 1) * 1.12;
    const s = Math.max(0, state.s + range * Math.cos(angle));
    const d = state.d + range * Math.sin(angle);
    const right = -course.pavedRight(s);
    const left = course.pavedLeft();

    course.frameAt(s, frame);
    const x = frame.x - Math.cos(frame.yaw) * d;
    const z = frame.z + Math.sin(frame.yaw) * d;
    data[at] = x;
    data[at + 2] = z;
    data[at + 3] = random.next();
    data[at + 6] = -1;
    data[at + 7] = 1;

    if (d > left + VERGE || d < right - VERGE) return;

    const y = course.crossHeight(s, d, frame);

    if (this.roof.covers(x, y, z, fall)) return;

    const paved = d < left && d > right;
    const slopeAcross = (course.crossHeight(s, d + 0.2, frame) - y) / 0.2;
    data[at + 1] = y;
    data[at + 4] = -Math.sin(frame.yaw) * frame.grade - Math.cos(frame.yaw) * slopeAcross;
    data[at + 5] = -Math.cos(frame.yaw) * frame.grade + Math.sin(frame.yaw) * slopeAcross;
    data[at + 6] = paved ? this.roadMap.waterAt(s, d, weather.film) : 0;
    data[at + 7] = paved ? 1 : 0.66;
  }

  shift(dx: number, dy: number, dz: number): void {
    for (let at = 0; at < this.data.length; at += STRIDE) {
      this.data[at] += dx;
      this.data[at + 1] += dy;
      this.data[at + 2] += dz;
    }

    this.buffer.addUpdateRange(0, this.data.length);
    this.buffer.needsUpdate = true;
  }

  clear(): void {
    this.fresh = true;

    for (let at = 7; at < this.data.length; at += STRIDE) {
      this.data[at] = 0;
    }
  }

  dispose(): void {
    this.geometry.dispose();
    (this.mesh.material as ShaderMaterial).dispose();
  }
}
