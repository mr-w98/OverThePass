import { AdditiveBlending, BackSide, ConeGeometry, Mesh, ShaderMaterial, type Texture, Vector3 } from 'three';
import { Quality } from '../core/types';
import { ATMOSPHERE_PARS, atmosphere } from '../render/atmosphere';

const REACH = 17;
const SPREAD = 0.52;
const STEPS = [5, 7, 10, 16];
const FORWARD = new Vector3(0, 1, 0);

const VERTEX = `
varying vec3 vBeamWorld;
varying vec4 vBeamClip;

void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vBeamWorld = world.xyz;
  vBeamClip = projectionMatrix * viewMatrix * world;
  gl_Position = vBeamClip;
}`;

const FRAGMENT = `
varying vec3 vBeamWorld;
varying vec4 vBeamClip;
uniform sampler2D uBeamScene;
uniform float uBeamSceneReady;
uniform vec3 uLampAt;
uniform vec3 uLampAlong;
uniform vec3 uGroundUp;
uniform float uGroundLevel;
uniform float uLampPower;
${ATMOSPHERE_PARS}

void main() {
  vec3 ray = vBeamWorld - cameraPosition;
  float far = length(ray);
  ray /= far;
  float fall = dot(ray, uGroundUp);
  float above = dot(cameraPosition, uGroundUp) - uGroundLevel;

  if (fall < -1e-4) far = min(far, -above / fall);

  if (uBeamSceneReady > 0.5) {
    float solid = textureLod(uBeamScene, vBeamClip.xy / vBeamClip.w * 0.5 + 0.5, 0.0).a;
    float forward = max(dot(ray, vec3(-viewMatrix[0][2], -viewMatrix[1][2], -viewMatrix[2][2])), 0.05);
    far = min(far, solid / forward);
  }

  vec3 toLamp = uLampAt - cameraPosition;
  float closest = dot(toLamp, ray);
  float offset = max(length(toLamp - ray * closest), 0.02);
  float first = atan(-closest / offset);
  float last = atan((far - closest) / offset);
  vec3 side = normalize(cross(uLampAlong, uGroundUp));
  vec3 rise = cross(side, uLampAlong);
  float sum = 0.0;

  for (int i = 0; i < STEPS; i++) {
    float turn = mix(first, last, (float(i) + 0.5) / float(STEPS));
    vec3 p = ray * (closest + offset * tan(turn)) - toLamp;
    float range = max(length(p), 0.05);
    vec3 dir = p / range;
    float ahead = dot(dir, uLampAlong);
    float across = dot(dir, side) / max(ahead, 0.05);
    float lift = dot(dir, rise) / max(ahead, 0.05);
    float shape = exp(-across * across * 11.0) * smoothstep(0.09, -0.05, lift) * smoothstep(-0.62, -0.12, lift) * step(0.0, ahead);
    float drift = textureLod(uNoise, (uLampAt.xz + p.xz) * 0.0869140625 + vec2(0.0, p.y * 0.3) - uFogDrift * 0.087890625, 2.0).g;
    sum += shape * (0.62 + 0.76 * drift) * exp(-range * 0.09) * smoothstep(0.02, 0.9, range) * smoothstep(${REACH.toFixed(1)}, 9.0, range);
  }

  float haze = uFogDensity * 7.0 + uRain * 0.055;
  float light = sum * max(last - first, 0.0) / (offset * float(STEPS)) * haze * uLampPower;
  gl_FragColor = vec4(vec3(0.93, 1.0, 0.94) * (light / (1.0 + light * 0.9)), 0.0);
}`;

export class HeadlightBeam {
  readonly mesh: Mesh;
  private readonly material: ShaderMaterial;

  constructor() {
    const geometry = new ConeGeometry(REACH * SPREAD, REACH, 28, 1, false);
    geometry.translate(0, -REACH / 2, 0);
    geometry.rotateX(Math.PI);

    this.material = new ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: {
        ...atmosphere,
        uLampAt: { value: new Vector3() },
        uLampAlong: { value: new Vector3(0, 0, -1) },
        uGroundUp: { value: new Vector3(0, 1, 0) },
        uGroundLevel: { value: 0 },
        uLampPower: { value: 1 },
        uBeamScene: { value: null as Texture | null },
        uBeamSceneReady: { value: 0 },
      },
      defines: { STEPS: STEPS[Quality.High] },
      transparent: true,
      blending: AdditiveBlending,
      premultipliedAlpha: true,
      depthWrite: false,
      depthTest: false,
      side: BackSide,
    });
    this.mesh = new Mesh(geometry, this.material);
    this.mesh.renderOrder = 8;
  }

  setQuality(quality: Quality): void {
    const steps = STEPS[quality];

    if (this.material.defines.STEPS === steps) return;

    this.material.defines.STEPS = steps;
    this.material.needsUpdate = true;
  }

  setScene(scene: Texture | null, ready: number): void {
    const { uniforms } = this.material;
    uniforms.uBeamScene.value = scene;
    uniforms.uBeamSceneReady.value = scene ? ready : 0;
  }

  update(position: Vector3, direction: Vector3, ground: Vector3, up: Vector3, power: number): void {
    const { uniforms } = this.material;
    uniforms.uLampAt.value.copy(position);
    uniforms.uLampAlong.value.copy(direction);
    uniforms.uGroundUp.value.copy(up);
    uniforms.uGroundLevel.value = ground.dot(up);
    uniforms.uLampPower.value = power * 0.4;

    this.mesh.visible = power > 0.01;
    this.mesh.position.copy(position);
    this.mesh.quaternion.setFromUnitVectors(FORWARD, direction);
  }
}
