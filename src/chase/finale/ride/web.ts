import { BufferAttribute, BufferGeometry, DoubleSide, Mesh, MeshPhysicalMaterial } from 'three';
import { useAtmosphere } from '../../../render/atmosphere';
import { DIM } from './flesh';
import { LIMB_NOISE, LIMB_PLACE, type LimbUniforms } from './sleeve';

const ROUND = 120;
const LONG = 30;

const VERTEX = /* glsl */ `
#include <common>
varying vec2 vWeb;
uniform float uTear;
${LIMB_NOISE}
${LIMB_PLACE}

vec3 webAt(float angle, float share) {
  float along = mix(0.146, 0.166, share);
  float turned = angle + limbTurn(0.155);
  float grown = distance(uStill[3].xyz + uStill[0].xyz * 0.155, uTorn[3].xyz + uTorn[0].xyz * 0.155);
  float thin = 1.0 - sin(share * 3.14159265) * clamp(grown * 7.0, 0.0, 0.42);
  float strip = 0.92 + 0.16 * limbNoise(vec2(angle * 9.0, 3.0)) - 0.0022 / 0.03 * sin(angle * 31.0) * sin(share * 3.14159265);
  vec4 spot = vec4(along, cos(turned) * 0.0287 * thin * strip, sin(turned) * 0.0337 * thin * strip, 1.0);

  return mix((uStill * spot).xyz, (uTorn * spot).xyz, smoothstep(0.0, 1.0, share));
}
`;

const BEGIN = /* glsl */ `
#include <begin_vertex>
transformed = webAt(uv.x, uv.y);
vWeb = uv;
vNormal = normalize(normalMatrix * cross(webAt(uv.x + 0.02, uv.y) - transformed, webAt(uv.x, uv.y + 0.02) - transformed));
`;

const COLOR = /* glsl */ `
#include <color_fragment>
{
  float strand = limbNoise(vec2(vWeb.x * 17.0, vWeb.y * 1.4)) * 0.62 + limbNoise(vec2(vWeb.x * 47.0, vWeb.y * 2.6 + 9.0)) * 0.38;
  float middle = 1.0 - abs(vWeb.y - 0.5 - (limbNoise(vec2(vWeb.x * 6.0, 4.0)) - 0.5) * 0.5) * 2.0;
  float hole = uTear * 1.55 - 0.62 + middle * 0.42;
  if (strand < hole) discard;

  float edge = 1.0 - smoothstep(0.0, 0.10, strand - hole);
  float fibre = limbNoise(vec2(vWeb.x * 130.0, vWeb.y * 5.0));
  vec3 skin = mix(vec3(0.42, 0.20, 0.155), vec3(0.54, 0.35, 0.28), fibre) * (1.0 - 0.3 * uTear);
  vec3 raw = mix(vec3(0.27, 0.036, 0.032), vec3(0.45, 0.20, 0.155), fibre);
  diffuseColor.rgb = mix(skin, raw, clamp(edge * 0.9 + uTear * 0.75 + (gl_FrontFacing ? 0.0 : 0.6), 0.0, 1.0));
  webWet = smoothstep(0.35, 0.65, limbNoise(vec2(vWeb.x * 21.0, vWeb.y * 7.0)) * 0.6 + uTear * 0.5);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.14, 0.004, 0.004), webWet * 0.75);
}
`;

export const createSkinWeb = (shared: LimbUniforms): Mesh => {
  const geometry = new BufferGeometry();
  const spots = new Float32Array((ROUND + 1) * (LONG + 1) * 2);
  const index: number[] = [];

  for (let i = 0; i <= ROUND; i++) {
    for (let k = 0; k <= LONG; k++) {
      const at = i * (LONG + 1) + k;
      spots.set([(i / ROUND) * Math.PI * 2, k / LONG], at * 2);
      if (i < ROUND && k < LONG) index.push(at, at + LONG + 1, at + 1, at + 1, at + LONG + 1, at + LONG + 2);
    }
  }

  const count = (ROUND + 1) * (LONG + 1);
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(count * 3).fill(1), 3));
  geometry.setAttribute('uv', new BufferAttribute(spots, 2));
  geometry.setIndex(index);

  const uTear = { value: 0 };
  const material = new MeshPhysicalMaterial({ metalness: 0, roughness: 0.4, clearcoat: 0.6, clearcoatRoughness: 0.12, side: DoubleSide });
  material.defines = { ...material.defines, CHASE: 1, CLOSE_SKIN: '' };
  material.userData.uTear = uTear;

  useAtmosphere(
    material,
    (shader) => {
      Object.assign(shader.uniforms, shared, { uTear, uCut: { value: 0 } });
      shader.vertexShader = shader.vertexShader.replace('#include <common>', VERTEX).replace('#include <begin_vertex>', BEGIN);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec2 vWeb;\nuniform float uTear;\nfloat webWet = 0.0;\n${LIMB_NOISE}`)
        .replace('#include <color_fragment>', COLOR)
        .replace('#include <lights_fragment_maps>', DIM)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.42, 0.14, webWet);');
    },
    'ride-web',
  );
  const mesh = new Mesh(geometry, material);
  mesh.name = 'ride-web';
  mesh.frustumCulled = false;

  return mesh;
};
