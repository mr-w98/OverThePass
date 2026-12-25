import { AdditiveBlending, GLSL3, type IUniform, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, type Object3D, PlaneGeometry, ShaderMaterial, Vector3 } from 'three';
import { lampUniforms } from '../../render/lamps';

const VERTEX = /* glsl */ `
in float aEye;
out vec2 vSpot;
out float vShown;
uniform vec3 uEyes[2];
uniform vec4 uTail;
uniform float uBehind;
uniform float uGlassGrain;

const float APART = 0.0105;
const float WIDE = 0.0052;

void main() {
  vec3 here = (modelViewMatrix * vec4(uEyes[0], 1.0)).xyz;
  vec3 there = (modelViewMatrix * vec4(uEyes[1], 1.0)).xyz;
  vec3 middle = (here + there) * 0.5;
  float range = max(-middle.z, 0.5);
  vec2 axis = there.xy - here.xy;
  float real = length(axis);
  axis = real > 0.004 ? axis / real : vec2(0.0, 1.0);
  float gap = max(real, max(APART, uGlassGrain * 2.3) * range) * 0.5;
  float size = max(0.011, max(WIDE, uGlassGrain * 1.15) * range);
  vec3 place = middle + vec3(axis * gap * aEye + position.xy * size * 2.0, 0.09);
  vSpot = position.xy * 2.0;
  float stop = smoothstep(0.3, 1.6, uTail.w);
  float shine = max(stop * (1.0 - smoothstep(30.0, 34.0, range)), 0.34 * (1.0 - smoothstep(20.0, 31.0, range)));
  vShown = uBehind * shine * smoothstep(5.5, 9.0, range) * mix(1.0, 0.72, smoothstep(12.0, 32.0, range));
  gl_Position = vShown > 0.001 && middle.z < 0.0 ? projectionMatrix * vec4(place, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}
`;

const FRAGMENT = /* glsl */ `
in vec2 vSpot;
in float vShown;
out vec4 outColor;

void main() {
  float away = dot(vSpot, vSpot);
  if (away > 1.0) discard;

  float core = exp(-away * 5.5);
  outColor = vec4((vec3(0.9, 0.24, 0.13) * core + vec3(0.05, 0.002, 0.0007) * (1.0 - away)) * vShown, 1.0);
}
`;

export class EyeShine {
  readonly mesh: Mesh;
  private readonly eyes: IUniform<Vector3[]> = { value: [new Vector3(), new Vector3()] };

  constructor() {
    const quad = new PlaneGeometry(1, 1);
    const geometry = new InstancedBufferGeometry();
    geometry.index = quad.index;
    geometry.setAttribute('position', quad.getAttribute('position'));
    geometry.setAttribute('aEye', new InstancedBufferAttribute(new Float32Array([-1, 1]), 1));
    geometry.instanceCount = 2;
    const material = new ShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: { uEyes: this.eyes, uTail: lampUniforms.uTail, uBehind: lampUniforms.uBehind, uGlassGrain: lampUniforms.uGlassGrain },
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
    });
    this.mesh = new Mesh(geometry, material);
    this.mesh.name = 'eye-shine';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 12;
  }

  wear(root: Object3D, left: Vector3, right: Vector3): void {
    this.eyes.value = [left, right];
    root.add(this.mesh);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as ShaderMaterial).dispose();
  }
}
