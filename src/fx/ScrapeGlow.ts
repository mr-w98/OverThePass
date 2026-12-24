import { AdditiveBlending, BufferAttribute, DoubleSide, GLSL3, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial, Vector4 } from 'three';
import { damp } from '../core/math';
import { FX_PARS, type FxUniforms } from './fxShared';

const LIGHTS = 2;
const REACH = 2.4;

const VERTEX = /* glsl */ `
in float aIndex;
out vec2 vShape;
flat out vec4 vLight;
flat out vec2 vScale;
uniform vec4 uLights[LIGHTS];
${FX_PARS}

void main() {
  vec4 light = uLights[int(aIndex)];
  vec4 view = viewMatrix * vec4(light.xyz, 1.0);
  float flicker = 0.84 + 0.16 * sin(uClock * 47.0) * sin(uClock * 31.0 + 1.3);
  float power = light.w * flicker * exp(-length(view.xyz) * uFogDensity);
  vShape = position.xy;
  vLight = vec4(view.xyz, power);
  vScale = vec2(projectionMatrix[0][0], projectionMatrix[1][1]);
  view.xy += position.xy * REACH * 1.15;
  view.z = min(view.z + REACH, -0.2);
  gl_Position = power > 0.004 && vLight.z < 0.0 ? projectionMatrix * view : vec4(2.0, 2.0, 2.0, 1.0);
}
`;

const FRAGMENT = /* glsl */ `
flat in vec4 vLight;
flat in vec2 vScale;
in vec2 vShape;
out vec4 outColor;
uniform sampler2D uSoft;
uniform vec2 uViewport;

void main() {
  vec2 screen = gl_FragCoord.xy / uViewport;
  vec4 scene = textureLod(uSoft, screen, 0.0);
  vec3 ray = vec3((screen * 2.0 - 1.0) / vScale, -1.0);
  vec3 away = ray * scene.a - vLight.xyz;
  float range = dot(away, away);
  float window = max(0.0, 1.0 - range / (REACH * REACH));
  vec3 bounce = (scene.rgb + 0.015) * (0.42 * window * window / (range + 0.05));

  vec3 across = ray * max(0.0, dot(vLight.xyz, ray) / dot(ray, ray)) - vLight.xyz;
  float core = exp(-dot(across, across) * 95.0) * smoothstep(-0.25, 0.1, scene.a + vLight.z);
  outColor = vec4(vec3(1.0, 0.56, 0.22) * (bounce + core * 0.7) * vLight.w, 0.0);
}
`;

export class ScrapeGlow {
  readonly mesh: Mesh;
  private readonly lights = Array.from({ length: LIGHTS }, () => new Vector4());
  private readonly wanted = new Float32Array(LIGHTS);

  constructor(shared: FxUniforms) {
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), 3));
    geometry.setIndex([0, 1, 2, 2, 1, 3]);
    geometry.setAttribute('aIndex', new InstancedBufferAttribute(new Float32Array([0, 1]), 1));
    geometry.instanceCount = LIGHTS;
    const material = new ShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      defines: { LIGHTS, REACH: REACH.toFixed(2) },
      uniforms: { ...shared, uLights: { value: this.lights } },
      transparent: true,
      premultipliedAlpha: true,
      depthWrite: false,
      depthTest: false,
      side: DoubleSide,
      forceSinglePass: true,
      blending: AdditiveBlending,
    });
    this.mesh = new Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = 37;
    this.mesh.visible = false;
  }

  ignite(index: number, x: number, y: number, z: number, power: number): void {
    this.lights[index].set(x, y + 0.04, z, this.lights[index].w);
    this.wanted[index] = power;
  }

  update(dt: number): void {
    let lit = false;

    for (let i = 0; i < LIGHTS; i++) {
      const light = this.lights[i];
      light.w = damp(light.w, this.wanted[i], this.wanted[i] > light.w ? 30 : 11, dt);
      if (dt > 0) this.wanted[i] = 0;
      lit ||= light.w > 0.004;
    }

    this.mesh.visible = lit;
  }

  shift(dx: number, dy: number, dz: number): void {
    for (const light of this.lights) {
      light.x += dx;
      light.y += dy;
      light.z += dz;
    }
  }

  clear(): void {
    for (const light of this.lights) {
      light.w = 0;
    }

    this.mesh.visible = false;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as ShaderMaterial).dispose();
  }
}
