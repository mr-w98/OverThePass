import { BufferAttribute, BufferGeometry, DoubleSide, GLSL3, Mesh, ShaderMaterial } from 'three';
import { Random } from '../../core/math';
import { lampUniforms } from '../../render/lamps';

const STRANDS = 15;
const JOINTS = 18;

const VERTEX = /* glsl */ `
in vec4 aRoot;
in vec4 aTrait;
uniform float uShown;
uniform float uSide;
uniform float uSway;
out float vAcross;
out float vAlong;
out float vFade;

vec3 strandAt(float t) {
  float late = aTrait.x;
  float down = t * mix(0.055, 0.15, aTrait.y);
  float whip = sin(uSway * (5.1 + 4.0 * aTrait.z) + late * 19.0 - t * 3.4) * 0.6 + sin(uSway * (11.3 + 5.0 * aTrait.y) + late * 41.0 - t * 5.8) * 0.4;
  vec3 at = aRoot.xyz;
  at.y += (1.0 - uShown) * (0.075 + 0.05 * late) - down;
  at.x += t * t * (0.012 + 0.03 * aTrait.z) + whip * t * t * 0.017;
  at.z += t * t * (0.02 + 0.018 * late) + whip * t * 0.006;
  at.x *= uSide;

  return at;
}

void main() {
  float t = position.y;
  vec3 at = strandAt(t);
  vec3 next = strandAt(t + 0.03);
  vec2 heading = normalize(next.xy / -next.z - at.xy / -at.z + vec2(1e-5));
  float girth = aRoot.w * (1.0 - 0.72 * t);
  at.xy += vec2(-heading.y, heading.x) * position.x * girth;
  vAcross = position.x;
  vAlong = t;
  vFade = uShown;
  gl_Position = uShown > 0.003 ? projectionMatrix * vec4(at, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}
`;

const FRAGMENT = /* glsl */ `
in float vAcross;
in float vAlong;
in float vFade;
out vec4 outColor;
uniform vec4 uTail;

void main() {
  float across = 1.0 - vAcross * vAcross;
  float body = across * smoothstep(1.0, 0.72, vAlong) * min(1.0, vFade * 2.2) * 0.9;
  if (body < 0.004) discard;

  float gleam = pow(max(1.0 - abs(vAcross - 0.3) * 1.6, 0.0), 6.0) * (0.5 + 0.5 * sin(vAlong * 31.0));
  vec3 wet = vec3(0.0026, 0.0028, 0.003) + vec3(0.026, 0.031, 0.034) * gleam + vec3(0.03, 0.002, 0.001) * min(uTail.w, 1.5) * gleam;
  outColor = vec4(wet * body, body);
}
`;

export class Locks {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  private readonly shown = { value: 0 };
  private readonly side = { value: 1 };
  private readonly sway = { value: 0 };

  constructor() {
    const material = new ShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: { uShown: this.shown, uSide: this.side, uSway: this.sway, uTail: lampUniforms.uTail },
      transparent: true,
      premultipliedAlpha: true,
      depthWrite: false,
      side: DoubleSide,
    });
    this.mesh = new Mesh(this.weave(), material);
    this.mesh.name = 'visor-locks';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 60;
  }

  private weave(): BufferGeometry {
    const random = new Random(8123);
    const place: number[] = [];
    const roots: number[] = [];
    const traits: number[] = [];
    const index: number[] = [];

    for (let i = 0; i < STRANDS; i++) {
      const share = i / (STRANDS - 1);
      const depth = random.range(-0.17, -0.105);
      const root = [(0.045 + 0.17 * share + random.range(-0.008, 0.008)) * (depth / -0.13), 0.115 * (depth / -0.13), depth, random.range(0.0004, 0.0013)];
      const trait = [random.next(), random.next(), random.next(), share];

      for (let k = 0; k <= JOINTS; k++) {
        for (const edge of [-1, 1]) {
          place.push(edge, k / JOINTS, 0);
          roots.push(...root);
          traits.push(...trait);
        }

        if (k === JOINTS) continue;

        const at = (i * (JOINTS + 1) + k) * 2;
        index.push(at, at + 1, at + 2, at + 2, at + 1, at + 3);
      }
    }

    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(place), 3));
    geometry.setAttribute('aRoot', new BufferAttribute(new Float32Array(roots), 4));
    geometry.setAttribute('aTrait', new BufferAttribute(new Float32Array(traits), 4));
    geometry.setIndex(index);

    return geometry;
  }

  hang(shown: number, side: number, sway: number): void {
    this.shown.value = shown;
    this.side.value = side >= 0 ? -1 : 1;
    this.sway.value = sway;
    this.mesh.visible = shown > 0.003;
  }
}
