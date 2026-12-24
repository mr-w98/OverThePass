import { BufferAttribute, DoubleSide, DynamicDrawUsage, GLSL3, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute, Mesh, ShaderMaterial, type Vector3 } from 'three';
import { Random, saturate } from '../core/math';
import { type RideState, RideMode, type WeatherState } from '../core/types';
import { createFrame } from '../road/course';
import type { Route } from '../road/route';
import { FX_FUNCTIONS, FX_PARS, type FxUniforms } from './fxShared';

const CAPACITY = 260;
const STRIDE = 12;
const MOTION = 9;

const VERTEX = /* glsl */ `
in vec3 aLeaf;
in vec4 aPlace;
in vec4 aSpin;
in vec4 aLook;
out vec3 vNormal;
out vec3 vTint;
out vec3 vPoint;
out vec3 vLeaf;
uniform float uResting;
${FX_PARS}

vec3 turned(vec4 q, vec3 v) {
  return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v);
}

void main() {
  vNormal = turned(aSpin, normalize(vec3(-aLeaf.x * 0.9, 1.0, -aLeaf.y * 0.35)));
  vTint = mix(mix(vec3(0.16, 0.085, 0.022), vec3(0.2, 0.135, 0.03), aLook.x), vec3(0.062, 0.05, 0.024), aLook.y);
  vPoint = aPlace.xyz + turned(aSpin, vec3(aLeaf.x, aLeaf.z, aLeaf.y)) * aPlace.w;
  vec4 clip = projectionMatrix * viewMatrix * vec4(vPoint, 1.0);
  float pixels = aPlace.w * projectionMatrix[1][1] * uViewport.y / max(clip.w, 0.01);
  float solid = 1.0;

  if (uResting < 0.5) {
    vec3 sweep = (vec3(uWind.x, -1.0, uWind.z) * 0.8 - uEyeVelocity) * 0.0125;
    vec4 middle = projectionMatrix * viewMatrix * vec4(aPlace.xyz, 1.0);
    vec4 later = projectionMatrix * viewMatrix * vec4(aPlace.xyz + sweep, 1.0);

    if (middle.w > 0.12 && later.w > 0.12) {
      vec2 path = (later.xy / later.w - middle.xy / middle.w) * uViewport * 0.5;
      float reach = length(path);
      vec2 place = (clip.xy / max(clip.w, 0.01) - middle.xy / middle.w) * uViewport * 0.5;
      float side = reach > 0.5 ? clamp(dot(place, path) / (reach * max(pixels * 0.3, 0.5)), -1.0, 1.0) : 0.0;
      reach = min(reach, uViewport.y * 0.12);
      clip.xy += normalize(path + 1e-5) * side * reach / uViewport * clip.w;
      solid = clamp((pixels + 1.0) / (pixels + 1.0 + reach * 1.15), 0.0, 1.0);
    }
  }

  float near = mix(smoothstep(0.9, 2.2, dot(aPlace.xyz - cameraPosition, vec3(-viewMatrix[0][2], -viewMatrix[1][2], -viewMatrix[2][2]))), 1.0, step(0.5, uResting));
  vLeaf = vec3(aLeaf.xy, smoothstep(1.0, 3.2, pixels) * solid * near);
  gl_Position = abs(aLook.z - uResting) < 0.5 && aPlace.w > 0.0 ? clip : vec4(2.0, 2.0, 2.0, 1.0);
}
`;

const FRAGMENT = /* glsl */ `
in vec3 vNormal;
in vec3 vTint;
in vec3 vPoint;
in vec3 vLeaf;
out vec4 outColor;
uniform float uResting;
${FX_PARS}
${FX_FUNCTIONS}

void main() {
  vec3 normal = normalize(vNormal);
  vec3 view = normalize(cameraPosition - vPoint);

  if (dot(normal, view) < 0.0) normal = -normal;

  float vein = 1.0 - smoothstep(0.02, 0.07, abs(vLeaf.x)) * 0.16;
  vec3 light = mix(uAmbientGround, uAmbientSky, normal.y * 0.5 + 0.5) * mix(1.0, 0.66, uCanopy);
  float through = max(dot(normal, uSunDirection), 0.0) + 0.6 * max(-dot(normal, uSunDirection), 0.0);
  vec3 lit = vTint * vein * (light * mix(2.9, 1.9, uResting) + uSunColor * through);
  vec3 bounce = reflect(-view, normal);
  float shine = 0.03 + 0.35 * pow(1.0 - max(dot(normal, view), 0.0), 5.0);
  lit += stormSky(normalize(vec3(bounce.x, max(bounce.y, 0.03), bounce.z))) * shine * mix(0.35, 1.0, uFilm) * step(0.0, bounce.y);
  lit += vTint * headlightAt(vPoint) * max(dot(normal, normalize(uHeadPosition - vPoint)), 0.0);
  float alpha = uResting > 0.5 ? 1.0 : vLeaf.z;
  outColor = vec4(applyStorm(lit, vPoint) * alpha, alpha);
}
`;

export class LeafDrift {
  readonly flying: Mesh;
  readonly resting: Mesh;
  private readonly geometry = new InstancedBufferGeometry();
  private readonly buffer: InstancedInterleavedBuffer;
  private readonly data = new Float32Array(CAPACITY * STRIDE);
  private readonly motion = new Float32Array(CAPACITY * MOTION);
  private readonly random = new Random(3319);
  private readonly frame = createFrame();
  private limit = CAPACITY;
  private count = 0;

  constructor(private readonly course: Route, shared: FxUniforms) {
    const outline = [0, -1, 0.34, -0.55, 0.5, -0.02, 0.36, 0.45, 0, 1, -0.36, 0.45, -0.5, -0.02, -0.34, -0.55];
    const points: number[] = [0, -0.02, -0.04];
    const index: number[] = [];

    for (let i = 0; i < 8; i++) {
      const x = outline[i * 2];
      const y = outline[i * 2 + 1];
      points.push(x, y, 0.5 * x * x + 0.1 * y * y);
      index.push(0, i + 1, ((i + 1) % 8) + 1);
    }

    this.buffer = new InstancedInterleavedBuffer(this.data, STRIDE, 1);
    this.buffer.setUsage(DynamicDrawUsage);
    const leaf = new BufferAttribute(new Float32Array(points), 3);
    this.geometry.setAttribute('position', leaf);
    this.geometry.setAttribute('aLeaf', leaf);
    this.geometry.setAttribute('aPlace', new InterleavedBufferAttribute(this.buffer, 4, 0));
    this.geometry.setAttribute('aSpin', new InterleavedBufferAttribute(this.buffer, 4, 4));
    this.geometry.setAttribute('aLook', new InterleavedBufferAttribute(this.buffer, 4, 8));
    this.geometry.setIndex(index);
    this.geometry.instanceCount = 0;

    const build = (still: boolean): Mesh => {
      const material = new ShaderMaterial({
        glslVersion: GLSL3,
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        uniforms: { ...shared, uResting: { value: still ? 1 : 0 } },
        side: DoubleSide,
        transparent: !still,
        premultipliedAlpha: !still,
        depthWrite: still,
        forceSinglePass: true,
      });
      const mesh = new Mesh(this.geometry, material);
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      mesh.visible = false;
      mesh.renderOrder = still ? 0 : 33;

      return mesh;
    };

    this.flying = build(false);
    this.resting = build(true);
  }

  setShare(share: number): void {
    this.limit = Math.round(CAPACITY * share);
  }

  update(eye: Vector3, state: RideState, weather: WeatherState, wind: Vector3, dt: number): void {
    const shaded = weather.canopy > 0.15 ? weather.canopy * (0.45 + 0.5 * weather.gustLead + 0.25 * weather.storm) : 0;
    const blown = saturate((weather.gustLead - 0.22) * 1.6) * (1 - weather.canopy) * (1 - weather.shelter) * 0.13;
    const wanted = Math.round(this.limit * saturate(shaded + blown));
    this.count = Math.max(this.count, wanted);
    this.flying.visible = this.count > 0;
    this.resting.visible = this.count > 0;

    if (this.count === 0) return;

    if (dt > 0) {
      const step = Math.min(dt, 0.05);
      let kept = 0;

      for (let i = 0; i < this.count; i++) {
        if (this.move(i, eye, state, wind, step, i < wanted)) kept = i + 1;
      }

      this.count = kept;
      this.buffer.addUpdateRange(0, Math.max(1, kept) * STRIDE);
      this.buffer.needsUpdate = true;
    }

    this.geometry.instanceCount = this.count;
  }

  private move(i: number, eye: Vector3, state: RideState, wind: Vector3, dt: number, renew: boolean): boolean {
    const { data, motion, random } = this;
    const at = i * STRIDE;
    const m = i * MOTION;
    const dx = data[at] - eye.x;
    const dz = data[at + 2] - eye.z;
    const sin = Math.sin(state.yaw);
    const cos = Math.cos(state.yaw);
    const ahead = -dx * sin - dz * cos;

    if (motion[m + 8] === 0 || ahead < -4 || dx * dx + dz * dz > 48 * 48) {
      data[at + 3] = 0;
      motion[m + 8] = 0;

      if (!renew) return false;

      this.release(i, state);

      return true;
    }

    const wakeX = data[at] - state.position.x;
    const wakeZ = data[at + 2] - state.position.z;
    const close = wakeX * wakeX + wakeZ * wakeZ;

    if (close < 1.9 && state.speed > 6 && state.mode === RideMode.Riding && data[at + 1] < state.position.y + 0.8) {
      const away = (state.speed * 0.09) / Math.sqrt(close + 0.05);
      motion[m] += wakeX * away - sin * state.speed * 0.12;
      motion[m + 1] += state.speed * 0.055;
      motion[m + 2] += wakeZ * away - cos * state.speed * 0.12;
      motion[m + 6] = 0;
      data[at + 1] += 0.01;
      data[at + 10] = 0;
    }

    if (motion[m + 6] > 0) return true;

    motion[m + 7] += dt * (2.6 + motion[m + 8] * 2);
    const flutter = Math.sin(motion[m + 7]);
    const grip = 1 - Math.exp(-2.4 * dt);
    motion[m] += (wind.x * 0.8 + Math.cos(motion[m + 7] * 0.7) * 0.9 - motion[m]) * grip;
    motion[m + 1] += (-1.05 - 0.55 * flutter - motion[m + 1]) * grip;
    motion[m + 2] += (wind.z * 0.8 + Math.sin(motion[m + 7] * 0.6) * 0.9 - motion[m + 2]) * grip;
    data[at] += motion[m] * dt;
    data[at + 1] += motion[m + 1] * dt;
    data[at + 2] += motion[m + 2] * dt;
    this.spin(at, motion[m + 3] * (0.6 + 0.4 * flutter), motion[m + 4], motion[m + 5] * (0.6 - 0.4 * flutter), dt);

    if (motion[m + 1] >= 0 || data[at + 1] > state.position.y + 2) return true;

    const floor = this.course.groundHeight(data[at], data[at + 2], state.s + ahead);

    if (data[at + 1] > floor + 0.012) return true;

    const turn = random.next() * Math.PI;
    data[at + 1] = floor + 0.012;
    data[at + 4] = random.range(-0.09, 0.09);
    data[at + 5] = Math.sin(turn);
    data[at + 6] = random.range(-0.09, 0.09);
    data[at + 7] = Math.cos(turn);
    data[at + 10] = 1;
    motion[m] = 0;
    motion[m + 1] = 0;
    motion[m + 2] = 0;
    motion[m + 6] = 1;

    return true;
  }

  private spin(at: number, wx: number, wy: number, wz: number, dt: number): void {
    const q = this.data;
    const x = q[at + 4];
    const y = q[at + 5];
    const z = q[at + 6];
    const w = q[at + 7];
    const h = dt * 0.5;
    const nx = x + h * (wx * w + wy * z - wz * y);
    const ny = y + h * (wy * w + wz * x - wx * z);
    const nz = z + h * (wz * w + wx * y - wy * x);
    const nw = w - h * (wx * x + wy * y + wz * z);
    const scale = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz + nw * nw);
    q[at + 4] = nx * scale;
    q[at + 5] = ny * scale;
    q[at + 6] = nz * scale;
    q[at + 7] = nw * scale;
  }

  private release(i: number, state: RideState): void {
    const { random, data, motion, frame } = this;
    const at = i * STRIDE;
    const m = i * MOTION;
    const s = Math.max(0, state.s + random.range(6, 44));
    const d = random.range(-9, 9);
    this.course.frameAt(s, frame);
    data[at] = frame.x - Math.cos(frame.yaw) * d;
    data[at + 1] = frame.y + random.range(1.2, 8.5);
    data[at + 2] = frame.z + Math.sin(frame.yaw) * d;
    data[at + 3] = random.range(0.023, 0.046);
    data[at + 4] = random.range(-1, 1);
    data[at + 5] = random.range(-1, 1);
    data[at + 6] = random.range(-1, 1);
    data[at + 7] = 1;
    data[at + 8] = random.next();
    data[at + 9] = random.next() ** 2;
    data[at + 10] = 0;
    motion[m] = 0;
    motion[m + 1] = -0.8;
    motion[m + 2] = 0;
    motion[m + 3] = random.range(-7, 7);
    motion[m + 4] = random.range(-3, 3);
    motion[m + 5] = random.range(-7, 7);
    motion[m + 6] = 0;
    motion[m + 7] = random.next() * 20;
    motion[m + 8] = 0.2 + random.next();
    this.spin(at, 0, 0, 0, 0);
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
    this.motion.fill(0);
    this.count = 0;
  }

  dispose(): void {
    this.geometry.dispose();
    (this.flying.material as ShaderMaterial).dispose();
    (this.resting.material as ShaderMaterial).dispose();
  }
}
