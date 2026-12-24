import { type IUniform, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, type Texture, TextureLoader, Vector2, Vector3, Vector4 } from 'three';
import { Quality } from '../core/types';
import { ATMOSPHERE_FUNCTIONS, ATMOSPHERE_PARS, atmosphere } from '../render/atmosphere';

export interface EffectsView {
  readonly soft: { readonly value: Texture | null };
  readonly renderSize: Vector2;
  readonly outputSize: Vector2;
  readonly settings: { readonly lensDrops: number };
}

export const FX_PARS = /* glsl */ `
${ATMOSPHERE_PARS}
uniform float uClock;
uniform vec2 uViewport;
uniform vec3 uEyeVelocity;
uniform vec3 uFall;
uniform vec3 uHeadPosition;
uniform vec4 uHeadDirection;
uniform sampler2D uSoft;
`;

export const FX_FUNCTIONS = /* glsl */ `
${ATMOSPHERE_FUNCTIONS}

vec3 headlightAt(vec3 p) {
  vec3 away = p - uHeadPosition;
  float range = max(length(away), 0.15);
  float cone = smoothstep(0.84, 0.985, dot(away / range, uHeadDirection.xyz));

  return vec3(1.0, 0.94, 0.82) * (uHeadDirection.w * cone / (0.6 + range * range * 0.045));
}

vec3 skyLight(vec3 fromEye, float lift) {
  float range = max(length(fromEye), 0.01);

  return stormSky(normalize(vec3(fromEye.x, range * lift + max(fromEye.y, 0.0), fromEye.z))) * mix(1.0, 0.74, uCanopy);
}
`;

export const FX_SOFT = /* glsl */ `
float sceneGap() {
  return textureLod(uSoft, gl_FragCoord.xy / uViewport, 0.0).a - 1.0 / gl_FragCoord.w;
}
`;

export type FxUniforms = ReturnType<typeof createFxUniforms>;

export const createFxUniforms = () => ({
  ...atmosphere,
  uClock: { value: 0 },
  uViewport: { value: new Vector2(1920, 1080) },
  uEyeVelocity: { value: new Vector3() },
  uFall: { value: new Vector3(0, -7.8, 0) },
  uHeadPosition: { value: new Vector3() },
  uHeadDirection: { value: new Vector4(0, 0, -1, 0) },
  uSoft: { value: null } as IUniform<Texture | null>,
});

export const byQuality = (quality: Quality, low: number, medium: number, high: number, ultra: number): number => {
  if (quality === Quality.Low) return low;
  if (quality === Quality.Medium) return medium;
  if (quality === Quality.High) return high;

  return ultra;
};

const loader = new TextureLoader();

export const loadSprite = (name: string): Texture => {
  const texture = loader.load(import.meta.env.BASE_URL + 'textures/fx/' + name + '.webp');
  texture.colorSpace = NoColorSpace;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.premultiplyAlpha = false;

  return texture;
};
