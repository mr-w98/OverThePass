import { AdditiveBlending, BufferAttribute, GLSL3, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial, Sphere, Vector3 } from 'three';
import { Random } from '../../core/math';
import { ATMOSPHERE_FUNCTIONS, ATMOSPHERE_PARS, atmosphere } from '../../render/atmosphere';
import type { ShelterData } from './propJobs';

const GLOW_VERTEX = /* glsl */ `
in vec3 aCenter;
in vec2 aGlow;
out vec2 vQuad;
out float vLight;
out float vHaze;
out float vPoint;
${ATMOSPHERE_PARS}
${ATMOSPHERE_FUNCTIONS}

void main() {
  vPoint = step(1.5, aGlow.y);
  vec3 center = (modelMatrix * vec4(aCenter, 1.0)).xyz;
  vec3 ray = center - cameraPosition;
  float range = length(ray);
  float optical = stormExtinction(cameraPosition, ray / range, range);
  vHaze = clamp(optical * 0.5, 0.0, 1.0);
  vLight = aGlow.y * exp(-optical * 0.9) * mix(0.45, 1.0, smoothstep(0.1, 0.5, uStorm));
  float size = max(aGlow.x * (0.5 + vHaze * 1.7), range * 0.011);
  vec4 view = viewMatrix * vec4(center, 1.0);
  view.xy += position.xy * size;
  view.z += min(0.25, range * 0.1);
  vQuad = position.xy;
  gl_Position = projectionMatrix * view;
}
`;

const GLOW_FRAGMENT = /* glsl */ `
in vec2 vQuad;
in float vLight;
in float vHaze;
in float vPoint;
out vec4 outColor;

void main() {
  float r = length(vQuad);
  float edge = clamp(1.0 - r, 0.0, 1.0);
  float core = exp(-r * r * 110.0) * vPoint;
  float halo = edge * edge * (0.05 + 0.16 / (1.0 + r * r * 28.0));
  vec3 color = vec3(1.0, 0.54, 0.2) * core * 1.7 + vec3(1.0, 0.47, 0.16) * halo * (0.55 + vHaze * 1.9);
  outColor = vec4(color * vLight, 1.0);
}
`;

const DRIP_VERTEX = /* glsl */ `
in vec3 aTop;
in vec4 aDrop;
out vec2 vQuad;
out float vSplash;
out vec3 vPosition;
uniform vec2 uDripWind;
${ATMOSPHERE_PARS}

void main() {
  float cycle = aDrop.z / mix(0.45, 1.5, uFilm);
  float t = mod(uTime + aDrop.x * cycle, cycle);
  float fallTime = sqrt(2.0 * aDrop.y / 9.81);
  float falling = step(t, fallTime);
  float splash = clamp((t - fallTime) / 0.16, 0.0, 1.0);
  float shown = falling + (1.0 - falling) * step(splash, 0.999);
  float drop = 0.5 * 9.81 * t * t;
  vec3 center = (modelMatrix * vec4(aTop, 1.0)).xyz - vec3(0.0, min(drop, aDrop.y - 0.02), 0.0);
  center.xz += uWind.xz * 0.012 * min(t, fallTime) * min(t, fallTime);
  vec3 toCamera = normalize(cameraPosition - center);
  vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), toCamera));
  float stretch = 0.012 + 9.81 * min(t, fallTime) * 0.011;
  float distanceToEye = length(cameraPosition - center);
  float width = max(0.0035, distanceToEye * 0.0007);
  vec2 size = mix(vec2(0.02 + splash * 0.05, 0.012 + splash * 0.03), vec2(width, stretch), falling);
  vPosition = center + right * position.x * size.x + vec3(0.0, 1.0, 0.0) * (position.y * size.y + (1.0 - falling) * size.y);
  vQuad = position.xy;
  vSplash = mix(1.0 - splash, 1.0, falling) * shown * mix(1.0, 0.0035 / width, 0.5);
  gl_Position = projectionMatrix * viewMatrix * vec4(mix(vec3(0.0, -9999.0, 0.0), vPosition, shown), 1.0);
}
`;

const DRIP_FRAGMENT = /* glsl */ `
in vec2 vQuad;
in float vSplash;
in vec3 vPosition;
out vec4 outColor;
${ATMOSPHERE_PARS}
${ATMOSPHERE_FUNCTIONS}

void main() {
  float body = smoothstep(1.0, 0.2, length(vQuad));
  vec3 light = stormHaze(normalize(vPosition - cameraPosition)) * 1.15;
  outColor = vec4(applyStorm(light, vPosition), body * vSplash * 0.62);
}
`;

const quad = (): InstancedBufferGeometry => {
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);

  return geometry;
};

export class ShelterLife {
  drips = 520;

  private readonly glow = new ShaderMaterial({ glslVersion: GLSL3, vertexShader: GLOW_VERTEX, fragmentShader: GLOW_FRAGMENT, uniforms: { ...atmosphere }, transparent: true, depthWrite: false, blending: AdditiveBlending });
  private readonly drip = new ShaderMaterial({ glslVersion: GLSL3, vertexShader: DRIP_VERTEX, fragmentShader: DRIP_FRAGMENT, uniforms: { ...atmosphere }, transparent: true, depthWrite: false });

  create({ glows, eave }: ShelterData): Mesh[] {
    const meshes = [this.createGlow(glows)];

    if (eave.length > 0) meshes.push(this.createDrips(eave));

    return meshes;
  }

  private createGlow(glows: Float32Array): Mesh {
    const count = glows.length / 5;
    const geometry = quad();
    const center = new Float32Array(count * 3);
    const glow = new Float32Array(count * 2);

    for (let i = 0; i < count; i++) {
      center.set(glows.subarray(i * 5, i * 5 + 3), i * 3);
      glow.set(glows.subarray(i * 5 + 3, i * 5 + 5), i * 2);
    }

    geometry.setAttribute('aCenter', new InstancedBufferAttribute(center, 3));
    geometry.setAttribute('aGlow', new InstancedBufferAttribute(glow, 2));
    geometry.instanceCount = count;
    geometry.boundingSphere = new Sphere(new Vector3(center[0], center[1], center[2]), 30);

    const mesh = new Mesh(geometry, this.glow);
    mesh.renderOrder = 8;

    return mesh;
  }

  private createDrips(eave: Float32Array): Mesh {
    const random = new Random(517);
    const geometry = quad();
    const count = this.drips;
    const top = new Float32Array(count * 3);
    const drop = new Float32Array(count * 4);
    const ground = eave[6];

    for (let i = 0; i < count; i++) {
      const t = (Math.floor(random.next() * 124) + 0.5) / 124;
      const y = eave[1] + (eave[4] - eave[1]) * t;
      top.set([eave[0] + (eave[3] - eave[0]) * t, y, eave[2] + (eave[5] - eave[2]) * t], i * 3);
      drop.set([random.next(), y - ground, random.range(0.9, 2.6), random.next()], i * 4);
    }

    geometry.setAttribute('aTop', new InstancedBufferAttribute(top, 3));
    geometry.setAttribute('aDrop', new InstancedBufferAttribute(drop, 4));
    geometry.instanceCount = count;
    geometry.boundingSphere = new Sphere(new Vector3((eave[0] + eave[3]) / 2, (eave[1] + eave[4]) / 2, (eave[2] + eave[5]) / 2), 16);

    const mesh = new Mesh(geometry, this.drip);
    mesh.renderOrder = 7;

    return mesh;
  }
}
