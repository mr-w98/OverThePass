import { CustomBlending, DoubleSide, DynamicDrawUsage, Float32BufferAttribute, GLSL3, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, OneFactor, OneMinusSrcAlphaFactor, Quaternion, ShaderMaterial, Vector3 } from 'three';
import { Random } from '../../core/math';
import { atmosphere } from '../../render/atmosphere';

export enum Grit {
  Glass = 0,
  Plastic = 1,
  Metal = 2,
  Water = 3,
}

interface Speck {
  life: number;
  kind: Grit;
  size: number;
  spin: number;
  seed: number;
  readonly place: Vector3;
  readonly pace: Vector3;
  readonly turn: Quaternion;
  readonly axis: Vector3;
}

const MOST = 144;
const LASTING = 0.95;
const TOO_NEAR = 0.075;
const DRAG: Record<Grit, number> = {
  [Grit.Glass]: 1.5,
  [Grit.Plastic]: 1.7,
  [Grit.Metal]: 0.8,
  [Grit.Water]: 3.4,
};

const VERTEX = /* glsl */ `
in vec3 aCorner;
in vec4 aPlace;
in vec4 aTurn;
in vec4 aPace;
out vec3 vFacing;
out vec3 vToward;
out vec3 vCorner;
flat out float vKind;
flat out float vSeed;

void main() {
  vKind = floor(aPace.w);
  vSeed = fract(aPace.w);
  vCorner = aCorner;
  vec3 shape = vKind > 2.5 ? vec3(0.45, 4.0, 0.45) : vec3(1.0, vKind > 0.5 ? 1.6 : 0.7, mix(0.3, 1.05, vSeed));
  vec3 bent = position * shape;
  vec3 local = bent + 2.0 * cross(aTurn.xyz, cross(aTurn.xyz, bent) + aTurn.w * bent);
  vec3 flat_ = normalize(normal / shape);
  vFacing = mat3(modelMatrix) * (flat_ + 2.0 * cross(aTurn.xyz, cross(aTurn.xyz, flat_) + aTurn.w * flat_));
  float quick = length(aPace.xyz);
  vec3 along = aPace.xyz / max(quick, 0.01);
  vec3 place = aPlace.xyz + local * aPlace.w + along * (dot(local, along) * min(quick / 110.0, 0.09));
  vec4 seen = modelMatrix * vec4(place, 1.0);
  vToward = cameraPosition - seen.xyz;
  gl_Position = projectionMatrix * viewMatrix * seen;
}
`;

const FRAGMENT = /* glsl */ `
in vec3 vFacing;
in vec3 vToward;
in vec3 vCorner;
flat in float vKind;
flat in float vSeed;
out vec4 outColor;
uniform vec3 uAmbientSky;
uniform vec3 uHorizon;

void main() {
  vec3 view = normalize(vToward);
  vec3 n = normalize(vFacing);
  if (dot(n, view) < 0.0) n = -n;

  vec3 bounced = reflect(-view, n);
  float edge = pow(1.0 - max(dot(n, view), 0.0), 3.0);
  float glint = pow(max(dot(bounced, normalize(vec3(0.15, 0.82, -0.55))), 0.0), 22.0) + 0.6 * pow(max(bounced.z * -0.9 + bounced.y * 0.3, 0.0), 30.0);
  vec3 sky = uHorizon * smoothstep(-0.25, 0.7, bounced.y);
  float least = min(vCorner.x, min(vCorner.y, vCorner.z));
  float broken = 1.0 - smoothstep(0.0, max(fwidth(least) * 1.6, 0.035), least);
  float clear = vKind > 2.5 ? smoothstep(0.24, 0.6, length(vToward)) : smoothstep(0.09, 0.32, length(vToward));
  vec4 look;

  if (vKind < 0.5) {
    float silver = mix(0.18, 0.7, step(0.45, fract(vSeed * 7.3))) * (0.45 + 0.75 * vCorner.x);
    look = vec4(sky * (silver + 0.9 * edge + 1.1 * broken) + uHorizon * glint * 9.0, 0.1 + 0.55 * silver + 0.5 * broken);
  } else if (vKind < 1.5) {
    look = vec4(uAmbientSky * 0.055 + sky * (0.12 + edge) + uHorizon * glint * 1.4, 1.0);
  } else if (vKind < 2.5) {
    look = vec4(sky * 0.8 + uHorizon * glint * 7.0 + uAmbientSky * 0.08, 1.0);
  } else {
    look = vec4(sky * (0.3 + 0.9 * edge) + uHorizon * glint * 1.6, 0.12 + 0.3 * edge);
  }

  outColor = look * mix(0.12, 1.0, clear);
}
`;

const OUTLINE = [
  [-0.9, -0.55],
  [1, -0.2],
  [-0.15, 0.95],
] as const;
const THICK = 0.075;

const splinter = (): { places: number[]; normals: number[]; corners: number[] } => {
  const places: number[] = [];
  const normals: number[] = [];
  const corners: number[] = [];

  for (const up of [1, -1]) {
    const order = up > 0 ? [0, 2, 1] : [0, 1, 2];

    for (const i of order) {
      places.push(OUTLINE[i][0], THICK * up, OUTLINE[i][1]);
      normals.push(0, up, 0);
      corners.push(i === 0 ? 1 : 0, i === 1 ? 1 : 0, i === 2 ? 1 : 0);
    }
  }

  OUTLINE.forEach(([x, z], i) => {
    const [nextX, nextZ] = OUTLINE[(i + 1) % 3];
    const length = Math.hypot(nextX - x, nextZ - z);
    const side = [(nextZ - z) / length, 0, (x - nextX) / length];

    for (const [px, py, pz] of [[x, -1, z], [x, 1, z], [nextX, 1, nextZ], [x, -1, z], [nextX, 1, nextZ], [nextX, -1, nextZ]]) {
      places.push(px, THICK * py, pz);
      normals.push(...side);
      corners.push(0, 0, 0);
    }
  });

  return { places, normals, corners };
};

const gap = new Vector3();
const step = new Quaternion();

export class Splinters {
  readonly root = new Group();

  private readonly specks: Speck[] = Array.from({ length: MOST }, () => ({
    life: 0,
    kind: Grit.Glass,
    size: 0,
    spin: 0,
    seed: 0,
    place: new Vector3(),
    pace: new Vector3(),
    turn: new Quaternion(),
    axis: new Vector3(0, 1, 0),
  }));

  private readonly random = new Random(4177);
  private readonly geometry = new InstancedBufferGeometry();
  private readonly buffers: InstancedBufferAttribute[];
  private readonly mesh: Mesh;
  private next = 0;
  private count = 0;

  constructor() {
    const { places, normals, corners } = splinter();
    this.geometry.setAttribute('position', new Float32BufferAttribute(places, 3));
    this.geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3));
    this.geometry.setAttribute('aCorner', new Float32BufferAttribute(corners, 3));
    this.buffers = ['aPlace', 'aTurn', 'aPace'].map((name) => {
      const buffer = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
      buffer.setUsage(DynamicDrawUsage);
      this.geometry.setAttribute(name, buffer);

      return buffer;
    });
    this.geometry.instanceCount = 0;
    const material = new ShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: { uAmbientSky: atmosphere.uAmbientSky, uHorizon: atmosphere.uHorizon },
      transparent: true,
      side: DoubleSide,
      depthWrite: false,
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
      blendSrcAlpha: OneFactor,
      blendDstAlpha: OneMinusSrcAlphaFactor,
    });
    this.mesh = new Mesh(this.geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 30;
    this.root.add(this.mesh);
  }

  get flying(): number {
    return this.count;
  }

  throw(kind: Grit, from: Readonly<Vector3>, pace: Readonly<Vector3>, spread: number, size: number, scatter = 0.02): void {
    const { random } = this;
    const speck = this.specks[this.next];
    this.next = (this.next + 1) % MOST;
    speck.life = LASTING * random.range(0.7, 1);
    speck.kind = kind;
    speck.size = size;
    speck.seed = random.range(0.05, 0.95);
    speck.spin = kind === Grit.Water ? 0 : random.range(8, 34);
    speck.place.set(random.range(-1, 1), random.range(-1, 1), random.range(-1, 1)).multiplyScalar(scatter).add(from);
    speck.pace.set(random.range(-1, 1), random.range(-1, 1), random.range(-1, 1)).multiplyScalar(spread).add(pace);
    speck.turn.set(random.range(-1, 1), random.range(-1, 1), random.range(-1, 1), random.range(0.1, 1)).normalize();
    speck.axis.set(random.range(-1, 1), random.range(-1, 1), random.range(0.1, 1)).normalize();
  }

  update(position: Readonly<Vector3>, yaw: number, eye: Readonly<Vector3>, speed: number, dt: number): void {
    const [places, turns, paces] = this.buffers;
    let count = 0;
    this.root.position.copy(position);
    this.root.rotation.set(0, yaw, 0);

    for (const speck of this.specks) {
      if (speck.life <= 0) continue;

      const { place, pace, turn, axis, kind } = speck;
      const pull = 1 - Math.exp(-DRAG[kind] * dt);
      speck.life -= dt;
      pace.x -= pace.x * pull;
      pace.y -= pace.y * pull + 9.81 * dt;
      pace.z += (speed * 0.85 - pace.z) * pull;
      place.addScaledVector(pace, dt);
      turn.premultiply(step.setFromAxisAngle(axis, speck.spin * dt)).normalize();
      if (place.z > 0.9 || gap.subVectors(place, eye).length() < TOO_NEAR) speck.life = 0;
      if (speck.life <= 0) continue;

      places.setXYZW(count, place.x, place.y, place.z, speck.size);
      turns.setXYZW(count, turn.x, turn.y, turn.z, turn.w);
      paces.setXYZW(count, pace.x, pace.y, pace.z, kind + speck.seed);
      count++;
    }

    this.count = count;
    this.geometry.instanceCount = count;
    if (count === 0) return;

    for (const buffer of this.buffers) {
      buffer.clearUpdateRanges();
      buffer.addUpdateRange(0, count * 4);
      buffer.needsUpdate = true;
    }
  }

  clear(): void {
    for (const speck of this.specks) {
      speck.life = 0;
    }

    this.count = 0;
    this.geometry.instanceCount = 0;
  }

  dispose(): void {
    this.geometry.dispose();
    (this.mesh.material as ShaderMaterial).dispose();
  }
}
