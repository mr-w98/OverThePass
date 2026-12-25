import { DoubleSide, FrontSide, Group, Matrix4, Mesh, MeshPhysicalMaterial, Vector2, Vector3, Vector4 } from 'three';
import { useAtmosphere } from '../../../render/atmosphere';
import type { Frame } from '../frame';
import type { CoatMaps, RideAssets } from './library';
import { LIMB_NOISE } from './sleeve';

export const HINGE = 0.118;

export interface MawPose {
  upper: number;
  lower: number;
  squeeze: number;
  squeezeAt: number;
  squeezeWide: number;
  open: number;
  hull: number;
  strain: number;
  snapped: number;
}

const BEND = /* glsl */ `
uniform vec2 uJaws;
uniform vec3 uSqueeze;
uniform vec3 uTongue[6];
uniform float uClock;
uniform float uStrain;
uniform vec2 uHull;
uniform mat4 uMawHead;
uniform mat4 uHeadMaw;

vec3 mawJaw(vec3 spot, float jaw) {
  float angle = jaw > 0.0 ? uJaws.x * jaw : uJaws.y * jaw;
  float c = cos(angle);
  float s = sin(angle);
  vec2 arm = spot.zy - vec2(${HINGE.toFixed(3)}, 0.0);

  return vec3(spot.x, arm.y * c - arm.x * s, arm.x * c + arm.y * s + ${HINGE.toFixed(3)});
}

vec3 mawDrape(vec3 spot) {
  if (uHull.x <= 0.0) return spot;

  vec3 own = (uMawHead * vec4(spot, 1.0)).xyz;
  float deep = own.z + 0.1062;
  if (deep <= 0.0 || own.z > 0.16) return spot;

  vec2 room = vec2(0.106 * pow(clamp(deep / 0.1235, 0.0004, 1.0), 0.45), 0.118) * uHull.x;
  vec2 share = abs(own.xy) / room;
  float held = pow(pow(share.x, 6.0) + pow(share.y, 6.0) + 1e-9, 1.0 / 6.0);
  float freed = 0.5 * (held + 1.0 + sqrt((held - 1.0) * (held - 1.0) + 0.0016));
  own.xy *= freed / held;

  return (uHeadMaw * vec4(own, 1.0)).xyz;
}

vec3 mawPlace(vec3 spot, float jaw, float torn) {
#ifdef MAW_TONGUE
  float at = clamp(spot.z / 0.2, 0.0, 0.9999) * 5.0;
  int i = int(floor(at));
  float t = at - float(i);
  vec3 a = i > 0 ? uTongue[i - 1] : uTongue[0] * 2.0 - uTongue[1];
  vec3 b = uTongue[i];
  vec3 c = uTongue[i + 1];
  vec3 d = i < 4 ? uTongue[i + 2] : uTongue[5] * 2.0 - uTongue[4];
  vec3 middle = 0.5 * (2.0 * b + (c - a) * t + (2.0 * a - 5.0 * b + 4.0 * c - d) * t * t + (3.0 * b - a - 3.0 * c + d) * t * t * t);
  vec3 along = normalize(0.5 * ((c - a) + 2.0 * (2.0 * a - 5.0 * b + 4.0 * c - d) * t + 3.0 * (3.0 * b - a - 3.0 * c + d) * t * t));
  vec3 across = normalize(cross(along, vec3(0.0, 1.0, 0.0)) * -1.0);
  vec3 above = normalize(cross(along, across));
  float ripple = 1.0 + 0.07 * sin(spot.z * 70.0 - uClock * 5.0);
  spot = middle + across * spot.x + above * spot.y * ripple;
#else
  spot = mawJaw(spot, jaw);
#endif
#ifdef MAW_WALL
  if (torn > 0.0) {
    float f = 0.5 - 0.5 * jaw;
    spot.xy *= 1.0 - (0.10 + 0.20 * uStrain) * sin(f * 3.14159265);
    spot.z -= uStrain * 0.012 * sin(f * 3.14159265);
  }
#endif
  float near = exp(-pow((spot.z - uSqueeze.y) / uSqueeze.z, 2.0));
  float beat = 0.014 * sin(uClock * 5.2 - spot.z * 34.0) * smoothstep(0.05, 0.14, spot.z);
  spot.xy = spot.xy * (1.0 - uSqueeze.x * near - beat);
#if defined(MAW_TEETH) || defined(MAW_GUT)
  return spot;
#else
  return mawDrape(spot);
#endif
}
`;

const VERTEX_PARS = /* glsl */ `
#include <common>
attribute vec4 _maw;
varying vec3 vMaw;
varying vec4 vPart;
${BEND}
`;

const VERTEX_NORMAL = /* glsl */ `
#include <beginnormal_vertex>
float mawJawAt = _maw.x * 2.0 - 1.0;
float mawTorn = step(0.9, _maw.w) * step(_maw.z, 0.01);
vec3 mawSpot = mawPlace(position, mawJawAt, mawTorn);
vec3 mawSide = normalize(abs(objectNormal.y) < 0.9 ? cross(objectNormal, vec3(0.0, 1.0, 0.0)) : cross(objectNormal, vec3(1.0, 0.0, 0.0)));
vec3 mawOver = cross(objectNormal, mawSide);
vec3 mawTurned = cross(mawPlace(position + mawSide * 0.0008, mawJawAt, mawTorn) - mawSpot, mawPlace(position + mawOver * 0.0008, mawJawAt, mawTorn) - mawSpot);
float mawSpread0 = length(mawTurned);
objectNormal = mawSpread0 > 1e-12 ? mawTurned / mawSpread0 : objectNormal;
`;

const VERTEX_BEGIN = /* glsl */ `
vec3 transformed = mawSpot;
vMaw = mawSpot;
vPart = _maw;
`;

const PARS = /* glsl */ `
#include <common>
varying vec3 vMaw;
varying vec4 vPart;
uniform mat4 uMawIn;
uniform vec4 uHole;
uniform vec3 uOutside;
uniform float uClock;
uniform float uSlaver;
uniform mat4 uMawHead;
uniform float uSnapped;
${LIMB_NOISE}
float mawThin = 0.0;
float mawWet = 0.0;
float mawOpen = 1.0;
float mawPress = 0.0;
`;

const COLOR = /* glsl */ `
{
  vec3 own = (uMawHead * vec4(vMaw, 1.0)).xyz;
  float wide = abs(own.x);
  mawPress = 1.0 - smoothstep(0.0008, 0.011, -(own.z + 0.1062 - wide * wide * (5.4 + 58.0 * wide)));
#ifdef MAW_WALL
  if (vPart.w < 0.01 && vMapUv.y < 0.5) {
    float corner = smoothstep(0.62, 0.25, abs(sin(vMapUv.x * 6.2831853)));
    float frayed = limbNoise(vec2(vMapUv.x * 95.0, 1.0)) * 0.6 + limbNoise(vec2(vMapUv.x * 330.0, 5.0)) * 0.4;
    if (vMapUv.y * 2.0 < (0.02 + 0.11 * frayed) * corner) discard;
  }
  if (vPart.w > 0.9 && vPart.z < 0.01) {
    float late = uSnapped * 1.25 - vPart.y;
    float gap = smoothstep(0.0, 0.16, late) * 0.80;
    if (abs(vPart.x * 2.0 - 1.0) + (limbNoise(vec2(vMapUv.x * 420.0, 3.0)) - 0.5) * 0.18 < gap) discard;
  }
#endif
}
#include <map_fragment>
{
  vec3 orm = texture2D(roughnessMap, vRoughnessMapUv).rgb;
  mawThin = orm.b;
  mawOpen = orm.r;
  float runs = limbNoise(vec2(vMaw.x * 210.0 + vMaw.z * 60.0, vMaw.y * 34.0 + uClock * 0.7)) * 0.6 + limbNoise(vec2(vMaw.x * 480.0, vMaw.y * 80.0 + uClock * 1.3 + vMaw.z * 90.0)) * 0.4;
  mawWet = smoothstep(0.44, 0.70, runs) * uSlaver;
#ifndef MAW_TEETH
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.9 + vec3(0.022, 0.012, 0.010), mawPress * 0.5);
  mawWet = max(mawWet, mawPress * 0.8);
#endif
}
`;

const METAL = /* glsl */ `
float metalnessFactor = 0.0;
`;

const ROUGH = /* glsl */ `
#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.11, mawWet * 0.8);
`;

const NORMAL = /* glsl */ `
#include <normal_fragment_maps>
vec3 mawDx = dFdx(normal);
vec3 mawDy = dFdy(normal);
float mawSpread = min(0.5 * (dot(mawDx, mawDx) + dot(mawDy, mawDy)), 0.2);
roughnessFactor = pow(min(pow(roughnessFactor, 4.0) + mawSpread, 1.0), 0.25);
`;

const PHYSICAL = /* glsl */ `
#include <lights_physical_fragment>
material.clearcoat = clamp(0.35 + 0.65 * mawWet, 0.0, 1.0) * mawOpen;
material.clearcoatRoughness = clamp(mix(0.16, 0.07, mawWet) + mawSpread, 0.05, 1.0);
`;

const MAPS = /* glsl */ `
#include <lights_fragment_maps>
{
  vec3 turned = normalize(reflect(-geometryViewDir, geometryNormal));
  vec3 ray = normalize((uMawIn * vec4(turned, 0.0)).xyz);
  float reach = (uHole.z - vMaw.z) / min(ray.z, -1e-4);
  vec2 hit = (vMaw.xy + ray.xy * reach - vec2(0.0, uHole.w)) / uHole.xy;
  float through = ray.z < -0.02 ? 1.0 - smoothstep(0.72, 1.25, length(hit)) : 0.0;
  float broken = 0.72 + 0.28 * limbNoise(hit * 5.0 + 3.0);
  vec3 toHole = vec3(vMaw.xy * 0.45, uHole.z) + vec3(0.0, uHole.w, 0.0) - vMaw;
  float away = dot(toHole, toHole);
  vec3 holeWay = normalize((vec4(normalize(toHole), 0.0) * uMawIn).xyz);
  float solid = uHole.x * uHole.y / (uHole.x * uHole.y + away);
  float faced = dot(geometryNormal, holeWay);
  float inside = smoothstep(-0.014, 0.012, vMaw.z);
  vec3 lit = uOutside * solid * pow(clamp((faced + 0.16) / 1.16, 0.0, 1.0), 1.2) * mawOpen * (1.0 - 0.72 * mawPress);
  irradiance = irradiance * mix(0.45, 0.012, inside) + lit * 3.4;
  float slick = 0.22 + 0.78 * mawWet;
  radiance = radiance * mix(0.3, 0.004, inside) + uOutside * through * broken * 1.1 * slick;
  clearcoatRadiance = clearcoatRadiance * mix(0.3, 0.004, inside) + uOutside * through * broken * 1.7 * slick;
  reflectedLight.directDiffuse *= mix(1.0, 0.55 * mawOpen, inside);
  reflectedLight.directSpecular *= mix(1.0, 0.5 * mawOpen, inside);
  float edge = 1.0 - abs(dot(geometryNormal, geometryViewDir));
#ifdef MAW_TEETH
  float against = smoothstep(0.02, -0.004, vMaw.z - 0.118 + sqrt(max(0.0139 - vMaw.x * vMaw.x, 0.0)));
  float glow = mawThin * (0.035 + 1.15 * edge * edge * edge) * mix(0.35, 1.0, smoothstep(0.35, 0.95, vPart.z));
  totalEmissiveRadiance += uOutside * pow(max(material.diffuseColor, vec3(0.0)), vec3(0.75, 1.05, 1.5)) * glow * 1.15 * max(against, 0.55);
#else
  totalEmissiveRadiance += uOutside * solid * material.diffuseColor * mawThin * (0.015 + 0.9 * edge * edge * edge) * clamp(0.35 - faced, 0.0, 1.0) * vec3(1.6, 0.5, 0.35);
#endif
}
`;

const LAMPS_IN = /* glsl */ `
vec3 mawDirect = reflectedLight.directDiffuse;
vec3 mawGloss = reflectedLight.directSpecular;
#include <lights_fragment_end>
{
  float inside = smoothstep(-0.014, 0.012, vMaw.z);
#ifdef MAW_TEETH
  float let = mix(0.8, 0.20 * mawOpen, inside);
#elif defined(MAW_TONGUE)
  float let = mix(1.0, 0.55 * mawOpen * smoothstep(0.10, 0.02, vMaw.z), inside);
#else
  float let = mix(0.8, 0.10 * mawOpen, inside);
#endif
  reflectedLight.directDiffuse = mawDirect + (reflectedLight.directDiffuse - mawDirect) * let;
  reflectedLight.directSpecular = mawGloss + (reflectedLight.directSpecular - mawGloss) * let;
}
`;

export class Maw {
  readonly root = new Group();
  readonly tongue: Vector3[] = Array.from({ length: 6 }, () => new Vector3());

  private readonly uniforms = {
    uJaws: { value: new Vector2() },
    uSqueeze: { value: new Vector3(0, 0.17, 0.05) },
    uTongue: { value: this.tongue },
    uClock: { value: 0 },
    uMawIn: { value: new Matrix4() },
    uHole: { value: new Vector4(0.115, 0.05, -0.004, 0) },
    uOutside: { value: new Vector3(0.2, 0.22, 0.24) },
    uSlaver: { value: 1 },
    uMawHead: { value: new Matrix4() },
    uHeadMaw: { value: new Matrix4() },
    uHull: { value: new Vector2(1, 0) },
    uStrain: { value: 0 },
    uSnapped: { value: 0 },
  };
  private readonly solids: readonly Mesh[];

  constructor({ pieces, coats }: RideAssets) {
    const make = (name: 'teeth' | 'wall' | 'tongue' | 'gut', maps: CoatMaps, define: string): Mesh => {
      const mesh = new Mesh(pieces[name], this.material(maps, define));
      mesh.name = `ride-${name}`;
      mesh.frustumCulled = false;

      return mesh;
    };
    this.solids = [make('teeth', coats.teeth, 'MAW_TEETH'), make('wall', coats.maw, 'MAW_WALL'), make('tongue', coats.maw, 'MAW_TONGUE'), make('gut', coats.maw, 'MAW_GUT')];
    this.root.add(...this.solids);
    this.root.name = 'ride-maw';
    this.root.matrixAutoUpdate = false;
    this.root.visible = false;
  }

  private material(maps: CoatMaps, define: string): MeshPhysicalMaterial {
    const material = new MeshPhysicalMaterial({
      map: maps.color,
      normalMap: maps.normal,
      normalScale: new Vector2(1, 1),
      roughnessMap: maps.orm,
      aoMap: maps.orm,
      roughness: 1,
      metalness: 0,
      clearcoat: 1,
      clearcoatRoughness: 0.1,
      ior: 1.46,
      side: define === 'MAW_WALL' || define === 'MAW_GUT' ? DoubleSide : FrontSide,
    });
    material.defines = { ...material.defines, [define]: '', CHASE: 1, CLOSE_SKIN: '' };

    return useAtmosphere(
      material,
      (shader) => {
        Object.assign(shader.uniforms, this.uniforms);
        shader.vertexShader = shader.vertexShader.replace('#include <common>', VERTEX_PARS).replace('#include <beginnormal_vertex>', VERTEX_NORMAL).replace('#include <begin_vertex>', VERTEX_BEGIN);
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', PARS)
          .replace('#include <map_fragment>', COLOR)
          .replace('#include <metalnessmap_fragment>', METAL)
          .replace('#include <roughnessmap_fragment>', ROUGH)
          .replace('#include <normal_fragment_maps>', NORMAL)
          .replace('#include <lights_physical_fragment>', PHYSICAL)
          .replace('#include <lights_fragment_maps>', MAPS)
          .replace('#include <lights_fragment_end>', LAMPS_IN);
      },
      `ride-${define}`,
    );
  }

  pose(frame: Frame, view: Matrix4, own: Matrix4, pose: MawPose, outside: Vector3, clock: number): void {
    const { uJaws, uSqueeze, uClock, uMawIn, uHole, uOutside } = this.uniforms;
    frame.matrix(this.root.matrix);
    this.root.matrixWorldNeedsUpdate = true;
    uJaws.value.set(pose.upper, pose.lower);
    uSqueeze.value.set(pose.squeeze, pose.squeezeAt, pose.squeezeWide);
    uClock.value = clock;
    uMawIn.value.copy(view);
    this.uniforms.uMawHead.value.copy(own);
    this.uniforms.uHeadMaw.value.copy(own).invert();
    this.uniforms.uHull.value.x = pose.hull;
    this.uniforms.uStrain.value = pose.strain;
    this.uniforms.uSnapped.value = pose.snapped;
    uHole.value.set(0.112, Math.max(0.012, pose.open), -0.002, 0);
    uOutside.value.copy(outside);
  }

  reveal(tongue: boolean, gut: boolean): void {
    this.solids[2].visible = tongue;
    this.solids[3].visible = gut;
  }

  get meshes(): readonly Mesh[] {
    return this.solids;
  }
}
