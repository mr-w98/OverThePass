import { BufferGeometry, DynamicDrawUsage, GLSL3, InterleavedBuffer, InterleavedBufferAttribute, Mesh, NormalBlending, ShaderMaterial } from 'three';
import type { Route } from '../road/route';
import { FX_FUNCTIONS, FX_PARS, type FxUniforms } from './fxShared';

export enum MarkKind {
  Rubber = 0,
  Gouge = 1,
  Mud = 2,
  Smear = 3,
}

export enum MarkTrack {
  FrontTyre = 0,
  RearTyre = 1,
  Bike = 2,
  BikeSecond = 3,
  Rider = 4,
}

const SEGMENTS = 720;
const STRIDE = 8;
const LIFT = 0.007;

const VERTEX = /* glsl */ `
in vec2 aAlong;
in vec3 aLook;
out vec2 vAlong;
out vec3 vPoint;
flat out float vKind;
out float vAlpha;
${FX_PARS}

void main() {
  vAlong = aAlong;
  vKind = aLook.x;
  vPoint = position;
  float age = max(uClock - aLook.z, 0.0);
  vAlpha = aLook.y * exp(-age * mix(0.004, 0.022, uRain));
  gl_Position = vAlpha > 0.004 ? projectionMatrix * viewMatrix * vec4(position, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}
`;

const FRAGMENT = /* glsl */ `
in vec2 vAlong;
in vec3 vPoint;
flat in float vKind;
in float vAlpha;
out vec4 outColor;
${FX_PARS}
${FX_FUNCTIONS}

void main() {
  float edge = 1.0 - smoothstep(0.55, 1.0, abs(vAlong.y));
  float fine = texture(uNoise, vec2(vAlong.y * 0.19 + vKind * 0.23, vAlong.x * 0.021)).b;
  float broad = texture(uNoise, vec2(vAlong.y * 0.07 + 0.4, vAlong.x * 0.055)).r;
  float alpha = vAlpha * edge;
  vec3 tint = vec3(0.012);

  if (vKind < 0.5) {
    float rib = 1.0 - 0.45 * (1.0 - smoothstep(0.03, 0.12, abs(abs(vAlong.y) - 0.36)));
    float grit = smoothstep(0.28, 0.64, texture(uNoise, vec2(vAlong.y * 0.13 + 0.3, vAlong.x * 2.3)).b);
    alpha *= (0.45 + 0.7 * smoothstep(0.3, 0.7, fine)) * rib * mix(0.5, 1.12, grit);
  } else if (vKind < 1.5) {
    float groove = smoothstep(0.54, 0.7, texture(uNoise, vec2(vAlong.y * 0.31, vAlong.x * 0.011)).b) + 0.6 * smoothstep(0.62, 0.78, fine);
    tint = mix(vec3(0.03), vec3(0.3, 0.29, 0.27), clamp(groove, 0.0, 1.0));
    float chatter = texture(uNoise, vec2(vAlong.y * 0.12 + 0.7, vAlong.x * 0.36)).g * 0.6 + texture(uNoise, vec2(vAlong.y * 0.43, vAlong.x * 1.3)).b * 0.4;
    alpha *= clamp(groove * 1.1 + 0.06, 0.0, 1.0) * smoothstep(0.18, 0.5, broad) * (0.12 + 0.88 * smoothstep(0.36, 0.6, chatter));
  } else if (vKind < 2.5) {
    tint = vec3(0.052, 0.04, 0.026) * (0.7 + 0.6 * fine);
    alpha *= smoothstep(0.24, 0.66, broad * 0.6 + fine * 0.4);
  } else {
    tint = vec3(0.03, 0.029, 0.027);
    alpha *= 0.45 * smoothstep(0.2, 0.7, fine);
  }

  if (alpha < 0.004) discard;

  vec3 lit = tint * (uAmbientSky * mix(1.0, 0.6, uCanopy) + uSunColor * max(uSunDirection.y, 0.0));
  outColor = vec4(applyStorm(lit, vPoint) * alpha, alpha);
}
`;

interface Track {
  active: boolean;
  kind: MarkKind;
  x: number;
  z: number;
  headX: number;
  headZ: number;
  leftX: number;
  leftY: number;
  leftZ: number;
  rightX: number;
  rightY: number;
  rightZ: number;
  along: number;
  alpha: number;
}

const createTrack = (): Track => ({ active: false, kind: MarkKind.Rubber, x: 0, z: 0, headX: 0, headZ: 0, leftX: 0, leftY: 0, leftZ: 0, rightX: 0, rightY: 0, rightZ: 0, along: 0, alpha: 0 });

export class SkidMarks {
  readonly mesh: Mesh;
  private readonly geometry = new BufferGeometry();
  private readonly data = new Float32Array(SEGMENTS * 4 * STRIDE);
  private readonly buffer = new InterleavedBuffer(this.data, STRIDE);
  private readonly tracks = [createTrack(), createTrack(), createTrack(), createTrack(), createTrack()];
  private cursor = 0;

  constructor(private readonly course: Route, private readonly shared: FxUniforms) {
    this.buffer.setUsage(DynamicDrawUsage);
    this.geometry.setAttribute('position', new InterleavedBufferAttribute(this.buffer, 3, 0));
    this.geometry.setAttribute('aAlong', new InterleavedBufferAttribute(this.buffer, 2, 3));
    this.geometry.setAttribute('aLook', new InterleavedBufferAttribute(this.buffer, 3, 5));
    const index = new Uint16Array(SEGMENTS * 6);

    for (let i = 0; i < SEGMENTS; i++) {
      const a = i * 4;
      index.set([a, a + 1, a + 2, a + 1, a + 3, a + 2], i * 6);
    }

    this.geometry.setIndex(Array.from(index));

    const material = new ShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: shared,
      transparent: true,
      premultipliedAlpha: true,
      depthWrite: false,
      side: 2,
      forceSinglePass: true,
      blending: NormalBlending,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    });
    this.mesh = new Mesh(this.geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = 3;
    this.mesh.visible = false;
  }

  mark(id: MarkTrack, kind: MarkKind, x: number, z: number, hint: number, width: number, alpha: number): void {
    const track = this.tracks[id];
    const dx = x - track.x;
    const dz = z - track.z;
    const moved = Math.sqrt(dx * dx + dz * dz);

    if (!track.active || track.kind !== kind || moved > 2.2) {
      track.active = true;
      track.kind = kind;
      track.x = x;
      track.z = z;
      track.along = 0;
      track.alpha = 0;

      return;
    }

    if (moved < 0.11) return;

    const headX = dx / moved;
    const headZ = dz / moved;

    if (track.along > 0 && headX * track.headX + headZ * track.headZ < 0.8) {
      track.along = 0;
      track.alpha = 0;
    }

    track.headX = headX;
    track.headZ = headZ;
    const sideX = -headZ * width * 0.5;
    const sideZ = headX * width * 0.5;

    if (track.along === 0) this.edge(track, track.x, track.z, sideX, sideZ, hint);

    const at = this.cursor * 4 * STRIDE;
    this.cursor = (this.cursor + 1) % SEGMENTS;
    this.vertex(at, track.leftX, track.leftY, track.leftZ, track.along, -1, kind, track.alpha);
    this.vertex(at + STRIDE, track.rightX, track.rightY, track.rightZ, track.along, 1, kind, track.alpha);

    this.edge(track, x, z, sideX, sideZ, hint);
    track.x = x;
    track.z = z;
    track.along += moved;
    track.alpha = alpha;
    this.vertex(at + STRIDE * 2, track.leftX, track.leftY, track.leftZ, track.along, -1, kind, alpha);
    this.vertex(at + STRIDE * 3, track.rightX, track.rightY, track.rightZ, track.along, 1, kind, alpha);

    this.buffer.addUpdateRange(at, STRIDE * 4);
    this.buffer.needsUpdate = true;
    this.mesh.visible = true;
  }

  release(id: MarkTrack): void {
    this.tracks[id].active = false;
  }

  private edge(track: Track, x: number, z: number, sideX: number, sideZ: number, hint: number): void {
    track.leftX = x + sideX;
    track.leftZ = z + sideZ;
    track.leftY = this.course.groundHeight(track.leftX, track.leftZ, hint) + LIFT;
    track.rightX = x - sideX;
    track.rightZ = z - sideZ;
    track.rightY = this.course.groundHeight(track.rightX, track.rightZ, hint) + LIFT;
  }

  private vertex(at: number, x: number, y: number, z: number, along: number, across: number, kind: number, alpha: number): void {
    const { data } = this;
    data[at] = x;
    data[at + 1] = y;
    data[at + 2] = z;
    data[at + 3] = along;
    data[at + 4] = across;
    data[at + 5] = kind;
    data[at + 6] = alpha;
    data[at + 7] = this.shared.uClock.value;
  }

  shift(dx: number, dy: number, dz: number): void {
    for (let at = 0; at < this.data.length; at += STRIDE) {
      this.data[at] += dx;
      this.data[at + 1] += dy;
      this.data[at + 2] += dz;
    }

    for (const track of this.tracks) {
      track.x += dx;
      track.z += dz;
      track.leftX += dx;
      track.leftY += dy;
      track.leftZ += dz;
      track.rightX += dx;
      track.rightY += dy;
      track.rightZ += dz;
    }

    this.buffer.addUpdateRange(0, this.data.length);
    this.buffer.needsUpdate = true;
  }

  rebase(seconds: number): void {
    for (let at = 7; at < this.data.length; at += STRIDE) {
      this.data[at] -= seconds;
    }

    this.buffer.addUpdateRange(0, this.data.length);
    this.buffer.needsUpdate = true;
  }

  clear(): void {
    this.data.fill(0);
    this.buffer.addUpdateRange(0, this.data.length);
    this.buffer.needsUpdate = true;
    this.mesh.visible = false;

    for (const track of this.tracks) {
      track.active = false;
    }
  }

  dispose(): void {
    this.geometry.dispose();
    (this.mesh.material as ShaderMaterial).dispose();
  }
}
