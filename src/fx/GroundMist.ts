import { BufferAttribute, DoubleSide, DynamicDrawUsage, GLSL3, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, NormalBlending, ShaderMaterial, type Texture, type Vector3 } from 'three';
import { Random, saturate } from '../core/math';
import type { RideState, WeatherState } from '../core/types';
import { createFrame } from '../road/course';
import type { Route } from '../road/route';
import { underChase } from '../render/atmosphere';
import { FX_FUNCTIONS, FX_PARS, FX_SOFT, type FxUniforms } from './fxShared';

const CAPACITY = 64;
const AHEAD = 72;
const BEHIND = 9;
const ASIDE = 17;

const VERTEX = /* glsl */ `
in vec4 aPlace;
in vec4 aForm;
out vec2 vSprite;
out vec2 vLocal;
out vec4 vColor;
out vec3 vPoint;
uniform float uGloom;
#ifdef HAUNTED
uniform vec4 uBolt;
#endif
${FX_PARS}
${FX_FUNCTIONS}

void main() {
  vSprite = vec2(0.0);
  vLocal = position.xy;
  vColor = vec4(0.0);
  vPoint = vec3(0.0);
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);

  if (aForm.z <= 0.001) return;

  vec3 middle = aPlace.xyz - cameraPosition;
  float range = length(middle);
  float near = smoothstep(3.5, 9.0, range) * (1.0 - smoothstep(52.0, 70.0, range));

  if (near <= 0.0) return;

  vec3 across = normalize(vec3(-middle.z, 0.0, middle.x));
  vec3 p = aPlace.xyz + across * position.x * aForm.x + vec3(0.0, (position.y + 0.72) * aForm.y, 0.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);

  float seed = aForm.w;
  float breathe = 0.5 + 0.5 * sin(uClock * (0.35 + 0.3 * seed) + seed * 40.0);
  vec2 tile = vec2(step(0.5, fract(seed * 7.13)), step(0.5, fract(seed * 3.71)));
  vSprite = (tile + position.xy * vec2(fract(seed * 11.0) > 0.5 ? 0.48 : -0.48, 0.48) + 0.5) * 0.5;
  vPoint = p;
  vColor = vec4(stormHaze(middle / range) * 1.03 + headlightAt(p) * (0.42 * uGloom), aForm.z * near * (0.65 + 0.35 * breathe));
#ifdef HAUNTED
  vColor.rgb += vec3(0.79, 0.9, 1.1) * (uBolt.w * 0.02 / (1.0 + range * range * 0.0011));
#endif
}
`;

const FRAGMENT = /* glsl */ `
in vec2 vSprite;
in vec2 vLocal;
in vec4 vColor;
in vec3 vPoint;
out vec4 outColor;
uniform sampler2D uPuffs;
uniform sampler2D uNoise;
uniform sampler2D uSoft;
uniform vec2 uViewport;
uniform vec2 uFogDrift;
${FX_SOFT}

void main() {
  vec4 puff = textureLod(uPuffs, vSprite, 1.5);
  vec2 q = vPoint.xz * (96.0 / 1024.0) - uFogDrift * 0.07;
  float torn = texture(uNoise, q + vPoint.y * 0.05).g * 0.6 + texture(uNoise, vPoint.xz * (256.0 / 1024.0) - uFogDrift * 0.19 + 0.3).r * 0.4;
  vec2 rim = 1.0 - smoothstep(vec2(0.5), vec2(1.0), abs(vLocal));
  float alpha = vColor.a * puff.a * rim.x * rim.y * smoothstep(0.24, 0.72, torn) * smoothstep(0.0, 1.0, sceneGap() * 0.38);

  if (alpha < 0.002) discard;

  outColor = vec4(vColor.rgb * (0.94 + 0.12 * puff.b) * alpha, alpha);
}
`;

export class GroundMist {
  readonly mesh: Mesh;
  private readonly geometry = new InstancedBufferGeometry();
  private readonly place: InstancedBufferAttribute;
  private readonly form: InstancedBufferAttribute;
  private readonly along = new Float64Array(CAPACITY);
  private readonly across = new Float32Array(CAPACITY);
  private readonly random = new Random(611);
  private readonly frame = createFrame();
  private count = CAPACITY;
  private turn = 0;
  private fresh = true;

  constructor(private readonly course: Route, shared: FxUniforms, puffs: Texture) {
    this.place = new InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
    this.form = new InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
    this.geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), 3));
    this.geometry.setIndex([0, 1, 2, 2, 1, 3]);
    this.geometry.setAttribute('aPlace', this.place);
    this.geometry.setAttribute('aForm', this.form);
    this.geometry.instanceCount = CAPACITY;

    const material = new ShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: { ...shared, uPuffs: { value: puffs } },
      transparent: true,
      premultipliedAlpha: true,
      depthWrite: false,
      side: DoubleSide,
      forceSinglePass: true,
      blending: NormalBlending,
    });
    underChase(material);
    this.mesh = new Mesh(this.geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 32;
    this.mesh.matrixAutoUpdate = false;
  }

  setShare(share: number): void {
    this.count = Math.round(CAPACITY * share);
    this.geometry.instanceCount = this.count;
    this.fresh = true;
  }

  update(state: RideState, weather: WeatherState, wind: Vector3, dt: number): void {
    const strength = saturate(weather.film * 0.55 + weather.storm * 0.5 - 0.24 + weather.gustLead * 0.22) * (1 - weather.shelter * 0.6) * (1 - weather.canopy * 0.35 * (1 - weather.gloom)) * (1 - weather.clearing * 0.55) * (1 + 0.55 * weather.gloom);
    this.mesh.visible = strength > 0.02 && this.count > 0;

    if (!this.mesh.visible) return;

    this.course.frameAt(state.s, this.frame);
    const sin = Math.sin(this.frame.yaw);
    const cos = Math.cos(this.frame.yaw);
    const drift = 0.62;
    const flowS = (-wind.x * sin - wind.z * cos) * drift;
    const flowD = (-wind.x * cos + wind.z * sin) * drift;
    const place = this.place.array;
    const form = this.form.array;

    for (let i = 0; i < this.count; i++) {
      const at = i * 4;
      this.along[i] += flowS * dt;
      this.across[i] += flowD * dt;
      place[at] += wind.x * drift * dt;
      place[at + 2] += wind.z * drift * dt;

      const ahead = this.along[i] - state.s;
      const lost = ahead < -BEHIND || ahead > AHEAD + 6 || Math.abs(this.across[i]) > ASIDE + 3;

      if (lost || this.fresh) {
        this.settle(i, state, flowS, flowD);
      } else if ((i + this.turn) % 8 === 0) {
        place[at + 1] = this.course.groundHeight(place[at], place[at + 2], this.along[i]);
      }

      const rim = saturate((ASIDE + 3 - Math.abs(this.across[i])) / 4) * saturate((AHEAD + 6 - ahead) / 9);
      const target = strength * rim * (0.16 + 0.2 * form[at + 3]);
      form[at + 2] += (target - form[at + 2]) * Math.min(1, dt * 0.9);
    }

    this.turn = (this.turn + 1) % 8;
    this.fresh = false;
    this.place.needsUpdate = true;
    this.form.needsUpdate = true;
  }

  private settle(i: number, state: RideState, flowS: number, flowD: number): void {
    const { random, frame } = this;
    const relative = flowS - state.speed;
    let ahead = random.range(-4, AHEAD);
    let d = random.range(-ASIDE, ASIDE);

    if (!this.fresh) {
      if (random.next() < Math.abs(flowD) / (Math.abs(flowD) + Math.abs(relative) + 0.1)) {
        d = -Math.sign(flowD) * random.range(ASIDE - 2, ASIDE + 2);
      } else {
        ahead = relative < 0 ? random.range(AHEAD - 14, AHEAD + 4) : random.range(-7, 0);
      }
    }

    const s = Math.max(0, state.s + ahead);
    this.course.frameAt(s, frame);
    const at = i * 4;
    const x = frame.x - Math.cos(frame.yaw) * d;
    const z = frame.z + Math.sin(frame.yaw) * d;
    this.along[i] = s;
    this.across[i] = d;
    this.place.array[at] = x;
    this.place.array[at + 1] = this.course.groundHeight(x, z, s);
    this.place.array[at + 2] = z;
    this.form.array[at] = random.range(3.2, 7.5);
    this.form.array[at + 1] = random.range(0.42, 1.15);
    this.form.array[at + 2] = 0;
    this.form.array[at + 3] = random.next();
  }

  shift(dx: number, dy: number, dz: number): void {
    const place = this.place.array;

    for (let at = 0; at < place.length; at += 4) {
      place[at] += dx;
      place[at + 1] += dy;
      place[at + 2] += dz;
    }

    this.place.needsUpdate = true;
  }

  clear(): void {
    this.fresh = true;
  }

  dispose(): void {
    this.geometry.dispose();
    (this.mesh.material as ShaderMaterial).dispose();
  }
}
