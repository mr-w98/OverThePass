import { AddEquation, BufferAttribute, CustomBlending, DynamicDrawUsage, GLSL3, HalfFloatType, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute, LinearFilter, MaxEquation, Mesh, OneFactor, OrthographicCamera, RGBAFormat, RawShaderMaterial, type Texture, Vector2, Vector4, WebGLRenderTarget, type WebGLRenderer } from 'three';
import { felt, Spill, type VisorSpill } from '../chase/feel/felt';
import { Random, clamp, lerp, saturate, smoothstep } from '../core/math';
import { Quality, type RideState, type WeatherState } from '../core/types';
import { atmosphere } from '../render/atmosphere';
import { FullscreenPass } from '../render/fullscreen';
import { byQuality } from './fxShared';

interface Drop {
  active: boolean;
  x: number;
  y: number;
  radius: number;
  vx: number;
  vy: number;
  age: number;
  fade: number;
  hold: number;
  stretch: number;
  seed: number;
  travelled: number;
  fling: number;
}

const MAX_DROPS = 96;
const SPARE_DROPS = 32;
const ALL_DROPS = MAX_DROPS + SPARE_DROPS;
const WIPE_TIME = 0.15;
const WIPE_REACH = 0.52;
const WIPE_HEIGHT = 0.7;
const WIPE_SLANT = 0.42;
const FINGERS = [
  [-0.06, 0.1, 0.78, 0.0165],
  [-0.024, 0.02, 0.96, 0.0195],
  [0.013, 0, 1, 0.0205],
  [0.05, 0.07, 0.88, 0.018],
] as const;
const MAX_STAMPS = 96;
const STRIDE = 8;
const CENTER_X = 0.5;
const CENTER_Y = 0.64;

const BEAD_VERTEX = /* glsl */ `
precision highp float;
in vec3 position;
in vec4 aPlace;
in vec4 aShape;
out vec2 vPoint;
out vec4 vShape;
flat out vec2 vHeading;
uniform float uAspect;

void main() {
  vPoint = position.xy;
  vShape = aShape;
  vec2 direction = vec2(cos(aPlace.w), sin(aPlace.w));
  vec2 side = vec2(-direction.y, direction.x);
  vHeading = direction;
  vec2 offset = direction * position.x * aPlace.z * aShape.x + side * position.y * aPlace.z / sqrt(aShape.x);
  vec2 screen = (aPlace.xy + offset) / vec2(uAspect, 1.0);
  gl_Position = aPlace.z > 0.0 ? vec4(screen * 2.0 - 1.0, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}
`;

const BEAD_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vPoint;
in vec4 vShape;
flat in vec2 vHeading;
out vec4 outColor;

void main() {
  float pull = clamp((vShape.x - 1.0) * 1.1, 0.0, 0.75);
  vec2 p = vec2(vPoint.x, vPoint.y * (1.0 + pull * smoothstep(0.5, -1.0, vPoint.x)));
  float turn = atan(p.y, p.x);
  float seed = vShape.w;
  float wobble = 1.0 + 0.11 * sin(turn * 2.0 + seed * 40.0) + 0.075 * sin(turn * 3.0 - seed * 71.0) + 0.035 * sin(turn * 5.0 + seed * 23.0);
  float r = dot(p, p) / (0.74 * wobble * wobble);
  float height = r < 1.0 ? (1.0 - r) * (1.0 - r) : 0.0;
  vec2 dome = p / (0.86 * wobble);
  vec2 normal = vec2(dome.x * vHeading.x - dome.y * vHeading.y, dome.x * vHeading.y + dome.y * vHeading.x);
  outColor = vec4(height * vShape.y, height * vShape.z, normal * height * vShape.y);
}
`;

const FILM = /* glsl */ `
uniform sampler2D uPrevious;
uniform sampler2D uNoise;
uniform vec4 uAir;
uniform float uAspect;
uniform float uStep;
uniform vec2 uKeep;

void main() {
  vec2 p = vec2((vUv.x - ${CENTER_X.toFixed(2)}) * uAspect, vUv.y - ${CENTER_Y.toFixed(2)});
  float range = max(length(p), 0.05);
  vec2 e = vec2(0.012 / uAspect, 0.012);
  float around = texture(uPrevious, vUv).r * 0.4 + 0.15 * (texture(uPrevious, vUv + e).r + texture(uPrevious, vUv - e).r + texture(uPrevious, vUv + vec2(e.x, -e.y)).r + texture(uPrevious, vUv + vec2(-e.x, e.y)).r);
  float grain = texture(uNoise, vec2(vUv.x * uAspect, vUv.y) * 0.9).g;
  vec2 flow = p / range * uAir.x * (0.3 + range) + uAir.yz;
  flow *= (0.25 + 0.75 * smoothstep(0.02, 0.4, around)) * (0.45 + 0.9 * grain);
  vec2 back = vUv - flow * uStep / vec2(uAspect, 1.0);
  vec2 film = texture(uPrevious, clamp(back, vec2(0.0), vec2(1.0))).rg;
  film.r = mix(film.r, around, min(uStep * 2.2, 0.5));
  float uneven = 0.7 + 0.7 * grain;
  outColor = vec4(film.r * pow(uKeep.x, uneven), film.g * pow(uKeep.y, uneven), 0.0, 1.0);
}
`;

const SURFACE = /* glsl */ `
uniform sampler2D uBeads;
uniform sampler2D uFilm;
uniform sampler2D uNoise;
uniform vec4 uVeil;
uniform float uVeilAmount;
uniform float uAspect;
uniform vec2 uTexel;

float veil(vec2 p) {
  return texture(uNoise, p * 0.21 + uVeil.xy).r * 0.64 + texture(uNoise, p * 0.47 + uVeil.zw).g * 0.36;
}

float streakAt(vec2 uv) {
  float film = texture(uFilm, uv).r;

  return film * film * 0.6;
}

void main() {
  vec2 p = vec2(vUv.x * uAspect, vUv.y);
  vec2 clear = (vUv - vec2(0.5, 0.6)) * vec2(1.05, 1.0);
  float edge = smoothstep(0.22, 0.6, length(clear));
  float sheet = veil(p);
  float misted = smoothstep(0.46, 0.8, sheet) * edge * uVeilAmount;

  vec2 e = uTexel * 1.4;
  vec4 bead = texture(uBeads, vUv);
  float streak = streakAt(vUv);
  float height = bead.r + streak;
  vec2 slope = vec2(streakAt(vUv + vec2(e.x, 0.0)) - streakAt(vUv - vec2(e.x, 0.0)), streakAt(vUv + vec2(0.0, e.y)) - streakAt(vUv - vec2(0.0, e.y)));
  float mud = texture(uFilm, vUv).g + bead.g;
  float rough = texture(uNoise, p * 1.7).r * 0.45 + texture(uNoise, p * 4.3).g * 0.45;

  float wet = smoothstep(0.13, 0.62, height);
  float soil = smoothstep(0.1, 0.66, mud * (0.3 + 1.35 * rough));
  float cover = clamp(max(wet * 0.92, misted * 0.62), 0.0, 1.0);
  vec2 domed = bead.ba / max(bead.r, 1e-3);
  vec2 normal = clamp(mix(-slope * 3.4, domed, clamp(bead.r / (height + 1e-3), 0.0, 1.0)), vec2(-1.0), vec2(1.0)) * smoothstep(0.02, 0.2, height);
  normal += clamp((vec2(veil(p + vec2(0.03, 0.0)), veil(p + vec2(0.0, 0.03))) - sheet) * -4.0, vec2(-0.25), vec2(0.25)) * misted;
  float rim = wet * (1.0 - smoothstep(0.35, 0.95, height));
  float light = 0.5 - normal.y * 0.13 * wet + rim * 0.07 + misted * 0.02;

  outColor = vec4(normal * 0.5 + 0.5, max(cover, soil), mix(clamp(light, 0.38, 0.75), 0.0, soil));
}
`;

class BeadBatch {
  readonly mesh: Mesh;
  readonly data: Float32Array;
  count = 0;
  private readonly buffer: InstancedInterleavedBuffer;
  private readonly geometry = new InstancedBufferGeometry();

  constructor(private readonly capacity: number, aspect: { value: number }, strongest: boolean) {
    this.data = new Float32Array(capacity * STRIDE);
    this.buffer = new InstancedInterleavedBuffer(this.data, STRIDE, 1);
    this.buffer.setUsage(DynamicDrawUsage);
    this.geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), 3));
    this.geometry.setIndex([0, 1, 2, 2, 1, 3]);
    this.geometry.setAttribute('aPlace', new InterleavedBufferAttribute(this.buffer, 4, 0));
    this.geometry.setAttribute('aShape', new InterleavedBufferAttribute(this.buffer, 4, 4));
    const equation = strongest ? MaxEquation : AddEquation;
    const material = new RawShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: BEAD_VERTEX,
      fragmentShader: BEAD_FRAGMENT,
      uniforms: { uAspect: aspect },
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: CustomBlending,
      blendEquation: equation,
      blendSrc: OneFactor,
      blendDst: OneFactor,
      blendEquationAlpha: equation,
      blendSrcAlpha: OneFactor,
      blendDstAlpha: OneFactor,
    });
    this.mesh = new Mesh(this.geometry, material);
    this.mesh.frustumCulled = false;
  }

  push(x: number, y: number, radius: number, angle: number, stretch: number, wet: number, mud: number, seed: number): void {
    if (this.count >= this.capacity) return;

    const at = this.count * STRIDE;
    this.count++;
    this.data[at] = x;
    this.data[at + 1] = y;
    this.data[at + 2] = radius;
    this.data[at + 3] = angle;
    this.data[at + 4] = stretch;
    this.data[at + 5] = wet;
    this.data[at + 6] = mud;
    this.data[at + 7] = seed;
  }

  commit(): void {
    this.geometry.instanceCount = this.count;

    if (this.count === 0) return;

    this.buffer.addUpdateRange(0, this.count * STRIDE);
    this.buffer.needsUpdate = true;
  }

  dispose(): void {
    this.geometry.dispose();
    (this.mesh.material as RawShaderMaterial).dispose();
  }
}

const createTarget = (): WebGLRenderTarget => {
  return new WebGLRenderTarget(4, 4, { type: HalfFloatType, format: RGBAFormat, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false });
};

export class LensRain {
  private readonly output = createTarget();
  private readonly beads = createTarget();
  private readonly film: [WebGLRenderTarget, WebGLRenderTarget] = [createTarget(), createTarget()];
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly random = new Random(5519);
  private readonly drops: Drop[] = [];
  private readonly aspect = { value: 16 / 9 };
  private readonly dropBatch = new BeadBatch(ALL_DROPS, this.aspect, false);
  private readonly stampBatch = new BeadBatch(MAX_STAMPS, this.aspect, true);
  private readonly filmPass: FullscreenPass;
  private readonly surfacePass: FullscreenPass;
  private readonly veil = new Vector4(0.13, 0.41, 0.77, 0.19);
  private readonly air = new Vector4();
  private readonly keep = new Vector2(1, 1);
  private readonly brush = { side: 1, power: 0, time: WIPE_TIME };
  private limit = 60;
  private flip = 0;
  private birthDebt = 0;
  private clock = 0;
  private veilDepth = 0;
  private dry = true;
  private drawn = false;
  private blank = false;

  constructor(quality: Quality) {
    for (let i = 0; i < ALL_DROPS; i++) {
      this.drops.push({ active: false, x: 0, y: 0, radius: 0, vx: 0, vy: 0, age: 0, fade: 1, hold: 0, stretch: 1, seed: 0, travelled: 0, fling: 0 });
    }

    this.filmPass = new FullscreenPass(FILM, {
      uPrevious: { value: null },
      uNoise: atmosphere.uNoise,
      uAir: { value: this.air },
      uAspect: this.aspect,
      uStep: { value: 0 },
      uKeep: { value: this.keep },
    });
    this.surfacePass = new FullscreenPass(SURFACE, {
      uBeads: { value: this.beads.texture },
      uFilm: { value: null },
      uNoise: atmosphere.uNoise,
      uVeil: { value: this.veil },
      uVeilAmount: { value: 0 },
      uAspect: this.aspect,
      uTexel: { value: new Vector2() },
    });
    this.setQuality(quality);
  }

  setQuality(quality: Quality): void {
    this.limit = byQuality(quality, 34, 48, 66, MAX_DROPS);
    const width = byQuality(quality, 400, 560, 760, 1100);
    const height = Math.round((width * 9) / 16);

    for (const target of [this.output, this.beads, ...this.film]) {
      target.setSize(width, height);
    }

    this.surfacePass.uniforms.uTexel.value.set(1 / width, 1 / height);
    this.blank = true;
    this.drawn = false;

    for (let i = this.limit; i < ALL_DROPS; i++) {
      this.drops[i].active = false;
    }
  }

  get texture(): Texture {
    return this.output.texture;
  }

  get count(): number {
    let total = 0;

    for (const drop of this.drops) {
      if (drop.active) total++;
    }

    return total;
  }

  update(renderer: WebGLRenderer, state: RideState, weather: WeatherState, size: Vector2, dt: number, splash = 0): void {
    this.aspect.value = size.x / Math.max(1, size.y);

    if (dt <= 0 && this.drawn) return;

    const step = Math.min(Math.max(dt, 0), 0.05);
    this.clock += step;
    this.breed(state, weather, step, splash);

    for (const spill of felt.spills) {
      this.spill(spill);
    }

    this.wipe(step);
    this.move(state, weather, step);
    this.merge();
    this.spread(state, weather, step);
    this.draw(renderer);
  }

  soil(amount: number): void {
    const { random } = this;
    const aspect = this.aspect.value;
    const clumps = Math.round(1 + amount * 8);

    for (let i = 0; i < clumps; i++) {
      const x = random.next() * aspect;
      const y = random.next();
      const size = 0.014 + 0.075 * amount * random.next() ** 2;
      const heading = Math.atan2(y - CENTER_Y, x - CENTER_X * aspect);
      this.stampBatch.push(x, y, size, heading, random.range(1, 1.7), 0.1, random.range(0.8, 1.3), random.next());

      for (let k = 0; k < 4; k++) {
        const away = size * random.range(0.9, 3.2);
        const turn = heading + random.range(-1.1, 1.1);
        this.stampBatch.push(x + Math.cos(turn) * away, y + Math.sin(turn) * away, size * random.range(0.12, 0.4), turn, random.range(1, 2.2), 0, random.range(0.8, 1.2), random.next());
      }
    }

    for (let i = 0; i < Math.round(amount * 14); i++) {
      this.birth(random.range(0.008, 0.026), 1);
    }
  }

  private breed(state: RideState, weather: WeatherState, dt: number, splash: number): void {
    const { random } = this;
    const speed = Math.max(0, state.speed);
    const open = 1 - 0.97 * weather.shelter;
    const rate = weather.rain * open * (2 + speed * 0.3) * (1 - 0.3 * weather.canopy);
    this.birthDebt = Math.min(this.birthDebt + rate * dt, 4);

    if (this.dry) {
      this.dry = false;
      this.birthDebt = Math.round(this.limit * 0.42 * saturate(weather.rain * open * 1.6));
    }

    while (this.birthDebt >= 1) {
      this.birthDebt--;
      const pick = random.next();
      this.birth(pick > 0.86 ? random.range(0.017, 0.03) : pick > 0.45 ? random.range(0.007, 0.016) : random.range(0.0038, 0.007), 1);
    }

    if (splash < 0.35) return;

    for (let i = Math.round(splash * random.range(2, 6)); i > 0; i--) {
      this.birth(random.range(0.006, 0.022), 0.5);
    }
  }

  private birth(radius: number, top: number): void {
    const { random, drops } = this;
    let drop: Drop | null = null;

    for (let i = 0; i < this.limit; i++) {
      if (!drops[i].active) {
        drop = drops[i];
        break;
      }
    }

    if (!drop) return;

    let x = 0;
    let y = 0;

    for (let attempt = 0; attempt < 6; attempt++) {
      x = random.next();
      y = random.next() * top;
      const dx = (x - CENTER_X) / 0.3;
      const dy = (y - CENTER_Y) / 0.27;
      const near = dx * dx + dy * dy;

      if (near > 1 || random.next() < near * 0.22) break;
    }

    drop.active = true;
    drop.x = x * this.aspect.value;
    drop.y = y;
    drop.radius = radius;
    drop.vx = 0;
    drop.vy = 0;
    drop.age = 0;
    drop.fade = 1;
    drop.hold = random.range(0.55, 1.5);
    drop.stretch = 1;
    drop.seed = random.next();
    drop.travelled = 0;
    drop.fling = 0;
  }

  private wipe(dt: number): void {
    const { brush, random, drops } = this;
    if (brush.time >= WIPE_TIME) return;

    const aspect = this.aspect.value;
    const { side, power } = brush;
    const from = brush.time / WIPE_TIME;
    brush.time += dt;
    const to = Math.min(1, brush.time / WIPE_TIME);
    const angle = side > 0 ? Math.PI + WIPE_SLANT : -WIPE_SLANT;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    const start = side > 0 ? WIPE_REACH : aspect - WIPE_REACH;

    const place = (share: number, off: number): [number, number] => {
      const along = share * (WIPE_REACH + 0.08);
      const bow = off + 0.035 * Math.sin(share * Math.PI) - 0.02 * share;

      return [start + dx * along - dy * bow, WIPE_HEIGHT + dy * along + dx * bow];
    };

    const marks = Math.ceil(((to - from) * (WIPE_REACH + 0.08)) / 0.0065);

    for (let finger = 0; finger < FINGERS.length; finger++) {
      const [off, late, soon, girth] = FINGERS[finger];

      for (let i = 0; i < marks; i++) {
        const share = lerp(from, to, i / marks);
        if (share < late || share > soon) continue;

        const swell = smoothstep(late, late + 0.12, share) * (1 - 0.6 * smoothstep(soon - 0.25, soon, share));
        const [x, y] = place(share, off * (1 + 0.35 * share) + 0.0022 * Math.sin(share * 23 + finger * 2));
        this.stampBatch.push(x, y, girth * (0.55 + 0.45 * swell) * (0.85 + 0.3 * power), angle, 1.5, 1.05 + 0.35 * swell, 0, 0.2 + finger * 0.13);
      }
    }

    const [hx, hy] = place(to, 0);

    for (const drop of drops) {
      if (!drop.active) continue;

      const ahead = (drop.x - hx) * dx + (drop.y - hy) * dy;
      const off = Math.abs((drop.x - hx) * -dy + (drop.y - hy) * dx);
      if (off > 0.085 || ahead < -0.16 || ahead > 0.05) continue;

      drop.vx = dx * random.range(2, 3.2);
      drop.vy = dy * random.range(2, 3.2);
      drop.fling = 1;
      drop.hold = 0.2;
    }
  }

  private fleck(side: number, power: number): void {
    const { random, drops } = this;
    const aspect = this.aspect.value;
    const drop = drops.find(({ active }) => !active);
    if (!drop) return;

    const inside = (0.03 + 0.2 * random.next() ** 1.4) * aspect;
    Object.assign(drop, {
      active: true,
      x: side > 0 ? inside : aspect - inside,
      y: random.range(0.35, 0.95),
      radius: random.range(0.007, 0.019) * (0.7 + 0.4 * power),
      vx: (side > 0 ? 1 : -1) * random.range(0.05, 0.3),
      vy: random.range(-0.25, 0.05),
      age: 0.08,
      fade: 1,
      hold: random.range(0.7, 1.4),
      stretch: 1.3,
      seed: random.next(),
      travelled: 0,
      fling: 0.6,
    });
  }

  private spill({ kind, side, lift, power }: Readonly<VisorSpill>): void {
    const { random, drops } = this;
    const aspect = this.aspect.value;

    if (kind === Spill.Brush) {
      Object.assign(this.brush, { side, power, time: 0 });

      return;
    }

    if (kind === Spill.Fleck) {
      this.fleck(side, power);

      return;
    }

    const heading = side > 0 ? 1 : -1;
    const reach = aspect * 0.75;
    const thrust = 1.5;

    for (const drop of drops) {
      if (!drop.active) continue;

      const away = side > 0 ? drop.x : aspect - drop.x;
      const share = saturate(1 - away / reach) * power;
      if (share <= 0) continue;

      drop.vx += heading * thrust * share * random.range(0.5, 1.2);
      drop.vy += (lift * 0.6 + random.range(-0.25, 0.5)) * thrust * share;
      drop.hold *= 0.4;
      drop.fling = share;
    }

    const fresh = Math.round(24 * power);
    const depth = aspect * 0.24;
    let slot = 0;

    for (let i = 0; i < fresh; i++) {
      while (slot < drops.length && drops[slot].active) {
        slot++;
      }

      if (slot >= drops.length) break;

      const inside = random.next() ** 1.5 * depth;
      Object.assign(drops[slot], {
        active: true,
        x: side > 0 ? inside : aspect - inside,
        y: random.range(0.12, 0.95),
        radius: random.range(0.005, 0.021),
        vx: heading * thrust * random.range(0.35, 1.1) * power,
        vy: (random.range(-0.3, 0.45) + lift * 0.5) * thrust * power,
        age: 0.12,
        fade: 1,
        hold: random.range(0.4, 1),
        stretch: 1.5,
        seed: random.next(),
        travelled: 0,
        fling: 1,
      });
    }

    for (let i = 0; i < 7; i++) {
      const inside = random.next() * depth * 1.2;
      const slant = random.range(-0.3, 0.3);
      this.stampBatch.push(side > 0 ? inside : aspect - inside, random.range(0.1, 0.95), random.range(0.02, 0.055) * power, heading > 0 ? slant : Math.PI + slant, 1.9, random.range(0.7, 1), 0, random.next());
    }
  }

  private move(state: RideState, weather: WeatherState, dt: number): void {
    const aspect = this.aspect.value;
    const speed = Math.max(0, state.speed);
    const airflow = saturate(speed / 17) ** 1.35;
    const gale = saturate((speed - 14) / 20) + state.tuck * 0.1;
    const cross = clamp((weather.wind.x * Math.cos(state.yaw) - weather.wind.z * Math.sin(state.yaw)) / 26, -0.35, 0.35);
    const sway = clamp(-state.lateralAccel * 0.012, -0.1, 0.1);

    for (const drop of this.drops) {
      if (!drop.active) continue;

      drop.age += dt;
      const dx = drop.x - CENTER_X * aspect;
      const dy = drop.y - CENTER_Y;
      const distance = Math.max(0.08, Math.sqrt(dx * dx + dy * dy));
      const push = airflow * (0.45 + distance * 0.95) * (1 + gale * 1.6);
      const flutter = Math.sin(this.clock * (7 + drop.seed * 6) + drop.seed * 90) * 0.12 * airflow;
      const ax = (dx / distance) * push * 0.85 + cross * airflow + sway + flutter;
      const ay = (dy / distance) * push * 0.55 + airflow * 0.5 - (1 - airflow * 0.62) * 0.62;
      const force = Math.sqrt(ax * ax + ay * ay);
      const drive = force * drop.radius * 62;
      const moving = drop.vx !== 0 || drop.vy !== 0;
      const threshold = drop.hold * (moving ? 0.34 : 0.72);
      const target = drive > threshold ? (drive - threshold) * (0.16 + gale * 0.2) * Math.min(1, drop.age * 1.5) : 0;
      const ease = (1 - Math.exp(-dt * (target > 0 ? 2.6 + gale * 3 : 6))) * (1 - 0.6 * drop.fling);
      drop.fling *= Math.exp(-dt * 4);
      const snag = 0.55 + 0.45 * Math.sin(drop.travelled * 46 + drop.seed * 40);
      drop.vx = lerp(drop.vx, (ax / Math.max(force, 1e-3)) * target * snag, ease);
      drop.vy = lerp(drop.vy, (ay / Math.max(force, 1e-3)) * target * snag, ease);

      const pace = Math.sqrt(drop.vx * drop.vx + drop.vy * drop.vy);

      if (pace < 0.0008 && target === 0) {
        drop.vx = 0;
        drop.vy = 0;
      }

      drop.x += drop.vx * dt;
      drop.y += drop.vy * dt;
      drop.travelled += pace * dt;
      drop.stretch = lerp(drop.stretch, 1 + Math.min(0.9, pace * 3.4), 1 - Math.exp(-dt * 5));

      if (pace > 0.012) {
        const beaded = 0.55 + 0.45 * Math.sin(drop.travelled * (190 + drop.seed * 160) + drop.seed * 30);
        this.stampBatch.push(drop.x, drop.y, drop.radius * (0.75 + 0.3 * beaded), Math.atan2(drop.vy, drop.vx), 1.15, (0.45 + 0.5 * beaded) * drop.fade, 0, drop.seed);
        drop.radius *= 1 - Math.min(0.03, pace * dt * 0.75);
      }

      drop.radius -= (0.0003 + 0.0011 * airflow) * (1.25 - weather.rain * 0.55) * (1 + weather.shelter) * dt * (0.6 + drop.seed);

      if (drop.age > 9 + drop.seed * 16) drop.fade -= dt * 0.4;

      const margin = drop.radius * 2.4;

      if (drop.radius < 0.0026 || drop.fade <= 0 || drop.x < -margin || drop.x > aspect + margin || drop.y < -margin || drop.y > 1 + margin) drop.active = false;
    }
  }

  private merge(): void {
    const { drops } = this;

    for (let i = 0; i < this.limit; i++) {
      const a = drops[i];

      if (!a.active) continue;

      for (let k = i + 1; k < this.limit; k++) {
        const b = drops[k];

        if (!b.active) continue;

        const reach = (a.radius + b.radius) * 0.95;
        const dx = a.x - b.x;
        const dy = a.y - b.y;

        if (dx * dx + dy * dy > reach * reach) continue;

        const big = a.radius >= b.radius ? a : b;
        const small = big === a ? b : a;
        const share = small.radius ** 3 / (small.radius ** 3 + big.radius ** 3);
        big.x = lerp(big.x, small.x, share);
        big.y = lerp(big.y, small.y, share);
        big.radius = Math.min(0.038, Math.cbrt(big.radius ** 3 + small.radius ** 3));
        big.fade = Math.min(1, big.fade + 0.25);
        big.hold *= 0.82;
        small.active = false;

        if (!a.active) break;
      }
    }
  }

  private spread(state: RideState, weather: WeatherState, dt: number): void {
    const speed = Math.max(0, state.speed);
    const airflow = saturate(speed / 17);
    const gale = saturate((speed - 14) / 20);
    const wet = saturate(weather.rain * 1.2 - 0.25) * (1 - weather.shelter) * (0.35 + 0.65 * airflow);
    this.veilDepth += (wet - this.veilDepth) * (1 - Math.exp(-dt * (wet > this.veilDepth ? 0.35 : 0.16)));
    this.surfacePass.uniforms.uVeilAmount.value = this.veilDepth * 0.85;

    this.veil.x += dt * 0.004;
    this.veil.y += dt * lerp(0.011, -0.016, airflow);
    this.veil.z -= dt * 0.007;
    this.veil.w += dt * lerp(0.019, -0.03, airflow);

    this.air.set(airflow * 0.12 + gale * 0.4, 0, airflow * 0.05 - (1 - airflow) * 0.035, 0);
    this.keep.set(Math.exp(-dt * (0.55 + airflow * 0.5 + gale * 1.1)), Math.exp(-dt * (0.012 + weather.rain * (0.03 + 0.05 * airflow))));
    this.filmPass.uniforms.uStep.value = dt;
  }

  private draw(renderer: WebGLRenderer): void {
    for (const drop of this.drops) {
      if (!drop.active) continue;

      const settle = Math.min(1, drop.age * 7);
      const swell = Math.min(1, 0.42 + drop.radius * 42);
      this.dropBatch.push(drop.x, drop.y, drop.radius * (2.1 + 0.25 * settle), drop.vx === 0 && drop.vy === 0 ? drop.seed * 6.28 : Math.atan2(drop.vy, drop.vx), drop.stretch, swell * drop.fade * settle, 0, drop.seed);
    }

    this.dropBatch.commit();
    this.stampBatch.commit();

    const previous = renderer.getRenderTarget();
    const clears = renderer.autoClear;
    const source = this.film[this.flip];
    const target = this.film[1 - this.flip];
    this.flip = 1 - this.flip;

    if (this.blank) {
      this.blank = false;
      renderer.setRenderTarget(source);
      renderer.clear(true, false, false);
    }

    renderer.autoClear = false;
    this.filmPass.uniforms.uPrevious.value = source.texture;
    this.filmPass.render(renderer, target);

    if (this.stampBatch.count > 0) renderer.render(this.stampBatch.mesh, this.camera);

    renderer.setRenderTarget(this.beads);
    renderer.clear(true, false, false);

    if (this.dropBatch.count > 0) renderer.render(this.dropBatch.mesh, this.camera);

    this.surfacePass.uniforms.uFilm.value = target.texture;
    this.surfacePass.render(renderer, this.output);
    renderer.autoClear = clears;
    renderer.setRenderTarget(previous);
    this.dropBatch.count = 0;
    this.stampBatch.count = 0;
    this.drawn = true;
  }

  clear(): void {
    for (const drop of this.drops) {
      drop.active = false;
    }

    this.dropBatch.count = 0;
    this.stampBatch.count = 0;
    this.birthDebt = 0;
    this.brush.time = WIPE_TIME;
    this.veilDepth = 0;
    this.dry = true;
    this.blank = true;
    this.drawn = false;
  }

  dispose(): void {
    for (const target of [this.output, this.beads, ...this.film]) {
      target.dispose();
    }

    this.dropBatch.dispose();
    this.stampBatch.dispose();
    this.filmPass.dispose();
    this.surfacePass.dispose();
  }
}
