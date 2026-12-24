import { BufferAttribute, DynamicDrawUsage, GLSL3, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, NormalBlending, ShaderMaterial, Vector2 } from 'three';
import { ATMOSPHERE_FUNCTIONS, ATMOSPHERE_PARS, atmosphere } from '../render/atmosphere';

const VERTEX = /* glsl */ `
in vec4 aPlace;
in vec4 aLife;
out vec2 vShape;
out vec4 vLook;
out vec3 vColor;
uniform float uClock;
uniform vec2 uViewport;
${ATMOSPHERE_PARS}
${ATMOSPHERE_FUNCTIONS}

void main() {
  vShape = position.xy;
  vLook = vec4(0.0);
  vColor = vec3(0.0);
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);

  float age = (uClock - aLife.x) / max(aLife.y, 1e-3);

  if (age < 0.0 || age >= 1.0 || aLife.y <= 0.0) return;

  vec4 view = modelViewMatrix * vec4(aPlace.xyz, 1.0);

  if (view.z > -0.12) return;

  vec4 clip = projectionMatrix * view;
  float focal = projectionMatrix[1][1] * uViewport.y * 0.5;
  float truePixels = aPlace.w * focal / clip.w;
  float shown = max(truePixels, 1.7);
  float compensation = truePixels / shown;
  compensation *= compensation;

  vec2 offset = vec2(position.x, position.y * 0.82 + 0.5) * shown;
  gl_Position = vec4(clip.xy + offset * 2.0 / uViewport * clip.w, clip.z - 0.0004 * clip.w, clip.w);

  float range = -view.z;
  float detail = smoothstep(4.0, 11.0, truePixels);
  vLook = vec4(age, detail, aLife.w, aLife.z * compensation * exp(-range * uFogDensity));
  vColor = stormHaze(vec3(0.3, 0.15, -0.94)) * mix(1.02, 0.86, uCanopy);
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
  float shape = exp(-dot2(body) * 1.7) * (1.0 - age) * 0.75;

  for (int i = 0; i < 4; i++) {
    float turn = fract(seed * (7.1 + float(i) * 3.7)) * 6.2832;
    float lift = 0.5 + 0.7 * fract(seed * (13.3 + float(i) * 5.1));
    vec2 center = vec2(cos(turn) * spread * 0.78, sin(turn) * spread * 0.4 * vLook.y + lift * 3.4 * age * (1.0 - age));
    shape += (1.0 - smoothstep(0.0, 0.026, dot2(p - center))) * 0.55 * vLook.y;
  }

  outColor = vec4(vColor, clamp(shape * vLook.w, 0.0, 0.9));
}
`;

export class SplashMesh {
  readonly mesh: Mesh;

  private readonly place: InstancedBufferAttribute;
  private readonly life: InstancedBufferAttribute;
  private readonly uniforms;
  private cursor = 0;
  private dirty = false;

  constructor(readonly capacity: number) {
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), 3));
    geometry.setIndex([0, 1, 2, 2, 1, 3]);
    geometry.instanceCount = capacity;

    this.place = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
    this.life = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
    geometry.setAttribute('aPlace', this.place);
    geometry.setAttribute('aLife', this.life);

    this.uniforms = { ...atmosphere, uClock: { value: 0 }, uViewport: { value: new Vector2(1920, 1080) } };
    const material = new ShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      blending: NormalBlending,
    });

    this.mesh = new Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 36;
  }

  emit(x: number, y: number, z: number, size: number, birth: number, life: number, strength: number, seed: number): void {
    const at = this.cursor * 4;
    this.cursor = (this.cursor + 1) % this.capacity;

    const place = this.place.array;
    place[at] = x;
    place[at + 1] = y;
    place[at + 2] = z;
    place[at + 3] = size;

    const data = this.life.array;
    data[at] = birth;
    data[at + 1] = life;
    data[at + 2] = strength;
    data[at + 3] = seed;
    this.dirty = true;
  }

  update(clock: number, viewport: Vector2): void {
    this.uniforms.uClock.value = clock;
    this.uniforms.uViewport.value.copy(viewport);

    if (this.dirty) {
      this.place.needsUpdate = true;
      this.life.needsUpdate = true;
      this.dirty = false;
    }
  }

  clear(): void {
    this.life.array.fill(0);
    this.dirty = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as ShaderMaterial).dispose();
  }
}
