import { CustomBlending, DstColorFactor, GLSL3, ShaderMaterial, Vector2, ZeroFactor } from 'three';
import { ATMOSPHERE_FUNCTIONS, ATMOSPHERE_PARS, atmosphere, SkyMaterial } from '../../render/atmosphere';

const SHADE_VERTEX = /* glsl */ `
in float aShade;
out float vShade;
out vec3 vPosition;

void main() {
  vShade = aShade;
  vPosition = (modelMatrix * vec4(position, 1.0)).xyz;
  gl_Position = projectionMatrix * viewMatrix * vec4(vPosition, 1.0);
}
`;

const SHADE_FRAGMENT = /* glsl */ `
in float vShade;
in vec3 vPosition;
out vec4 outColor;
${ATMOSPHERE_PARS}
${ATMOSPHERE_FUNCTIONS}

void main() {
  vec3 ray = vPosition - cameraPosition;
  float range = length(ray);
  float clear = exp(-stormExtinction(cameraPosition, ray / range, range));
  float shade = clamp(vShade, 0.0, 1.0);
  outColor = vec4(vec3(1.0 - shade * shade * clear), 1.0);
}
`;

const WIRE_VERTEX = /* glsl */ `
in vec3 aNext;
in vec4 aWire;
out vec3 vPosition;
out float vCover;
uniform vec2 uViewport;
${ATMOSPHERE_PARS}

const float TURN = 6.2831853 / 1024.0;

vec3 swing(vec3 point, float along) {
  float lift = sin(3.14159 * along) * aWire.w;
  float phase = point.x * 21.0 * TURN + point.z * 18.0 * TURN;
  float gust = 0.35 + uGust * 1.4;

  return point + vec3(uWind.x, 0.0, uWind.z) * 0.012 * lift * gust * (0.7 + 0.3 * sin(uTime * 2.3 + phase)) + vec3(0.0, 0.03, 0.0) * lift * gust * sin(uTime * 3.1 + phase * 2.0);
}

void main() {
  vec3 here = swing((modelMatrix * vec4(position, 1.0)).xyz, aWire.x);
  vec3 ahead = swing((modelMatrix * vec4(aNext, 1.0)).xyz, min(1.0, aWire.x + 0.05));
  vec4 viewHere = viewMatrix * vec4(here, 1.0);
  vec4 viewAhead = viewMatrix * vec4(ahead, 1.0);
  vec3 run = normalize(viewAhead.xyz - viewHere.xyz);
  vec3 side = normalize(cross(run, normalize(-viewHere.xyz)));
  float pixel = max(0.02, -viewHere.z) * 2.0 / (projectionMatrix[1][1] * uViewport.y);
  float width = max(aWire.z, pixel * 0.72);
  vCover = clamp(aWire.z / width, 0.0, 1.0);
  viewHere.xyz += side * aWire.y * width;
  vPosition = here;
  gl_Position = projectionMatrix * viewHere;
}
`;

const WIRE_FRAGMENT = /* glsl */ `
in vec3 vPosition;
in float vCover;
out vec4 outColor;
${ATMOSPHERE_PARS}
${ATMOSPHERE_FUNCTIONS}

void main() {
  outColor = vec4(applyStorm(vec3(0.034, 0.036, 0.035) + uAmbientSky * 0.02, vPosition), vCover);
}
`;

const NET_VERTEX = /* glsl */ `
out vec2 vUv;
out vec3 vPosition;

void main() {
  vUv = uv;
  vPosition = (modelMatrix * vec4(position, 1.0)).xyz;
  gl_Position = projectionMatrix * viewMatrix * vec4(vPosition, 1.0);
}
`;

const NET_FRAGMENT = /* glsl */ `
in vec2 vUv;
in vec3 vPosition;
out vec4 outColor;
${ATMOSPHERE_PARS}
${ATMOSPHERE_FUNCTIONS}

float strand(float x, float cell, float width) {
  float pixel = max(fwidth(x), 1e-5);
  float wide = max(width, pixel);
  float off = abs(fract(x / cell + 0.5) - 0.5) * cell;
  float line = clamp((wide * 0.5 - off) / pixel + 0.5, 0.0, 1.0) * width / wide;

  return mix(line, width / cell, smoothstep(0.22, 0.5, pixel / cell));
}

void main() {
  vec2 weave = vec2(vUv.x * 0.8 + vUv.y, vUv.x * 0.8 - vUv.y);
  float mesh = 1.0 - (1.0 - strand(weave.x, 0.2, 0.0095)) * (1.0 - strand(weave.y, 0.2, 0.0095));
  float cable = 1.0 - (1.0 - strand(vUv.y, 1.8, 0.018)) * (1.0 - strand(vUv.x, 3.0, 0.014));
  float cover = 1.0 - (1.0 - mesh) * (1.0 - cable);

  if (cover < 0.004) discard;

  vec3 color = mix(vec3(0.12, 0.125, 0.12), vec3(0.09, 0.055, 0.035), textureLod(uNoise, vUv * 0.21, 0.0).g * 0.6) * (uAmbientSky + uSunColor * 0.25);
#ifdef CHASE
  color += vec3(0.12, 0.115, 0.105) * lampLight(normalize(cameraPosition - vPosition), vPosition);
#endif
  outColor = vec4(applyStorm(color, vPosition), cover);
}
`;

export interface ChunkMaterials {
  shade: ShaderMaterial;
  wires: ShaderMaterial;
  nets: ShaderMaterial;
  viewport: Vector2;
}

export const createChunkMaterials = (): ChunkMaterials => {
  const viewport = new Vector2(1920, 1080);

  return {
    viewport,
    shade: new SkyMaterial({
      glslVersion: GLSL3,
      vertexShader: SHADE_VERTEX,
      fragmentShader: SHADE_FRAGMENT,
      uniforms: { ...atmosphere },
      transparent: true,
      depthWrite: false,
      side: 2,
      blending: CustomBlending,
      blendSrc: DstColorFactor,
      blendDst: ZeroFactor,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -6,
    }),
    wires: new SkyMaterial({
      glslVersion: GLSL3,
      vertexShader: WIRE_VERTEX,
      fragmentShader: WIRE_FRAGMENT,
      uniforms: { ...atmosphere, uViewport: { value: viewport } },
      transparent: true,
      depthWrite: false,
      side: 2,
    }),
    nets: new SkyMaterial({
      glslVersion: GLSL3,
      vertexShader: NET_VERTEX,
      fragmentShader: NET_FRAGMENT,
      uniforms: { ...atmosphere },
      transparent: true,
      depthWrite: false,
      side: 2,
    }),
  };
};
