import { type BufferGeometry, DoubleSide, Mesh, ShaderMaterial, type Vector3 } from 'three';
import { LIMB_NOISE } from './sleeve';

const VERTEX = /* glsl */ `
attribute vec4 _seat;
attribute vec2 _edge;
uniform float uSince;
varying vec3 vFace;
varying vec3 vWay;
varying vec3 vRest;
varying float vEdge;
varying float vSeed;

vec3 shardHash(float n) {
  return fract(sin(vec3(n * 127.1, n * 311.7 + 3.1, n * 74.7 + 9.7)) * 43758.5453);
}

mat3 shardTurn(vec3 axis, float angle) {
  float c = cos(angle);
  float s = sin(angle);
  float t = 1.0 - c;

  return mat3(t * axis.x * axis.x + c, t * axis.x * axis.y + s * axis.z, t * axis.x * axis.z - s * axis.y, t * axis.x * axis.y - s * axis.z, t * axis.y * axis.y + c, t * axis.y * axis.z + s * axis.x, t * axis.x * axis.z + s * axis.y, t * axis.y * axis.z - s * axis.x, t * axis.z * axis.z + c);
}

void main() {
  vec3 seat = _seat.xyz;
  vec3 chance = shardHash(_seat.w * 91.7 + 1.3);
  float late = max(0.0, uSince - length(seat.xy - vec2(0.0, -0.004)) * 0.35 - chance.x * 0.02);
  float light = 1.0 / (0.5 + _edge.y * 45.0);
  vec3 push = vec3(seat.x * 3.0 + (chance.x - 0.5) * 0.7, seat.y * 5.0 + (chance.y - 0.5) * 0.8, 0.9 + 1.7 * chance.z * light);
  vec3 axis = normalize(chance - 0.5 + vec3(0.01));
  mat3 turn = shardTurn(axis, late * (5.0 + 17.0 * chance.y) * light);
  vec3 spot = seat + turn * (position - seat) + push * late * (1.0 - 0.6 * smoothstep(0.0, 0.25, late)) + vec3(0.0, -4.9 * late * late, 0.0);
  vec4 seen = modelViewMatrix * vec4(spot, 1.0);
  vFace = normalize(normalMatrix * (turn * normal));
  vWay = -seen.xyz;
  vRest = position;
  vEdge = _edge.x;
  vSeed = chance.x;
  gl_Position = projectionMatrix * seen;
}
`;

const FRAGMENT = /* glsl */ `
uniform vec3 uOutside;
varying vec3 vFace;
varying vec3 vWay;
varying vec3 vRest;
varying float vEdge;
varying float vSeed;
${LIMB_NOISE}

void main() {
  vec3 face = normalize(vFace);
  vec3 way = normalize(vWay);
  float facing = abs(dot(face, way));
  float rim = pow(1.0 - facing, 4.0);
  vec3 bounced = reflect(-way, face);
  float glint = pow(max(bounced.z * -0.6 + bounced.y * 0.5, 0.0), 6.0);
  float gore = smoothstep(0.66, 0.69, limbNoise(vRest.xy * 170.0 + vSeed * 7.0) * 0.62 + limbNoise(vRest.xy * 520.0) * 0.38);
  float sheen = pow(max(dot(bounced, normalize(vec3(0.35, 0.8, -0.45))), 0.0), 3.0);
  vec3 color = uOutside * (0.03 + 0.75 * rim + 1.7 * glint + 0.55 * sheen);
  float alpha = 0.06 + 0.5 * rim + 0.4 * glint + 0.3 * sheen;
  color = mix(color, uOutside * (0.8 + 1.2 * limbNoise(vRest.xy * 1400.0)), vEdge * 0.75);
  alpha = mix(alpha, 0.85, vEdge);
  float depth = limbNoise(vRest.xy * 150.0 + vSeed * 3.0);
  color = mix(color, uOutside * (mix(vec3(0.050, 0.0016, 0.0016), vec3(0.012, 0.0004, 0.0006), depth) * (0.4 + 1.2 * facing) + vec3(0.5, 0.42, 0.42) * glint + vec3(0.10, 0.02, 0.02) * rim), gore * 0.92);
  alpha = max(alpha, gore * 0.72);
  gl_FragColor = vec4(color, clamp(alpha, 0.0, 1.0));
}
`;

export class Shards {
  readonly mesh: Mesh;
  private readonly since = { value: 0 };

  constructor(geometry: BufferGeometry, outside: { value: Vector3 }) {
    this.mesh = new Mesh(geometry, new ShaderMaterial({ uniforms: { uSince: this.since, uOutside: outside }, vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, premultipliedAlpha: true, depthWrite: true, side: DoubleSide }));
    this.mesh.name = 'ride-shards';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 21;
    this.mesh.visible = false;
  }

  fly(since: number): void {
    this.mesh.visible = since >= 0 && since < 0.8;
    this.since.value = Math.max(0, since);
  }
}
