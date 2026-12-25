import { DoubleSide, type IUniform, MeshPhysicalMaterial } from 'three';
import { useAtmosphere } from '../../../render/atmosphere';
import { LIMB_NOISE, LIMB_PLACE, type LimbUniforms } from './sleeve';

const PARS = /* glsl */ `
#include <common>
attribute vec4 _flesh;
varying vec4 vFlesh;
varying vec3 vRest;
`;

const COMMON = /* glsl */ `
#include <common>
varying vec4 vFlesh;
varying vec3 vRest;
uniform float uFresh;
uniform float uClock;
${LIMB_NOISE}
float fleshWet = 0.0;
`;

const SURFACE = /* glsl */ `
vec4 fleshTone = clamp(vColor, 0.0, 1.0);
diffuseColor.rgb = fleshTone.rgb * fleshTone.rgb;
{
  float clots = limbGrain(vRest * 230.0) * 0.7 + limbGrain(vRest * 700.0) * 0.3;
  float running = limbGrain(vec3(vRest.x * 90.0, vRest.y * 260.0 + uClock * 2.2, vRest.z * 260.0));
  fleshWet = smoothstep(0.86 - 0.44 * uFresh, 1.02 - 0.40 * uFresh, clots * 0.5 + running * 0.5 + 0.35 * (1.0 - vFlesh.x) * uFresh);
  float hard = smoothstep(0.34, 0.60, dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11)));
  float stain = smoothstep(0.50, 0.74, limbGrain(vRest * vec3(38.0, 95.0, 95.0)) * 0.75 + limbGrain(vRest * 260.0) * 0.25 + 0.20 * (1.0 - vFlesh.x));
  fleshWet = mix(fleshWet, stain * 0.62 * uFresh, hard);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.60, 0.45, 0.33), hard * 0.6);
  diffuseColor.rgb *= 0.86 + 0.28 * limbGrain(vRest * 1700.0);
  diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.165, 0.0050, 0.0045), mix(vec3(0.040, 0.0013, 0.0017), vec3(0.17, 0.010, 0.008), hard), clots), fleshWet * 0.9);
  diffuseColor.rgb *= mix(vec3(1.0), mix(vec3(0.92, 0.50, 0.46), vec3(0.98, 0.84, 0.78), hard), uFresh * smoothstep(0.35, 0.75, clots + 0.2));
}
`;

const NORMAL = /* glsl */ `
#include <normal_fragment_maps>
{
  float bump = (limbGrain(vRest * 1500.0) * 0.55 + limbGrain(vRest * 3400.0) * 0.45) * 0.00016 * (1.0 - 0.8 * fleshWet);
  vec3 du = dFdx(-vViewPosition);
  vec3 dv = dFdy(-vViewPosition);
  vec3 r1 = cross(dv, normal);
  vec3 r2 = cross(normal, du);
  float det = dot(du, r1) * faceDirection;
  normal = normalize((abs(det) + 1e-12) * normal - sign(det) * (dFdx(bump) * r1 + dFdy(bump) * r2));
}
vec3 fleshDx = dFdx(normal);
vec3 fleshDy = dFdy(normal);
float fleshSpread = min(0.5 * (dot(fleshDx, fleshDx) + dot(fleshDy, fleshDy)), 0.2);
roughnessFactor = pow(min(pow(mix(fleshTone.a, 0.12, fleshWet), 4.0) + fleshSpread, 1.0), 0.25);
`;

const PHYSICAL = /* glsl */ `
#include <lights_physical_fragment>
material.clearcoat = clamp(0.25 + 0.55 * fleshWet, 0.0, 1.0) * mix(0.2, 1.0, vFlesh.x);
material.clearcoatRoughness = clamp(0.16 + fleshSpread * 1.6, 0.05, 1.0);
`;

const AFTER = /* glsl */ `
#include <aomap_fragment>
{
  float open = pow(clamp(vFlesh.x, 0.0, 1.0), 1.25);
  reflectedLight.indirectDiffuse *= open;
  reflectedLight.indirectSpecular *= open;
  clearcoatSpecularIndirect *= open;
  reflectedLight.directDiffuse *= mix(0.45, 1.0, open);
  reflectedLight.directSpecular *= mix(0.25, 1.0, open);
}
`;

export const createFleshMaterial = (clock: IUniform<number>, fresh: IUniform<number>): MeshPhysicalMaterial => {
  const material = new MeshPhysicalMaterial({ vertexColors: true, metalness: 0, roughness: 1, clearcoat: 1, clearcoatRoughness: 0.1, ior: 1.42, side: DoubleSide });
  material.defines = { ...material.defines, CLOSE_SKIN: '', CHASE: 1 };

  return useAtmosphere(
    material,
    (shader) => {
      Object.assign(shader.uniforms, { uClock: clock, uFresh: fresh });
      shader.vertexShader = shader.vertexShader.replace('#include <common>', PARS).replace('#include <begin_vertex>', '#include <begin_vertex>\nvFlesh = _flesh;\nvRest = position;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', COMMON)
        .replace('#include <color_fragment>', SURFACE)
        .replace('#include <normal_fragment_maps>', NORMAL)
        .replace('#include <lights_physical_fragment>', PHYSICAL)
        .replace('#include <lights_fragment_maps>', DIM)
        .replace('#include <aomap_fragment>', AFTER);
    },
    'ride-flesh',
  );
};

export const DIM = /* glsl */ `
#include <lights_fragment_maps>
radiance *= 0.22;
clearcoatRadiance *= 0.26;
`;

const LIP_VERTEX = /* glsl */ `
#include <common>
attribute vec4 lip;
varying vec4 vLip;
varying vec3 vPlace;
${LIMB_NOISE}
${LIMB_PLACE}
`;

const LIP_BEGIN = /* glsl */ `
float lipFolded;
float lipAlong = uCut + lip.x;
transformed = limbPlace(lipAlong, lip.y, 0.0, lip.z, LIMB_SIDE, lipFolded);
vec3 lipAside = limbPlace(lipAlong + 0.0008, lip.y, 0.0, lip.z, LIMB_SIDE, lipFolded) - transformed;
vec3 lipRound = limbPlace(lipAlong, lip.y + 0.02, 0.0, lip.z, LIMB_SIDE, lipFolded) - transformed;
vec3 lipOut = normalize(cross(lipRound, lipAside));
vec3 lipEnd = normalize(lipAside) * LIMB_WAY;
objectNormal = normalize(lipOut * normal.x + lipEnd * normal.y);
vNormal = normalize(normalMatrix * objectNormal);
vLip = lip;
vPlace = transformed;
`;

const LIP_COLOR = /* glsl */ `
#include <color_fragment>
{
  float weave = 0.6 + 0.4 * sin(vLip.y * 260.0) * sin(vLip.x * 5200.0);
  vec3 hide = vec3(0.098, 0.074, 0.058) * (0.45 + 0.9 * limbGrain(vPlace * 1700.0));
  vec3 lining = vec3(0.034, 0.036, 0.040) * weave;
  float grain = limbNoise(vec2(vLip.x * 1500.0, vLip.y * 60.0)) * 0.6 + limbGrain(vPlace * 2600.0) * 0.4;
  diffuseColor.rgb = mix(hide, lining, smoothstep(0.35, 0.65, vLip.w));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.013, 0.0135, 0.015) * (0.5 + grain), step(vLip.w, -0.5));
  lipGore = smoothstep(0.30, 0.52, uBleed * 0.95 - limbGrain(vPlace * 210.0) * 0.55 + 0.05 - (vLip.w < -0.5 ? 0.30 : 0.0)) * step(0.001, uBleed);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.050, 0.0018, 0.0021), lipGore * 0.9);
}
`;

export const createLipMaterial = (torn: boolean, shared: LimbUniforms, cut: IUniform<number>): MeshPhysicalMaterial => {
  const material = new MeshPhysicalMaterial({ metalness: 0, roughness: 0.8, clearcoat: 0.01, clearcoatRoughness: 0.12, side: DoubleSide });
  material.defines = { ...material.defines, CHASE: 1, LIMB_SIDE: torn ? '1.0' : '0.0', LIMB_WAY: torn ? '-1.0' : '1.0' };

  return useAtmosphere(
    material,
    (shader) => {
      Object.assign(shader.uniforms, shared, { uCut: cut });
      shader.vertexShader = shader.vertexShader.replace('#include <common>', LIP_VERTEX).replace('#include <begin_vertex>', `#include <begin_vertex>\n${LIP_BEGIN}`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec4 vLip;\nvarying vec3 vPlace;\nuniform float uBleed;\nfloat lipGore = 0.0;\n${LIMB_NOISE}`)
        .replace('#include <color_fragment>', LIP_COLOR)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(vLip.w < -0.5 ? 0.42 : 0.85, 0.15, lipGore);')
        .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat = lipGore * 0.7;')
        .replace('#include <lights_fragment_maps>', DIM);
    },
    `ride-lip-${torn ? 'torn' : 'still'}`,
  );
};
