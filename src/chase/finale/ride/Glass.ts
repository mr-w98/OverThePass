import { type BufferGeometry, DoubleSide, Group, Matrix4, Mesh, MeshPhysicalMaterial, ShaderMaterial, type Texture, Vector2, Vector3, Vector4 } from 'three';
import { atmosphere, useAtmosphere } from '../../../render/atmosphere';
import type { Frame } from '../frame';
import type { RideAssets } from './library';
import { Shards } from './Shards';
import { LIMB_NOISE } from './sleeve';

export const PANE = { wide: 0.34, high: 0.112, low: -0.052 };
const TIPS = 12;

const VERTEX = /* glsl */ `
varying vec2 vSpot;
varying vec3 vFace;
varying vec3 vWay;

void main() {
  vSpot = uv;
  vFace = normalize(normalMatrix * normal);
  vec4 seen = modelViewMatrix * vec4(position, 1.0);
  vWay = -seen.xyz;
  gl_Position = projectionMatrix * seen;
}
`;

const FRAGMENT = /* glsl */ `
uniform sampler2D uCracks;
uniform sampler2D uSmear;
uniform float uCrack;
uniform float uFog;
uniform float uSlick;
uniform float uShade;
uniform float uClock;
uniform vec3 uOutside;
uniform vec3 uAmbientSky;
uniform vec4 uTips[${TIPS}];
varying vec2 vSpot;
varying vec3 vFace;
varying vec3 vWay;
${LIMB_NOISE}

float crackAt(vec2 at, out float haze) {
  vec3 map = texture2D(uCracks, at).rgb;
  float when = map.g * 4.0;
  haze = map.b * smoothstep(when - 0.02, when + 0.10, uCrack);

  return map.r * smoothstep(when, when + 0.05, uCrack);
}

void main() {
  vec2 metres = (vSpot - 0.5) * vec2(${PANE.wide}, ${PANE.high});
  vec3 light = uOutside + uAmbientSky * 0.12;
  vec3 color = vec3(0.0);
  float alpha = 0.0;

  float haze;
  float line = crackAt(vSpot, haze);
  float unused;
  vec2 texel = vec2(1.0 / 4096.0, 1.0 / 1349.0) * 1.5;
  vec2 rise = vec2(crackAt(vSpot + vec2(texel.x, 0.0), unused) - crackAt(vSpot - vec2(texel.x, 0.0), unused), crackAt(vSpot + vec2(0.0, texel.y), unused) - crackAt(vSpot - vec2(0.0, texel.y), unused));
  float steep = length(rise);
  vec2 toward = normalize(vec2(0.004, -0.012) - metres + vec2(1e-5));
  float faces = dot(rise / max(steep, 1e-4), toward);
  float across = abs(faces);
  float sparkle = 0.35 + 1.1 * limbNoise(metres * 760.0) * limbNoise(metres * 210.0 + 5.0) * 2.0;
  float glint = line * (0.10 + 1.15 * pow(across, 3.0) * smoothstep(-0.2, 0.7, faces + 0.25)) * sparkle;
  float shadow = clamp(line * 0.55 + steep * smoothstep(0.1, -0.8, faces), 0.0, 1.0);
  color += light * glint * mix(vec3(0.92, 1.0, 1.06), vec3(1.08, 1.0, 0.9), limbNoise(metres * 330.0));
  alpha = max(alpha, max(glint * 0.7, shadow * 0.58));
  float powder = haze * (0.35 + 1.1 * limbNoise(metres * 2600.0) * limbNoise(metres * 900.0) * 1.8);
  color += light * powder * 0.5;
  alpha = max(alpha, haze * 0.62);

  float scored = 0.0;

  for (int i = 0; i < ${TIPS}; i++) {
    vec4 tip = uTips[i];
    if (tip.w <= 0.0) continue;

    float within = tip.y < tip.z ? step(tip.y, metres.y) * step(metres.y, tip.z) : step(tip.z, metres.y) * step(metres.y, tip.y);
    float wander = (limbNoise(vec2(metres.y * 160.0, float(i) * 7.0)) - 0.5) * 0.0011;
    float off = (metres.x - tip.x - wander) / tip.w;
    float teeth = exp(-pow((off - 0.55) * 34.0, 2.0)) + 0.7 * exp(-pow((off + 0.42) * 40.0, 2.0)) + 0.5 * exp(-pow((off + 0.05) * 46.0, 2.0)) + 0.4 * exp(-pow((off - 0.12) * 52.0, 2.0)) + 0.12 * exp(-pow(off * 2.2, 2.0));
    float skipped = smoothstep(0.24, 0.5, limbNoise(vec2(metres.x * 1500.0, metres.y * 260.0)));
    scored = max(scored, teeth * within * skipped);
  }

  color += light * scored * 0.15;
  alpha = max(alpha, scored * 0.10);

  float breath = limbNoise(metres * 90.0) * 0.5 + limbNoise(metres * 230.0) * 0.3 + limbNoise(metres * 900.0) * 0.2;
  float veil = smoothstep(0.0, 1.0, uFog * 1.5 - 0.5 + (breath - 0.5) * 1.1 + (1.0 - smoothstep(0.02, 0.10, length(metres * vec2(0.7, 1.0)))) * uFog * 0.5);
  color = mix(color, light * 0.82, veil * 0.55);
  alpha = max(alpha, veil * 0.55);

  float film = limbNoise(metres * vec2(70.0, 22.0) + vec2(0.0, uClock * 0.22)) * 0.6 + limbNoise(metres * vec2(190.0, 60.0) + vec2(3.0, uClock * 0.4)) * 0.4;
  float beyond = limbNoise((metres + vec2(0.0011, 0.0009)) * vec2(70.0, 22.0) + vec2(0.0, uClock * 0.22)) * 0.6 + limbNoise((metres + vec2(0.0011, 0.0009)) * vec2(190.0, 60.0) + vec2(3.0, uClock * 0.4)) * 0.4;
  float slab = smoothstep(0.52, 0.60, film) * uSlick * smoothstep(-0.02, 0.045, metres.y);
  float bank = smoothstep(0.02, 0.055, abs(film - beyond));
  color += light * slab * bank * 0.07;
  alpha = max(alpha, slab * 0.02);

  vec4 smear = texture2D(uSmear, vSpot);
  float thick = smear.r;

  if (thick > 0.004) {
    vec2 step2 = vec2(1.0 / 896.0, 1.0 / 296.0);
    vec2 slope = vec2(texture2D(uSmear, vSpot + vec2(step2.x, 0.0)).r - texture2D(uSmear, vSpot - vec2(step2.x, 0.0)).r, texture2D(uSmear, vSpot + vec2(0.0, step2.y)).r - texture2D(uSmear, vSpot - vec2(0.0, step2.y)).r);
    float clot = limbNoise(metres * vec2(620.0, 380.0)) * 0.6 + limbNoise(metres * vec2(1900.0, 1300.0)) * 0.4;
    float brim = clamp(length(slope) * 4.0, 0.0, 1.0);
    float cover = smoothstep(0.045, 0.082, thick * (0.45 + 1.1 * clot + 0.5 * brim));
    vec3 thin = vec3(0.125, 0.0026, 0.0026);
    vec3 deep = vec3(0.052, 0.0011, 0.0013);
    vec3 through = light * mix(thin, deep, max(smoothstep(0.12, 0.75, thick), brim * 0.6 * smoothstep(0.03, 0.12, thick)));
    float shine = pow(clamp(slope.y * 1.9 - slope.x * 0.7 - 0.25, 0.0, 1.0), 3.0) * smoothstep(0.25, 0.6, thick);
    color = mix(color, through + light * shine * 0.5, cover);
    alpha = mix(alpha, mix(0.30 + 0.45 * brim + 0.2 * clot, 0.985, smoothstep(0.08, 0.38, thick)), cover);
  }

  float dusk = uShade * smoothstep(0.075 - 0.16 * uShade, 0.075, metres.y + 0.012 * sin(metres.x * 34.0));
  color *= 1.0 - dusk;
  alpha = max(alpha, dusk * 0.97);

  float grazing = pow(1.0 - abs(dot(normalize(vFace), normalize(vWay))), 4.0);
  color += light * grazing * 0.10;
  gl_FragColor = vec4(color, clamp(alpha, 0.0, 1.0));
}
`;

const slide = new Matrix4();

const RIM = /* glsl */ `
#include <color_fragment>
{
  vec2 cell = vRim * 74.0;
  cell.y += 0.5 * mod(floor(cell.x), 2.0);
  float dense = max(fwidth(cell.x), fwidth(vRim.y * 74.0));
  float weave = mix(smoothstep(0.17, 0.32, length(fract(cell) - 0.5)), 0.72, smoothstep(0.12, 0.38, dense));
  float worn = limbNoise(vRim * 14.0) * 0.6 + limbNoise(vRim * 41.0) * 0.4;
  vec3 liner = vec3(0.050, 0.052, 0.056) * mix(0.28, 1.0, weave) * (0.7 + 0.6 * worn);
  vec3 rubber = vec3(0.018) * (0.8 + 0.5 * worn);
  vec3 shell = vec3(0.030, 0.033, 0.038);
  diffuseColor.rgb = liner * vKind.x + rubber * vKind.y + shell * vKind.z;
  rimGore = smoothstep(0.56, 0.68, limbNoise(vRim * 24.0) * 0.7 + limbNoise(vRim * 70.0) * 0.3 + 0.14 * uGore) * uGore * smoothstep(0.0, 0.05, vHead.x + 0.02);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.075, 0.0025, 0.0025), rimGore * 0.9);
}
`;

export class Glass {
  readonly root = new Group();
  readonly pane: Mesh;
  readonly rim: Mesh;
  readonly shards: Shards;
  readonly uniforms = {
    uCracks: { value: null as Texture | null },
    uSmear: { value: null as Texture | null },
    uCrack: { value: 0 },
    uFog: { value: 0 },
    uSlick: { value: 0 },
    uShade: { value: 0 },
    uClock: { value: 0 },
    uOutside: { value: new Vector3() },
    uAmbientSky: atmosphere.uAmbientSky,
    uTips: { value: Array.from({ length: TIPS }, () => new Vector4()) },
  };
  readonly gore = { value: 0 };
  readonly dent = { value: new Vector2() };

  constructor({ pieces, cracks }: RideAssets, smear: Texture) {
    this.uniforms.uCracks.value = cracks;
    this.uniforms.uSmear.value = smear;
    this.pane = new Mesh(pieces.visor, new ShaderMaterial({ uniforms: this.uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, premultipliedAlpha: true, depthWrite: false, side: DoubleSide }));
    this.pane.name = 'ride-visor';
    this.pane.frustumCulled = false;
    this.pane.renderOrder = 20;
    this.rim = this.frame(pieces.helmet);
    this.shards = new Shards(pieces.shards, this.uniforms.uOutside);
    this.root.add(this.rim, this.pane, this.shards.mesh);
    this.root.name = 'ride-glass';
    this.root.matrixAutoUpdate = false;
    this.root.visible = false;
  }

  private frame(geometry: BufferGeometry): Mesh {
    const material = new MeshPhysicalMaterial({ metalness: 0, roughness: 0.7, clearcoat: 0.01, clearcoatRoughness: 0.15, side: DoubleSide });
    material.defines = { ...material.defines, CHASE: 1 };
    useAtmosphere(
      material,
      (shader) => {
        Object.assign(shader.uniforms, { uGore: this.gore, uDent: this.dent });
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', `#include <common>\nattribute vec4 _maw;\nvarying vec2 vRim;\nvarying vec4 vKind;\nvarying vec3 vHead;\nuniform vec2 uDent;\n${LIMB_NOISE}`)
          .replace('#include <begin_vertex>', `#include <begin_vertex>\nvRim = uv;\nvKind = _maw;\nvHead = position;\n{\n  float fold = limbNoise(position.xy * 38.0) - 0.4;\n  float pinch = uDent.x * (0.75 + fold * 1.1);\n  transformed.xy *= 1.0 - pinch * vec2(0.42, 0.62) * smoothstep(0.07, -0.05, position.z);\n  transformed.z += uDent.x * 0.018 * fold;\n}`)
          .replace('#include <uv_vertex>', '#include <uv_vertex>');
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>\nvarying vec2 vRim;\nvarying vec4 vKind;\nvarying vec3 vHead;\nuniform float uGore;\nfloat rimGore = 0.0;\n${LIMB_NOISE}`)
          .replace('#include <color_fragment>', RIM)
          .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(dot(vKind.rgb, vec3(0.86, 0.46, 0.24)), 0.14, rimGore);')
          .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat = clamp(vKind.z * 0.7 + rimGore, 0.0, 1.0);');
      },
      'ride-rim',
    );
    const mesh = new Mesh(geometry, material);
    mesh.name = 'ride-rim';
    mesh.frustumCulled = false;

    return mesh;
  }

  place(frame: Frame, worn: number): void {
    frame.matrix(this.root.matrix).multiply(slide.makeTranslation(0, 0, 0.09 * (1 - worn)));
    this.root.matrixWorldNeedsUpdate = true;
  }
}
