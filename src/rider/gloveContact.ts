import { type IUniform, MeshDepthMaterial, Vector3 } from 'three';
import { FLEX_COUNT } from './gloveFolds';

export interface ContactUniforms {
  uGripAt: IUniform<Vector3[]>;
  uGripAxis: IUniform<Vector3[]>;
  uLeverFrom: IUniform<Vector3[]>;
  uLeverSpan: IUniform<Vector3[]>;
  uLeverSag: IUniform<Vector3[]>;
  uLeverUp: IUniform<Vector3[]>;
  uGripPress: IUniform<number[]>;
  uLeverPress: IUniform<number[]>;
  uFlex: IUniform<Float32Array>;
}

const pair = (): Vector3[] => [new Vector3(), new Vector3()];

export const createContactUniforms = (): ContactUniforms => {
  return {
    uGripAt: { value: pair() },
    uGripAxis: { value: pair() },
    uLeverFrom: { value: pair() },
    uLeverSpan: { value: pair() },
    uLeverSag: { value: pair() },
    uLeverUp: { value: pair() },
    uGripPress: { value: [0, 0] },
    uLeverPress: { value: [0, 0] },
    uFlex: { value: new Float32Array(FLEX_COUNT * 2) },
  };
};

export const CONTACT_PARS = /* glsl */ `
uniform vec3 uGripAt[2];
uniform vec3 uGripAxis[2];
uniform vec3 uLeverFrom[2];
uniform vec3 uLeverSpan[2];
uniform vec3 uLeverSag[2];
uniform vec3 uLeverUp[2];
uniform float uGripPress[2];
uniform float uLeverPress[2];

float riderRest(float gap, float reach) {
  float near = clamp(gap + reach, 0.0, 2.0 * reach);
  return max(near * near / (4.0 * reach), gap);
}

float riderSwell(float gap) {
  return smoothstep(0.0, 0.005, gap) * (1.0 - smoothstep(0.009, 0.027, gap));
}

float riderSqueeze(inout vec3 spot, inout vec3 face, vec3 spoke, float gap, float press, float share, float roll) {
  float inward = -dot(face, spoke);
  float facing = max(smoothstep(-0.25, 0.3, inward), smoothstep(0.0, -0.0008, gap)) * share;
  float drawn = gap - press * 0.0013 * (1.0 - smoothstep(0.0012, 0.007, gap));
  spot += spoke * ((riderRest(drawn, 0.0004 + 0.0009 * press) - gap) * facing);

  float lip = press * share * roll * (1.0 - smoothstep(0.3, 0.92, abs(inward)));
  float slope = (riderSwell(gap + 0.0005) - riderSwell(gap - 0.0005)) * 1000.0;
  spot += face * (riderSwell(gap) * lip);
  face = normalize(face - (spoke + face * inward) * (slope * lip));

  return share * exp(-max(gap - 0.0004, 0.0) * 170.0);
}

float riderContact(inout vec3 spot, inout vec3 face, float side, out vec4 crush) {
  crush = vec4(0.0);
  int hand = side < 0.0 ? 0 : 1;
  float hold = uGripPress[hand];

  if (hold <= 0.0) return 0.0;

  vec3 axis = uGripAxis[hand];
  vec3 away = spot - uGripAt[hand];
  float along = dot(away, axis);
  vec3 spoke = away - axis * along;
  float range = max(length(spoke), 0.0001);
  float share = smoothstep(-0.067, -0.061, along) * smoothstep(0.071, 0.064, along);
  spoke /= range;
  float gap = range - 0.0166;
  crush = vec4(spoke, share * hold * smoothstep(0.001, 0.005, gap) * (1.0 - smoothstep(0.012, 0.027, gap)) * (1.0 - smoothstep(0.45, 0.9, abs(dot(face, spoke)))));
  float touch = gap < 0.034 ? riderSqueeze(spot, face, spoke, gap, hold, share, 0.0031) : 0.0;

  vec3 span = uLeverSpan[hand];
  away = spot - uLeverFrom[hand];
  float at = dot(away, span) / dot(span, span);

  if (at < -0.1 || at > 1.12) return touch;

  vec3 blade = normalize(span + uLeverSag[hand] * (4.0 - 8.0 * at));
  vec3 up = normalize(uLeverUp[hand] - blade * dot(uLeverUp[hand], blade));
  vec3 rise = cross(blade, up);
  away -= span * at + uLeverSag[hand] * (4.0 * at * (1.0 - at));
  vec2 lean = vec2(dot(away, up), dot(away, rise));
  float size = max(length(lean), 0.0001);

  if (size > 0.03) return touch;

  vec2 fill = lean / mix(vec2(0.006, 0.0087), vec2(0.0047, 0.0062), clamp(at, 0.0, 1.0));
  fill *= fill;
  float rim = size / max(sqrt(length(fill)), 0.0001);
  spoke = (up * lean.x + rise * lean.y) / size;

  touch = max(touch, riderSqueeze(spot, face, spoke, size - rim, 0.25 + 0.75 * uLeverPress[hand], 1.0, 0.0011));

  away = spot - uGripAt[hand];
  away -= axis * dot(away, axis);
  range = max(length(away), 0.0001);
  spot += away * (max(0.0166 - range, 0.0) * share / range);

  return touch;
}
`;

export const createGloveDepthMaterial = (contact: ContactUniforms): MeshDepthMaterial => {
  const material = new MeshDepthMaterial();

  material.onBeforeCompile = (shader): void => {
    Object.assign(shader.uniforms, contact);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${CONTACT_PARS}`)
      .replace(
        '#include <skinning_vertex>',
        `#include <skinning_vertex>
        vec3 objectNormal = normal;
        #include <skinnormal_vertex>
        objectNormal = normalize(objectNormal);
        vec4 riderCrush;
        riderContact(transformed, objectNormal, position.x, riderCrush);`,
      );
  };
  material.customProgramCacheKey = (): string => 'rider-glove-depth';

  return material;
};
