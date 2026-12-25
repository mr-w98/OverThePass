import { AdditiveBlending, BufferAttribute, DynamicDrawUsage, GLSL3, InstancedBufferAttribute, InstancedBufferGeometry, Matrix4, Mesh, ShaderMaterial, Vector3, Vector4 } from 'three';
import { hash2, lerp, smoothstep } from '../../core/math';
import { ATMOSPHERE_FUNCTIONS, ATMOSPHERE_PARS, atmosphere } from '../../render/atmosphere';
import { MODEL_INDEX } from './models';
import type { PropChunkData } from './propJobs';
import { RoadsideProps } from './RoadsideProps';

const VERTEX = /* glsl */ `
in vec4 aLamp;
in float aShaft;
in float aSpread;
out vec2 vQuad;
out float vLight;
out float vHaze;
out float vWide;
flat out float vShaft;
${ATMOSPHERE_PARS}
${ATMOSPHERE_FUNCTIONS}

void main() {
  vec3 center = (modelMatrix * vec4(aLamp.xyz, 1.0)).xyz;
  vec3 ray = center - cameraPosition;
  float range = length(ray);
  float optical = stormExtinction(cameraPosition, ray / range, range);
  vQuad = position.xy;
  vShaft = aShaft;
  vWide = 1.0;
  vHaze = clamp(optical * 0.45, 0.0, 1.0);
  vLight = aLamp.w * exp(-optical * 0.75);

  if (aShaft > 0.5) {
    vec3 side = normalize(vec3(-ray.z, 0.0, ray.x));
    float down = 0.5 - position.y * 0.5;
    vWide = mix(0.16, 3.5, down);
    vQuad.x *= vWide;
    vec3 place = center + side * vQuad.x - vec3(0.0, down * 7.6, 0.0);
    vLight *= smoothstep(4.0, 14.0, range);
    gl_Position = projectionMatrix * viewMatrix * vec4(place, 1.0);
    return;
  }

  float size = max(1.3 + vHaze * 4.2, range * 0.02) * aSpread;
  vec4 view = viewMatrix * vec4(center, 1.0);
  view.xy += position.xy * size;
  view.z += min(0.25, range * 0.1);
  gl_Position = projectionMatrix * view;
}
`;

const FRAGMENT = /* glsl */ `
in vec2 vQuad;
in float vLight;
in float vHaze;
in float vWide;
flat in float vShaft;
out vec4 outColor;
uniform float uTime;
uniform sampler2D uNoise;

void main() {
  vec3 tint = vec3(0.7, 0.88, 0.9);

  if (vShaft > 0.5) {
    float down = 0.5 - vQuad.y * 0.5;
    float aside = vQuad.x / max(vWide, 0.01);
    float across = max(1.0 - aside * aside, 0.0);
    float rain = textureLod(uNoise, vec2(vQuad.x * 0.11, vQuad.y * 0.03 + uTime * 0.21), 0.0).b;
    float body = across * across * exp(-down * 2.1) * smoothstep(1.0, 0.72, down);
    outColor = vec4(tint * body * (0.55 + 0.9 * rain) * (0.05 + 0.09 * vHaze) * vLight, 1.0);
    return;
  }

  float r = length(vQuad);
  float edge = clamp(1.0 - r, 0.0, 1.0);
  float core = exp(-r * r * mix(260.0, 420.0, vHaze));
  float halo = edge * edge * (0.03 + 0.11 / (1.0 + r * r * 34.0));
  outColor = vec4(tint * (core * 2.2 + halo * (0.8 + vHaze * 2.0)) * vLight, 1.0);
}
`;

const HEAD = new Vector3(-1.72, 7.86, 0);
const CAPACITY = 14;
const SPACING = 82;
const GLOW_STRIDE = 5;
const BULB = 2;
const OFF_ROAD = 9;
const LURE_SPREAD = 1.6;
const LURE_POWER = 1.75;
const FATES = [0.3, 0.95, 0.16, 0.6, 0];

export interface StreetLamp {
  readonly at: Vector3;
  readonly fate: number;
  readonly phase: number;
  readonly lure: boolean;
  power: number;
}

export class StreetLamps extends RoadsideProps {
  readonly street: StreetLamp[] = [];
  readonly eaves: Vector4[] = [];

  private readonly rows = new Map<number, StreetLamp[]>();
  private readonly roofs = new Map<number, Vector4[]>();
  private readonly pose = new Matrix4();
  private readonly geometry = new InstancedBufferGeometry();
  private readonly spots = new InstancedBufferAttribute(new Float32Array(CAPACITY * 8), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
  private readonly spreads = new InstancedBufferAttribute(new Float32Array(CAPACITY * 2).fill(1), 1).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
  private readonly halo: Mesh;

  constructor(...given: ConstructorParameters<typeof RoadsideProps>) {
    super(...given);
    const { geometry } = this;
    geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    geometry.setAttribute('aLamp', this.spots);
    geometry.setAttribute('aSpread', this.spreads);
    geometry.setAttribute('aShaft', new InstancedBufferAttribute(Float32Array.from({ length: CAPACITY * 2 }, (_, i) => i % 2), 1));
    geometry.instanceCount = 0;

    const material = new ShaderMaterial({ glslVersion: GLSL3, vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { ...atmosphere }, transparent: true, depthWrite: false, side: 2, forceSinglePass: true, blending: AdditiveBlending });
    this.halo = new Mesh(geometry, material);
    this.halo.frustumCulled = false;
    this.halo.matrixAutoUpdate = false;
    this.halo.renderOrder = 8;
    this.halo.visible = false;
    this.group.add(this.halo);
  }

  override attach(index: number, data: PropChunkData): void {
    super.attach(index, data);
    const row: StreetLamp[] = [];
    const { origin } = this.course;

    for (let i = 0; i < data.models.length; i++) {
      if (data.models[i] !== MODEL_INDEX.polelamp) continue;

      const p = data.poses.subarray(i * 12, i * 12 + 12);
      this.pose.set(p[0], p[3], p[6], p[9] + data.originX - origin.x, p[1], p[4], p[7], p[10] + data.originY, p[2], p[5], p[8], p[11] + data.originZ - origin.z, 0, 0, 0, 1);
      const turn = Math.round(data.places[i] / SPACING);
      const lure = this.lures(this.pose.elements[12], this.pose.elements[14], data.places[i]);
      row.push({ at: HEAD.clone().applyMatrix4(this.pose), fate: lure ? LURE_POWER : FATES[((turn % FATES.length) + FATES.length) % FATES.length], phase: hash2(turn, 5, 733), lure, power: 0 });
    }

    if (row.length > 0) this.rows.set(index, row);
    if (data.shelter) this.roofs.set(index, this.bulbsOf(data, data.shelter.glows));
    if (row.length > 0 || data.shelter) this.collect();
  }

  override detach(index: number): void {
    super.detach(index);
    const lit = this.rows.delete(index);
    if (this.roofs.delete(index) || lit) this.collect();
  }

  override shift(dx: number, dy: number, dz: number): void {
    super.shift(dx, dy, dz);

    for (const { at } of this.street) {
      at.x += dx;
      at.y += dy;
      at.z += dz;
    }

    for (const bulb of this.eaves) {
      bulb.x += dx;
      bulb.y += dy;
      bulb.z += dz;
    }
  }

  private lures(x: number, z: number, s: number): boolean {
    return Math.abs(this.course.project(x, z, s).d) > OFF_ROAD && this.course.detourAt(s) !== null;
  }

  private bulbsOf(data: PropChunkData, glows: Float32Array): Vector4[] {
    const { origin } = this.course;
    const bulbs: Vector4[] = [];

    for (let at = 0; at < glows.length; at += GLOW_STRIDE) {
      if (glows[at + 4] > BULB) bulbs.push(new Vector4(glows[at] + data.originX - origin.x, glows[at + 1] + data.originY, glows[at + 2] + data.originZ - origin.z, 1));
    }

    return bulbs;
  }

  private collect(): void {
    this.street.length = 0;
    this.eaves.length = 0;

    for (const roof of this.roofs.values()) {
      this.eaves.push(...roof);
    }

    for (const row of this.rows.values()) {
      this.street.push(...row);
    }
  }

  kindle(gloom: number, time: number): void {
    this.halo.visible = gloom > 0 && this.street.length > 0;
    if (!this.halo.visible) return;

    const on = smoothstep(0, 0.4, gloom);
    const fading = smoothstep(0.34, 0.68, gloom);
    const spots = this.spots.array as Float32Array;
    const spreads = this.spreads.array as Float32Array;
    const count = Math.min(CAPACITY, this.street.length);

    for (let i = 0; i < count; i++) {
      const lamp = this.street[i];
      const { x, y, z } = lamp.at;
      const sag = lamp.lure ? 1 : 1 - 0.16 * (0.5 + 0.5 * Math.sin(time * (0.7 + lamp.phase) + lamp.phase * 40)) * fading;
      lamp.power = on * lerp(0.9, lamp.fate, fading) * sag;

      for (let copy = 0; copy < 2; copy++) {
        const at = i * 8 + copy * 4;
        spots[at] = x;
        spots[at + 1] = y;
        spots[at + 2] = z;
        spots[at + 3] = lamp.power;
        spreads[i * 2 + copy] = lamp.lure ? LURE_SPREAD : 1;
      }
    }

    this.geometry.instanceCount = count * 2;
    this.spots.needsUpdate = true;
    this.spreads.needsUpdate = true;
  }
}
