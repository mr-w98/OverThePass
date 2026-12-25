import { BufferAttribute, BufferGeometry, DoubleSide, Matrix4, Mesh, ShaderMaterial, Vector3 } from 'three';
import { atmosphere } from '../../../render/atmosphere';
import type { Frame } from '../frame';

const FLOW = /* glsl */ `
uniform mat4 uFrame;
uniform float uClock;
uniform float uWind;
uniform vec3 uPart;
varying vec3 vAlong;
varying vec3 vSeen;
varying vec2 vLine;
varying float vSeed;

float strandWave(float at) {
  return sin(at) * 0.6 + sin(at * 2.3 + 1.7) * 0.3 + sin(at * 4.1 + 0.4) * 0.1;
}

void strandLay(vec3 spot, vec3 along, float width, float side) {
  vec4 seen = modelViewMatrix * vec4(spot, 1.0);
  vec4 ahead = modelViewMatrix * vec4(spot + along * 0.004, 1.0);
  vec3 way = normalize(ahead.xyz - seen.xyz);
  vec3 across = normalize(cross(way, normalize(seen.xyz)) + vec3(1e-5, 0.0, 0.0));
  vAlong = way;
  vSeen = seen.xyz;
  seen.xyz += across * side * width;
  gl_Position = projectionMatrix * seen;
}
`;

const HAIR_VERTEX = /* glsl */ `
attribute vec3 _own;
attribute vec4 _line;
attribute vec4 _kind;
${FLOW}

vec3 strandHang(vec3 root, vec3 out3, float s, float span, float seed, float clump) {
  float light = 0.55 + 0.6 * seed;
  float beat = uClock * (6.5 + 5.0 * clump) + clump * 40.0;
  vec3 gust = vec3(strandWave(beat - s * 4.2), 0.55 * strandWave(beat * 1.3 + 3.0 - s * 5.0), 0.6 * strandWave(beat * 0.8 + 9.0 - s * 3.6));
  vec3 fine = vec3(strandWave(uClock * 13.0 + seed * 60.0 - s * 9.0), strandWave(uClock * 11.0 + seed * 90.0 - s * 8.0), 0.0);
  vec3 fall = vec3(0.0, -1.0, 0.0) * s * (1.0 - 0.34 * uWind * s);
  vec3 blown = vec3(0.16 * sign(root.x - uPart.x), 0.18, 0.95) * uWind * s * s * (0.55 + 0.5 * light);
  vec3 lifted = out3 * 0.22 * (1.0 - exp(-6.0 * s));
  float lock = fract(clump * 57.31);
  float reach = span * mix(0.42, 1.18, lock) * mix(0.72, 1.0, fract(seed * 91.7));
  float turn = s * mix(5.0, 12.0, lock) + clump * 63.0;
  vec3 kinked = vec3(sin(turn), 0.25 * sin(turn * 1.7 + 2.0), cos(turn * 0.8)) * mix(0.03, 0.085, fract(clump * 23.9)) * smoothstep(0.05, 0.5, s);

  return root + reach * (lifted + fall + blown + kinked + gust * 0.24 * s * s * uWind + fine * 0.05 * s * s);
}

void main() {
  float s = _line.x;
  vec3 spot;
  vec3 along;

  if (_kind.x < 0.5) {
    vec3 root = (uFrame * vec4(position, 1.0)).xyz;
    vec3 out3 = normalize(mat3(uFrame) * normal);
    vec3 own = mat3(uFrame) * _own * (1.0 - 0.82 * smoothstep(0.0, 0.8, s)) * (1.0 + 0.5 * sin(s * 7.0 + _kind.y * 6.0));
    spot = strandHang(root, out3, s, _line.w, _kind.y, _kind.z) + own;
    along = strandHang(root, out3, s + 0.02, _line.w, _kind.y, _kind.z) + own - spot;
  } else {
    spot = (uFrame * vec4(position, 1.0)).xyz;
    along = mat3(uFrame) * _own;
  }

  vLine = vec2(s, _line.y);
  vSeed = _kind.y;
  strandLay(spot, normalize(along + vec3(1e-6)), _line.z * (1.0 - 0.86 * s * s), _line.y);
}
`;

const HAIR_FRAGMENT = /* glsl */ `
uniform vec3 uAmbientSky;
uniform vec3 uGlow;
varying vec3 vAlong;
varying vec3 vSeen;
varying vec2 vLine;
varying float vSeed;

float strandGloss(vec3 along, vec3 half3, float power) {
  float t = dot(along, half3);

  return pow(max(1.0 - t * t, 0.0), power);
}

void main() {
  vec3 way = normalize(-vSeen);
  vec3 sky = normalize((viewMatrix * vec4(0.15, 1.0, 0.35, 0.0)).xyz);
  vec3 front = normalize((viewMatrix * vec4(-0.3, -0.35, -1.0, 0.0)).xyz);
  float round3 = sqrt(max(0.0, 1.0 - vLine.y * vLine.y));
  vec3 base = mix(vec3(0.0045, 0.0038, 0.0036), vec3(0.013, 0.0095, 0.008), vSeed);
  float wet = 0.30 * strandGloss(vAlong, normalize(way + sky), 90.0) + 0.07 * strandGloss(vAlong, normalize(way + sky), 14.0);
  float lit = 0.20 * strandGloss(vAlong, normalize(way + front), 60.0);
  vec3 color = base * (uAmbientSky * 1.2 + uGlow) + (uAmbientSky * wet + uGlow * lit) * (0.35 + 0.65 * round3) * (0.6 + 0.8 * vSeed);
  gl_FragColor = vec4(color, 1.0);
}
`;

const DROOL_VERTEX = /* glsl */ `
attribute vec4 line;
attribute vec4 kind;
uniform float uGrown;
${FLOW}

vec3 droolHang(vec3 root, float s, float span) {
  float beat = uClock * 7.0 + kind.x * 30.0;
  float swing = strandWave(beat - s * 2.4);

  return root + span * (vec3(0.0, -1.0, 0.0) * s * (1.0 - 0.28 * s * uWind) + vec3(0.10 * swing, 0.0, 0.52 * uWind) * s * s);
}

void main() {
  float s = line.x;
  float span = line.w * uGrown * (0.7 + 0.3 * sin(uClock * 1.7 + kind.x * 20.0));
  vec3 root = (uFrame * vec4(position, 1.0)).xyz;
  vec3 spot = droolHang(root, s, span);
  vec3 along = droolHang(root, s + 0.02, span) - spot;
  float neck = mix(1.0, 0.24, smoothstep(0.0, 0.22, s)) + 0.30 * exp(-pow((s - kind.y) * 12.0, 2.0)) + 1.0 * exp(-pow((s - 0.93) * 17.0, 2.0));
  float close = sqrt(max(0.0, 1.0 - pow(max(0.0, (s - 0.93) / 0.07), 2.0)));
  vLine = vec2(s, line.y);
  vSeed = kind.x;
  strandLay(spot, normalize(along + vec3(1e-6)), line.z * neck * close, line.y);
}
`;

const DROOL_FRAGMENT = /* glsl */ `
uniform vec3 uOutside;
uniform vec3 uAmbientSky;
varying vec3 vAlong;
varying vec3 vSeen;
varying vec2 vLine;
varying float vSeed;

void main() {
  float bow = vLine.y;
  float edge = smoothstep(0.55, 0.98, abs(bow));
  float streak = exp(-pow((bow + 0.38) * 7.0, 2.0)) + 0.45 * exp(-pow((bow - 0.55) * 9.0, 2.0));
  vec3 light = uOutside + uAmbientSky * 0.2;
  vec3 tint = mix(vec3(0.80, 0.84, 0.86), vec3(0.85, 0.34, 0.30), smoothstep(0.55, 0.95, vSeed) * 0.7);
  vec3 color = light * tint * (0.05 + 1.15 * streak + 0.10 * (1.0 - edge));
  float alpha = 0.14 + 0.55 * edge + 0.55 * streak;
  float born = smoothstep(0.02, 0.26, vLine.x);
  gl_FragColor = vec4(color * born, clamp(alpha * born, 0.0, 0.92));
}
`;

export class Locks {
  readonly mesh: Mesh;
  private readonly uniforms = {
    uFrame: { value: new Matrix4() },
    uClock: { value: 0 },
    uWind: { value: 0.8 },
    uPart: { value: new Vector3() },
    uGlow: { value: new Vector3() },
    uAmbientSky: atmosphere.uAmbientSky,
  };

  constructor(geometry: BufferGeometry) {
    this.mesh = new Mesh(geometry, new ShaderMaterial({ uniforms: this.uniforms, vertexShader: HAIR_VERTEX, fragmentShader: HAIR_FRAGMENT, side: DoubleSide }));
    this.mesh.name = 'ride-hair';
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  blow(skull: Matrix4, time: number, wind: number, glow: number): void {
    const { uFrame, uClock, uWind, uPart, uGlow } = this.uniforms;
    uFrame.value.copy(skull);
    uClock.value = time;
    uWind.value = wind;
    uPart.value.setFromMatrixPosition(skull);
    uGlow.value.set(0.62, 0.74, 0.9).multiplyScalar(glow);
  }
}

const STRINGS = 15;
const STEPS = 44;

export class Drool {
  readonly mesh: Mesh;
  readonly uniforms = {
    uFrame: { value: new Matrix4() },
    uClock: { value: 0 },
    uWind: { value: 0.5 },
    uPart: { value: new Vector3() },
    uGrown: { value: 0 },
    uOutside: { value: new Vector3() },
    uAmbientSky: atmosphere.uAmbientSky,
  };

  constructor() {
    this.mesh = new Mesh(this.strings(), new ShaderMaterial({ uniforms: this.uniforms, vertexShader: DROOL_VERTEX, fragmentShader: DROOL_FRAGMENT, transparent: true, premultipliedAlpha: true, depthWrite: false, side: DoubleSide }));
    this.mesh.name = 'ride-drool';
    this.mesh.renderOrder = 18;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  private strings(): BufferGeometry {
    const position: number[] = [];
    const line: number[] = [];
    const kind: number[] = [];
    const index: number[] = [];
    let seed = 5;
    const random = (): number => {
      seed = (seed * 16807) % 2147483647;

      return seed / 2147483647;
    };

    for (let i = 0; i < STRINGS; i++) {
      const even = ((i + 0.1 + 0.8 * random()) / STRINGS) * 2 - 1;
      const across = Math.sign(even) * Math.abs(even) ** 0.75;
      const root = [across * 0.074, 0.064 + 0.008 * random(), 0.004 + 0.062 * across * across + 0.006 * random()];
      const span = 0.05 + 0.13 * random() ** 1.8;
      const width = 0.00035 + 0.0008 * random() ** 2;
      const chance = random();
      const bead = 0.35 + 0.4 * random();
      const first = position.length / 3;

      for (let k = 0; k <= STEPS; k++) {
        for (const side of [-1, 1]) {
          position.push(root[0], root[1], root[2]);
          line.push(k / STEPS, side, width, span);
          kind.push(chance, bead, 0, 0);
        }
      }

      for (let k = 0; k < STEPS; k++) {
        const at = first + k * 2;
        index.push(at, at + 1, at + 2, at + 1, at + 3, at + 2);
      }
    }

    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
    geometry.setAttribute('line', new BufferAttribute(new Float32Array(line), 4));
    geometry.setAttribute('kind', new BufferAttribute(new Float32Array(kind), 4));
    geometry.setIndex(index);

    return geometry;
  }

  hang(maw: Frame, grown: number, time: number, wind: number, outside: Vector3): void {
    const { uFrame, uClock, uWind, uGrown, uOutside } = this.uniforms;
    this.mesh.visible = grown > 0.01;
    maw.matrix(uFrame.value);
    uClock.value = time;
    uWind.value = wind;
    uGrown.value = grown;
    uOutside.value.copy(outside);
  }
}
