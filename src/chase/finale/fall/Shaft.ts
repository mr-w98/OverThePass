import { BufferAttribute, BufferGeometry, CustomBlending, Mesh, NormalBlending, type Object3D, OneFactor, PerspectiveCamera, Quaternion, ShaderMaterial, Vector3, Vector4, ZeroFactor } from 'three';
import { atmosphere, frameIndex } from '../../../render/atmosphere';
import type { Joint, Skeleton } from '../../creature/Skeleton';
import type { Stage } from './Stage';

const SLICES = 26;
const OCCLUDERS = 18;
const NEAREST = 0.55;

const OCCLUSION = /* glsl */ `
uniform vec4 uBlockA[${OCCLUDERS}];
uniform vec3 uBlockB[${OCCLUDERS}];
uniform int uBlocks;
uniform vec3 uLamp;

float unblocked(vec3 p, float soft) {
  vec3 d1 = uLamp - p;
  float a = dot(d1, d1);
  float open = 1.0;

  for (int i = 0; i < ${OCCLUDERS}; i++) {
    if (i >= uBlocks) break;

    vec3 from = uBlockA[i].xyz;
    vec3 d2 = uBlockB[i] - from;
    vec3 r = p - from;
    float e = dot(d2, d2);
    float f = dot(d2, r);
    float c = dot(d1, r);
    float b = dot(d1, d2);
    float base = a * e - b * b;
    float s = base > 1e-6 ? clamp((b * f - c * e) / base, 0.0, 1.0) : 0.0;
    float t = clamp((b * s + f) / max(e, 1e-6), 0.0, 1.0);
    s = clamp((b * t - c) / a, 0.0, 1.0);
    float near = length(r + d1 * s - d2 * t);
    float wide = uBlockA[i].w;
    float blur = wide * 0.25 + soft * (1.0 - s);
    open = min(open, smoothstep(wide - blur, wide + blur, near));
    if (open < 0.01) break;
  }

  return open;
}
`;

const BEAM = /* glsl */ `
uniform vec3 uAim;
uniform vec3 uAside;
uniform vec3 uRise;
uniform float uPower;

float beamAt(vec3 p) {
  vec3 away = p - uLamp;
  float range = max(length(away), 0.05);
  vec3 way = away / range;
  float ahead = dot(way, uAim);
  float across = dot(way, uAside) / max(ahead, 0.05);
  float lift = dot(way, uRise) / max(ahead, 0.05);
  float cone = smoothstep(-0.05, 0.35, ahead) * exp(-across * across * 1.7 - lift * lift * 3.2);
  float core = smoothstep(0.55, 1.0, ahead) * exp(-across * across * 9.0 - lift * lift * 16.0);

  return (0.3 * cone + 1.6 * core + 0.06) / (0.07 + range * range * 0.42);
}
`;

const SHAFT_VERTEX = /* glsl */ `
attribute float slice;
uniform vec2 uSpread;
uniform vec2 uSpan;
varying vec3 vSpot;
varying float vStep;

void main() {
  float share = slice / ${(SLICES - 1).toFixed(1)};
  float away = mix(uSpan.x, uSpan.y, share);
  vStep = (uSpan.y - uSpan.x) / ${SLICES.toFixed(1)};
  vec4 view = vec4(position.xy * uSpread * away, -away, 1.0);
  vSpot = (inverse(viewMatrix) * view).xyz;
  gl_Position = projectionMatrix * view;
}
`;

const SHAFT_FRAGMENT = /* glsl */ `
uniform sampler2D uNoise;
uniform float uTime;
uniform float uFrame;
uniform float uFloor;
varying vec3 vSpot;
varying float vStep;
${OCCLUSION}
${BEAM}

void main() {
  vec3 ray = normalize(vSpot - cameraPosition);
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * mod(uFrame, 32.0), vec2(0.06711056, 0.00583715))));
  vec3 p = vSpot + ray * (grain - 0.5) * vStep;
  float light = beamAt(p) * uPower;
  if (light < 0.0004 || p.y < uFloor - 0.4) discard;

  vec3 way = normalize(p - uLamp);
  float facing = dot(way, normalize(cameraPosition - p));
  float g = 0.62;
  float phase = 0.35 + (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * facing, 1.5) * 0.42;
  vec2 drift = p.xz * 0.11 + vec2(p.y * 0.13, -p.y * 0.17) + uTime * vec2(0.021, -0.034);
  float bank = textureLod(uNoise, drift, 0.0).r;
  float wisp = textureLod(uNoise, p.xz * 0.37 + p.y * vec2(0.41, 0.23) + uTime * vec2(-0.05, 0.03), 0.0).g;
  float thick = 0.35 + 1.5 * smoothstep(0.3, 0.8, bank * 0.6 + wisp * 0.4);
  thick *= 1.0 + 0.9 * exp(-max(p.y - uFloor, 0.0) * 1.6);
  vec2 column = floor(p.xz * vec2(31.0, 31.0));
  float seed = fract(sin(dot(column, vec2(12.9898, 78.233))) * 43758.5453);
  float drop = fract(p.y * 0.9 + uTime * (7.4 + seed * 2.0) + seed * 9.0);
  float streak = step(0.93, seed) * smoothstep(0.0, 0.04, drop) * smoothstep(0.26, 0.05, drop) * 3.4;
  float open = unblocked(p, 0.045);
  float lit = light * phase * (thick * 0.021 + streak * 0.05) * vStep * open;
  gl_FragColor = vec4(vec3(0.9, 0.965, 1.0) * lit, 0.0);
}
`;

const SHADE_VERTEX = /* glsl */ `
varying vec3 vSpot;

void main() {
  vec4 spot = modelMatrix * vec4(position, 1.0);
  vSpot = spot.xyz;
  gl_Position = projectionMatrix * viewMatrix * spot;
}
`;

const SHADE_FRAGMENT = /* glsl */ `
varying vec3 vSpot;
uniform float uDepth;
${OCCLUSION}
${BEAM}

void main() {
  float light = beamAt(vSpot) * uPower;
  float dark = 1.0 - unblocked(vSpot, 0.06);
  float away = length(vSpot - uLamp);
  float shown = dark * uDepth * smoothstep(0.0, 0.12, light) * (1.0 - smoothstep(9.0, 17.0, away));
  gl_FragColor = vec4(vec3(0.0), shown);
}
`;

interface Block {
  readonly from: Joint;
  readonly to: Joint;
  readonly radius: number;
  readonly along: number;
}

const BLOCKS: readonly (readonly [string, string, number, number])[] = [
  ['pelvis', 'spine2', 0.115, 1],
  ['spine2', 'chest', 0.125, 1],
  ['chest', 'neck1', 0.12, 0.7],
  ['neck1', 'neck2', 0.052, 1],
  ['neck2', 'head', 0.052, 1],
  ['head', 'hair2', 0.088, 0.75],
  ['upperL', 'upperR', 0.062, 1],
  ['upperL', 'foreL', 0.036, 1],
  ['foreL', 'handL', 0.028, 1],
  ['upperR', 'foreR', 0.036, 1],
  ['foreR', 'handR', 0.028, 1],
  ['handR', 'middle2R', 0.036, 1],
  ['thighL', 'shinL', 0.066, 1],
  ['shinL', 'footL', 0.042, 1],
  ['thighR', 'shinR', 0.066, 1],
  ['shinR', 'footR', 0.042, 1],
];

const slices = (): BufferGeometry => {
  const geometry = new BufferGeometry();
  const spots = new Float32Array(SLICES * 12);
  const order = new Float32Array(SLICES * 4);
  const index: number[] = [];

  for (let i = 0; i < SLICES; i++) {
    const far = SLICES - 1 - i;
    spots.set([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], i * 12);
    order.fill(far, i * 4, i * 4 + 4);
    index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  }

  geometry.setAttribute('position', new BufferAttribute(spots, 3));
  geometry.setAttribute('slice', new BufferAttribute(order, 1));
  geometry.setIndex(index);

  return geometry;
};

const ALONG = 44;
const ACROSS = 26;
const CELL = 0.36;

const sheet = (): BufferGeometry => {
  const geometry = new BufferGeometry();
  const index: number[] = [];

  for (let i = 0; i < ALONG; i++) {
    for (let k = 0; k < ACROSS; k++) {
      const a = i * (ACROSS + 1) + k;
      index.push(a, a + 1, a + ACROSS + 1, a + 1, a + ACROSS + 2, a + ACROSS + 1);
    }
  }

  geometry.setAttribute('position', new BufferAttribute(new Float32Array((ALONG + 1) * (ACROSS + 1) * 3), 3));
  geometry.setIndex(index);

  return geometry;
};

const spot = new Vector3();
const turn = new Quaternion();

export class Shaft {
  readonly shaft: Mesh;
  readonly shade: Mesh;

  private readonly blocks: readonly Block[];
  private readonly shared = {
    uBlockA: { value: Array.from({ length: OCCLUDERS }, () => new Vector4()) },
    uBlockB: { value: Array.from({ length: OCCLUDERS }, () => new Vector3()) },
    uBlocks: { value: 0 },
    uLamp: { value: new Vector3() },
    uAim: { value: new Vector3(0, 0, 1) },
    uAside: { value: new Vector3(1, 0, 0) },
    uRise: { value: new Vector3(0, 1, 0) },
    uPower: { value: 0 },
  };
  private readonly spread = { value: [1, 1] };
  private readonly span = { value: [NEAREST, 11] };
  private readonly floor = { value: 0 };
  private readonly depth = { value: 0.9 };

  constructor(skeleton: Skeleton) {
    this.blocks = BLOCKS.map(([from, to, radius, along]) => ({ from: skeleton.joint(from), to: skeleton.joint(to), radius, along }));
    this.shaft = new Mesh(
      slices(),
      new ShaderMaterial({
        uniforms: { ...this.shared, uNoise: atmosphere.uNoise, uTime: atmosphere.uTime, uFrame: frameIndex, uSpread: this.spread, uSpan: this.span, uFloor: this.floor },
        vertexShader: SHAFT_VERTEX,
        fragmentShader: SHAFT_FRAGMENT,
        blending: CustomBlending,
        blendSrc: OneFactor,
        blendDst: OneFactor,
        blendSrcAlpha: ZeroFactor,
        blendDstAlpha: OneFactor,
        depthWrite: false,
        transparent: true,
      }),
    );
    this.shaft.renderOrder = 60;
    this.shade = new Mesh(
      sheet(),
      new ShaderMaterial({
        uniforms: { ...this.shared, uDepth: this.depth },
        vertexShader: SHADE_VERTEX,
        fragmentShader: SHADE_FRAGMENT,
        blending: NormalBlending,
        depthWrite: false,
        transparent: true,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -4,
      }),
    );
    this.shade.renderOrder = 8;

    for (const mesh of [this.shaft, this.shade]) {
      mesh.frustumCulled = false;
      mesh.name = 'finale-shaft';
    }
  }

  get bodies(): Object3D[] {
    return [this.shaft, this.shade];
  }

  lay(stage: Stage): void {
    const spots = this.shade.geometry.getAttribute('position') as BufferAttribute;
    const { origin } = stage;
    this.shade.position.copy(origin);
    this.shade.updateMatrixWorld(true);

    for (let i = 0; i <= ALONG; i++) {
      for (let k = 0; k <= ACROSS; k++) {
        stage.at(stage.wreckAlong + 0.4 - i * CELL, (k - ACROSS / 2) * CELL, 0.012, spot).sub(origin);
        spots.setXYZ(i * (ACROSS + 1) + k, spot.x, spot.y, spot.z);
      }
    }

    spots.needsUpdate = true;
    this.floor.value = origin.y;
  }

  show(home: Object3D | null): void {
    for (const mesh of [this.shaft, this.shade]) {
      if (home) home.add(mesh);
      else mesh.removeFromParent();
    }
  }

  update(root: Object3D, lamp: Vector3, aim: Vector3, aside: Vector3, rise: Vector3, power: number, camera: PerspectiveCamera): void {
    const { shared, blocks } = this;
    shared.uLamp.value.copy(lamp);
    shared.uAim.value.copy(aim);
    shared.uAside.value.copy(aside);
    shared.uRise.value.copy(rise);
    shared.uPower.value = power;
    this.shaft.visible = power > 0.002;
    this.shade.visible = this.shaft.visible;
    const tangent = Math.tan((camera.fov * Math.PI) / 360);
    this.spread.value = [tangent * camera.aspect * 1.02, tangent * 1.02];
    this.span.value = [NEAREST, camera.position.distanceTo(lamp) + 3.4];
    turn.copy(root.quaternion);

    blocks.forEach(({ from, to, radius, along }, i) => {
      const a = shared.uBlockA.value[i];
      spot.copy(from.point).applyMatrix4(root.matrixWorld);
      a.set(spot.x, spot.y, spot.z, radius);
      shared.uBlockB.value[i].copy(to.point).applyMatrix4(root.matrixWorld).lerp(spot, 1 - along);
    });
    shared.uBlocks.value = root.visible ? blocks.length : 0;
  }

  shift(by: Vector3): void {
    this.shade.position.add(by);
    this.shade.updateMatrixWorld(true);
  }

  dispose(): void {
    for (const mesh of [this.shaft, this.shade]) {
      mesh.geometry.dispose();
      (mesh.material as ShaderMaterial).dispose();
    }
  }
}
