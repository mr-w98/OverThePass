import { BufferAttribute, GLSL3, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, NormalBlending, type PerspectiveCamera, ShaderMaterial, Vector2, Vector3 } from 'three';
import { Random } from '../core/math';
import { underChase } from '../render/atmosphere';
import { FX_FUNCTIONS, FX_PARS, type FxUniforms } from './fxShared';
import type { ShelterRoof } from './shelterRoof';

const SIZES = 3;

const VERTEX = /* glsl */ `
in vec4 aSeed;
in vec4 aTrait;
out vec2 vShape;
out vec4 vColor;
uniform vec3 uBox;
uniform vec3 uOrigins[SIZES];
uniform vec3 uFalls[SIZES];
uniform vec2 uRadii[SIZES];
uniform vec3 uCenter;
uniform vec3 uRoofCenter;
uniform vec2 uRoofTangent;
uniform vec2 uRoofHalf;
uniform float uDensity;
uniform float uPatchy;
uniform float uOpacity;
uniform vec2 uNearFade;
uniform float uGloom;
#ifdef HAUNTED
uniform vec4 uBolt;
#endif
${FX_PARS}
${FX_FUNCTIONS}

const float SHUTTER = 0.0152;
const float APERTURE = 0.0021;
const float FOCUS = 0.11;

vec2 roofPlace(vec2 q) {
  return vec2(abs(dot(q, uRoofTangent)), abs(dot(q, vec2(uRoofTangent.y, -uRoofTangent.x))));
}

bool underRoof(vec3 p, vec3 fall) {
  float drop = uRoofCenter.y - p.y;

  if (drop < 0.0 || drop > 1000.0) return false;

  vec2 place = roofPlace(p.xz - fall.xz * (drop / max(1.0, -fall.y)) - uRoofCenter.xz);

  return place.x < uRoofHalf.x && place.y < uRoofHalf.y;
}

vec3 roofGlow(vec3 p) {
  float drop = uRoofCenter.y - p.y;

  if (drop > 1000.0) return vec3(0.0);

  vec2 out2 = max(roofPlace(p.xz - uRoofCenter.xz) - uRoofHalf * 0.8, 0.0);
  float away = dot(out2, out2) + max(0.0, -drop) * max(0.0, -drop) * 4.0;

  return vec3(1.0, 0.66, 0.38) * (0.2 * uStorm / (1.0 + away * 0.9));
}

void main() {
  vShape = vec2(position.x, position.y * 2.0 - 1.0);
  vColor = vec4(0.0);
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);

  int kind = int(aTrait.x);
  vec3 fall = uFalls[kind];
  vec3 local = mod(aSeed.xyz * uBox + uOrigins[kind], uBox) - uBox * 0.5;
  vec3 middle = uCenter + local;
  vec2 ground = middle.xz + cameraPosition.xz - uFogDrift * 0.92;
  float sheet = textureLod(uNoise, ground * (11.0 / 1024.0), 0.0).r * 0.7 + textureLod(uNoise, ground * (37.0 / 1024.0) + 0.4, 0.0).g * 0.3;
  float present = uDensity * mix(1.0 - uPatchy, 1.0 + uPatchy * 0.7, smoothstep(0.28, 0.7, sheet)) * (1.0 + 0.3 * uGust);
  float shown = smoothstep(0.0, 0.08, present - aSeed.w);

  if (shown <= 0.0 || underRoof(middle, fall)) return;

  vec3 streak = (fall * (0.92 + 0.16 * aTrait.w) + (aTrait.yzw - 0.5) * vec3(0.9, 0.0, 0.9) - uEyeVelocity) * SHUTTER;
  mat3 rotation = mat3(viewMatrix);
  vec3 head = rotation * (middle + streak * 0.5);
  vec3 tail = rotation * (middle - streak * 0.5);
  float near = 0.09;

  if (head.z > -near && tail.z > -near) return;
  if (head.z > -near) head = mix(tail, head, (tail.z + near) / (tail.z - head.z));
  if (tail.z > -near) tail = mix(head, tail, (head.z + near) / (head.z - tail.z));

  vec4 clipHead = projectionMatrix * vec4(head, 1.0);
  vec4 clipTail = projectionMatrix * vec4(tail, 1.0);
  vec2 along = (clipHead.xy / clipHead.w - clipTail.xy / clipTail.w) * uViewport * 0.5;
  float lengthPixels = length(along);
  vec2 direction = lengthPixels > 0.01 ? along / lengthPixels : vec2(0.0, 1.0);
  vec2 side = vec2(direction.y, -direction.x);

  bool atHead = position.y > 0.5;
  vec4 clip = atHead ? clipHead : clipTail;
  float focal = projectionMatrix[1][1] * uViewport.y * 0.5;
  float radius = mix(uRadii[kind].x, uRadii[kind].y, aTrait.y * aTrait.y);
  float truePixels = radius * focal / clip.w;
  float blurPixels = APERTURE * 0.5 * focal * max(0.0, 1.0 / clip.w - FOCUS);
  float halfWidth = max(truePixels + blurPixels, 0.78);
  float coverage = pow(clamp(truePixels / halfWidth, 0.0, 1.0), 0.82);

  vec2 offset = side * position.x * halfWidth + direction * (atHead ? 1.0 : -1.0) * halfWidth * 0.6;
  gl_Position = vec4(clip.xy + offset * 2.0 / uViewport * clip.w, clip.z, clip.w);

  vec3 world = middle + cameraPosition;
  vec3 edge = 1.0 - smoothstep(vec3(0.3), vec3(0.5), abs(local) / uBox);
  float range = length(middle);
  float fade = edge.x * edge.y * edge.z * smoothstep(uNearFade.x, uNearFade.y, range) * exp(-range * uFogDensity * 1.2);

  vec2 spot = clipHead.xy / clipHead.w;
  vec3 around = textureLod(uSoft, clamp(vec2(spot.x, -spot.y) * 0.4 + 0.5, vec2(0.05), vec2(0.95)), 5.0).rgb;
  vec3 above = skyLight(middle, 0.4);
  vec3 light = above * 0.66 + around * 0.3;
  float toward = max(dot(middle / range, uSunDirection), 0.0);
  light += uSunColor * (0.03 + 0.24 * pow(toward, 5.0)) * (1.0 - 0.8 * uCanopy);

  vec3 lamp = headlightAt(world) * (mix(0.1, 0.24, uStorm) * (1.0 + 0.9 * uGloom)) + roofGlow(middle);
#ifdef HAUNTED
  lamp += headlightAt(world) * 0.22 + vec3(0.79, 0.9, 1.1) * (uBolt.w * 0.045);
#endif
  float thin = sqrt(min(1.0, 2.0 * radius / max(length(streak), 1e-3)));
  float bright = (0.36 + 1.25 * aTrait.z * aTrait.z * aTrait.z) * mix(0.8, 1.25, uStorm);
  float strength = uOpacity * thin * bright * coverage * (1.0 + min(dot(lamp, vec3(0.33)), 1.4));
  vColor = vec4(light + lamp, strength * fade * shown);
}
`;

const FRAGMENT = /* glsl */ `
in vec2 vShape;
in vec4 vColor;
out vec4 outColor;

void main() {
  float across = 1.0 - vShape.x * vShape.x;
  float ends = 1.0 - vShape.y * vShape.y;
  float alpha = min(vColor.a * across * ends, 0.8);
  outColor = vec4(vColor.rgb * alpha, alpha);
}
`;

export interface DropSize {
  share: number;
  speed: number;
  radius: [number, number];
}

export interface RainShell {
  capacity: number;
  box: [number, number, number];
  lead: number;
  sizes: readonly DropSize[];
  opacity: number;
  patchy: number;
  nearFade: [number, number];
}

const wrap = (value: number, size: number): number => {
  return ((value % size) + size) % size;
};

export class RainShellMesh {
  readonly mesh: Mesh;
  private readonly uniforms;
  private readonly geometry = new InstancedBufferGeometry();
  private readonly offsets = Array.from({ length: SIZES }, () => new Vector3());
  private readonly forward = new Vector3();
  private readonly box: Vector3;

  constructor(
    private readonly shell: RainShell,
    seed: number,
    private readonly roof: ShelterRoof,
    shared: FxUniforms,
    order: number,
  ) {
    const { geometry } = this;
    geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0]), 3));
    geometry.setIndex([0, 1, 2, 2, 1, 3]);
    geometry.instanceCount = shell.capacity;
    this.scatter(seed);

    this.box = new Vector3(...shell.box);
    this.uniforms = {
      ...shared,
      uBox: { value: this.box },
      uOrigins: { value: this.offsets.map(() => new Vector3()) },
      uFalls: { value: this.offsets.map(() => new Vector3(0, -1, 0)) },
      uRadii: { value: shell.sizes.map((size) => new Vector2(...size.radius)) },
      uCenter: { value: new Vector3() },
      uRoofCenter: { value: new Vector3() },
      uRoofTangent: { value: roof.tangent },
      uRoofHalf: { value: roof.half },
      uDensity: { value: 0 },
      uPatchy: { value: shell.patchy },
      uOpacity: { value: shell.opacity },
      uNearFade: { value: new Vector2(...shell.nearFade) },
    };

    const material = new ShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      defines: { SIZES },
      uniforms: this.uniforms,
      transparent: true,
      premultipliedAlpha: true,
      depthWrite: false,
      blending: NormalBlending,
    });

    underChase(material);
    this.mesh = new Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
    this.mesh.matrixAutoUpdate = false;
  }

  private scatter(seed: number): void {
    const { capacity, sizes } = this.shell;
    const random = new Random(seed);
    const seeds = new Float32Array(capacity * 4);
    const traits = new Float32Array(capacity * 4);

    for (let i = 0; i < capacity; i++) {
      let pick = random.next();
      let kind = 0;

      while (kind < SIZES - 1 && pick >= sizes[kind].share) {
        pick -= sizes[kind].share;
        kind++;
      }

      seeds.set([random.next(), random.next(), random.next(), random.next()], i * 4);
      traits.set([kind, random.next(), random.next(), random.next()], i * 4);
    }

    this.geometry.setAttribute('aSeed', new InstancedBufferAttribute(seeds, 4));
    this.geometry.setAttribute('aTrait', new InstancedBufferAttribute(traits, 4));
  }

  setShare(share: number): void {
    this.geometry.instanceCount = Math.round(this.shell.capacity * share);
    this.uniforms.uOpacity.value = this.shell.opacity * (1.45 - 0.45 * share);
  }

  update(camera: PerspectiveCamera, wind: Vector3, density: number, dt: number): void {
    this.mesh.visible = density > 0.015;

    const { offsets, forward, box, uniforms, shell } = this;

    offsets.forEach((offset, i) => {
      const fall = uniforms.uFalls.value[i];
      fall.set(wind.x, -shell.sizes[i].speed, wind.z);
      offset.addScaledVector(fall, dt);
      offset.set(offset.x % box.x, offset.y % box.y, offset.z % box.z);
    });

    if (!this.mesh.visible) return;

    const center = uniforms.uCenter.value;
    camera.getWorldDirection(forward);
    center.copy(forward).multiplyScalar(shell.lead);
    center.y *= 0.4;

    offsets.forEach((offset, i) => {
      uniforms.uOrigins.value[i].set(
        wrap(offset.x - wrap(camera.position.x, box.x) - center.x, box.x),
        wrap(offset.y - wrap(camera.position.y, box.y) - center.y, box.y),
        wrap(offset.z - wrap(camera.position.z, box.z) - center.z, box.z),
      );
    });

    uniforms.uRoofCenter.value.copy(this.roof.center).sub(camera.position);
    uniforms.uDensity.value = density;
  }

  dispose(): void {
    this.geometry.dispose();
    (this.mesh.material as ShaderMaterial).dispose();
  }
}

const RAIN_SIZES: readonly DropSize[] = [
  { share: 0.5, speed: 4.6, radius: [0.00045, 0.0007] },
  { share: 0.34, speed: 6.7, radius: [0.0007, 0.0011] },
  { share: 0.16, speed: 8.4, radius: [0.0011, 0.0018] },
];

const DRIP_SIZES: readonly DropSize[] = [
  { share: 0.4, speed: 5.4, radius: [0.0014, 0.002] },
  { share: 0.35, speed: 6.4, radius: [0.0017, 0.0024] },
  { share: 0.25, speed: 7.3, radius: [0.002, 0.0028] },
];

export const NEAR_RAIN: RainShell = {
  capacity: 5200,
  box: [7, 7, 7],
  lead: 2.9,
  sizes: RAIN_SIZES,
  opacity: 3.1,
  patchy: 0.25,
  nearFade: [0.8, 1.9],
};

export const MIDDLE_RAIN: RainShell = {
  capacity: 17000,
  box: [22, 14, 22],
  lead: 9.4,
  sizes: RAIN_SIZES,
  opacity: 5.2,
  patchy: 0.4,
  nearFade: [2.4, 5.2],
};

export const FAR_RAIN: RainShell = {
  capacity: 15000,
  box: [46, 22, 46],
  lead: 20,
  sizes: RAIN_SIZES,
  opacity: 11,
  patchy: 0.6,
  nearFade: [8, 14],
};

export const CANOPY_DRIPS: RainShell = {
  capacity: 520,
  box: [26, 14, 26],
  lead: 11,
  sizes: DRIP_SIZES,
  opacity: 2.8,
  patchy: 0.5,
  nearFade: [1.6, 3.4],
};

export const COCKPIT_RAIN: RainShell = {
  capacity: 220,
  box: [2, 2, 2],
  lead: 0.85,
  sizes: RAIN_SIZES,
  opacity: 1.5,
  patchy: 0.2,
  nearFade: [0.3, 0.75],
};
