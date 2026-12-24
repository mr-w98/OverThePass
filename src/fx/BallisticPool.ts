import { BufferAttribute, DynamicDrawUsage, GLSL3, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute, Mesh, NormalBlending, ShaderMaterial, type Texture, Vector2 } from 'three';
import { SkyMaterial } from '../render/atmosphere';
import { SUN_REACH } from '../world/terrain/landLight';
import { FX_FUNCTIONS, FX_PARS, FX_SOFT, type FxUniforms } from './fxShared';

export enum ParticleKind {
  Droplet = 0,
  Mist = 1,
  Grit = 2,
  Spark = 3,
  Sheet = 4,
  Smoke = 5,
  Clod = 6,
  Dust = 7,
}

interface Habit {
  drag: number;
  gravity: number;
  bounce: number;
  wind: number;
}

const HABITS: Record<ParticleKind, Habit> = {
  [ParticleKind.Droplet]: { drag: 0.65, gravity: 9.81, bounce: 0, wind: 0.3 },
  [ParticleKind.Mist]: { drag: 1.9, gravity: 0.55, bounce: 0, wind: 0.5 },
  [ParticleKind.Grit]: { drag: 0, gravity: 9.81, bounce: 0.3, wind: 0 },
  [ParticleKind.Spark]: { drag: 0, gravity: 9.81, bounce: 0.42, wind: 0 },
  [ParticleKind.Sheet]: { drag: 1.1, gravity: 7.2, bounce: 0, wind: 0.15 },
  [ParticleKind.Smoke]: { drag: 1.1, gravity: -0.55, bounce: 0, wind: 0.6 },
  [ParticleKind.Clod]: { drag: 0, gravity: 9.81, bounce: 0.16, wind: 0 },
  [ParticleKind.Dust]: { drag: 1.7, gravity: 0.1, bounce: 0, wind: 0.85 },
};

const STRIDE = 20;

const VERTEX = /* glsl */ `
in vec4 aStart;
in vec4 aVelocity;
in vec4 aBody;
in vec4 aLook;
in vec4 aExtra;
out vec2 vShape;
out vec2 vSprite;
out vec4 vColor;
flat out float vKind;
flat out vec4 vTurn;
uniform vec2 uSplit;
${FX_PARS}
${FX_FUNCTIONS}
${SUN_REACH}

void hide() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}

void main() {
  vShape = position.xy;
  vSprite = vec2(0.0);
  vColor = vec4(0.0);
  vKind = aLook.y;
  vTurn = vec4(1.0, 0.0, 0.0, 0.0);

  float age = uClock - aStart.w;
  float phase = age / max(aVelocity.w, 1e-3);

  if (phase < 0.0 || phase >= 1.0) {
    hide();
    return;
  }

  float kind = aLook.y;
  float seed = aLook.w;
  float floorLevel = aLook.z;
  float drag = aBody.z;
  float gravity = aBody.w;
  vec3 p = aStart.xyz;
  vec3 v = aVelocity.xyz;

  if (drag > 0.01) {
    float keep = exp(-drag * age);
    float reach = (1.0 - keep) / drag;
    float sink = -gravity / drag;
    p.xz += aExtra.xy * age + (v.xz - aExtra.xy) * reach;
    p.y += sink * age + (v.y - sink) * reach;
    v.xz = aExtra.xy + (v.xz - aExtra.xy) * keep;
    v.y = sink + (v.y - sink) * keep;
  } else {
    float left = age;

    for (int i = 0; i < 4; i++) {
      float hit = (v.y + sqrt(max(0.0, v.y * v.y + 2.0 * gravity * max(p.y - floorLevel, 0.0)))) / gravity;

      if (i == 3 || hit >= left || aExtra.z <= 0.0) {
        p += v * left;
        p.y -= 0.5 * gravity * left * left;
        v.y -= gravity * left;
        break;
      }

      p += v * hit;
      p.y = floorLevel;
      v.y = (gravity * hit - v.y) * aExtra.z;
      v.xz *= 0.72;
      left -= hit;
    }
  }

  bool dusty = kind == 7.0;
  bool soft = kind == 1.0 || kind == 5.0 || dusty;
  bool sheet = kind == 4.0;

  if (!soft && !sheet && p.y < floorLevel - 0.004 && v.y < 0.0) {
    hide();
    return;
  }

  float size = aBody.x + aBody.y * (1.0 - exp(-age * 2.2)) * 0.62;

  if (soft) p.y = max(p.y, floorLevel + size * 0.3);

  vec3 middle = p - cameraPosition;
  mat3 rotation = mat3(viewMatrix);
  vec3 view = rotation * middle;
  float range = length(middle);

  if (view.z > -0.14 || range < uSplit.x - 0.22 || range > uSplit.y + 0.22) {
    hide();
    return;
  }

  vec4 clip = projectionMatrix * vec4(view, 1.0);
  float focal = projectionMatrix[1][1] * uViewport.y * 0.5;
  float radius = size * focal / clip.w;
  float alpha = aLook.x * smoothstep(0.0, soft ? 0.14 : 0.05, phase);
  alpha *= soft ? pow(1.0 - phase, 1.35) : 1.0 - smoothstep(sheet ? 0.4 : 0.62, 1.0, phase);

  float exposure = kind == 3.0 ? 0.016 : 0.009;
  vec3 ahead = rotation * (middle + (v - uEyeVelocity) * exposure);
  vec4 clipAhead = projectionMatrix * vec4(ahead, 1.0);
  vec2 path = clipAhead.w > 0.05 ? (clipAhead.xy / clipAhead.w - clip.xy / clip.w) * uViewport * 0.5 : vec2(0.0);
  float stretch = min(length(path), uViewport.y * (kind == 3.0 ? 0.16 : 0.09));
  vec2 direction = stretch > 0.01 ? normalize(path) : vec2(0.0, 1.0);
  vec2 side = vec2(direction.y, -direction.x);
  vec2 offset;

  if (soft || sheet) {
    float turn = sheet ? atan(-direction.x, direction.y) : seed * 6.2832 + age * (fract(seed * 13.7) - 0.5) * 1.3;
    float c = cos(turn);
    float s = sin(turn);
    float grown = radius * (1.0 + stretch * 0.4 / max(radius, 1.0));
    vec2 local = position.xy * (sheet ? vec2(radius, grown) : vec2(radius));
    offset = vec2(local.x * c - local.y * s, local.x * s + local.y * c);

    if (sheet) offset += direction * radius * 0.7;

    vTurn = vec4(c, s, 0.0, phase);
    vec2 tile = vec2(step(0.5, fract(seed * 7.13)), step(0.5, fract(seed * 3.71)));
    vec2 inside = position.xy * vec2(fract(seed * 23.1) > 0.5 && sheet ? -0.485 : 0.485, 0.485) + 0.5;
    vSprite = (tile + inside) * 0.5;
    alpha *= clamp(radius * 1.6 / (stretch + radius), 0.35, 1.0);
  } else {
    float shown = max(radius, 0.85);
    float compensate = clamp(radius / shown, 0.0, 1.0);
    alpha *= compensate * clamp((2.4 * shown + 5.0) / (stretch + 2.4 * shown), 0.24, 1.0);
    offset = side * position.x * shown + direction * position.y * (shown + stretch * 0.5);
  }

  gl_Position = vec4(clip.xy + offset * 2.0 / uViewport * clip.w, clip.z, clip.w);

  vec3 lit = skyLight(middle, 0.45);
  vec3 lamp = headlightAt(p);
  float haze = exp(-range * uFogDensity);
  float fringe = smoothstep(uSplit.x - 0.2, uSplit.x + 0.2, range) * (1.0 - smoothstep(uSplit.y - 0.2, uSplit.y + 0.2, range));
  alpha *= fringe * (soft ? smoothstep(0.16, 0.5, range) : smoothstep(0.3, 1.15, range));

  if (kind == 3.0) {
    float heat = 1.0 - phase;
    vec3 glow = mix(vec3(1.6, 0.16, 0.015), vec3(4.2, 1.55, 0.3), smoothstep(0.1, 0.55, heat));
    glow = mix(glow, vec3(8.5, 6.2, 3.4), smoothstep(0.6, 0.97, heat));
    vColor = vec4(glow * alpha * haze * (0.55 + 0.9 * fract(seed * 91.3)), 0.0);
  } else if (kind == 2.0 || kind == 6.0) {
    vec3 earth = mix(vec3(0.075, 0.062, 0.045), vec3(0.14, 0.135, 0.125), min(aExtra.w, 1.0));
    earth = mix(earth, vec3(0.34, 0.26, 0.13), clamp(aExtra.w - 1.0, 0.0, 1.0));
    vColor = vec4(earth * (lit * 1.5 + uSunColor * uDusk * ridgeReach(p) * 0.22), alpha * haze);
  } else if (dusty) {
    float ahead = max(dot(middle / max(range, 0.01), uSunDirection), 0.0);
    vec3 grain = mix(vec3(0.33, 0.24, 0.15), vec3(0.4, 0.34, 0.26), aExtra.w);
    vColor = vec4(grain * (lit * 0.85 + uSunColor * ridgeReach(p) * (0.22 + 0.85 * pow(ahead, 5.0))), alpha * haze);
    vTurn.z = max(size * 0.75, 0.05);
  } else if (soft) {
    vColor = vec4((lit * mix(0.92, 0.62, aExtra.w) + lamp * 0.55), alpha * haze);
    vTurn.z = max(size * 0.75, 0.05);
  } else {
    vColor = vec4(lit * (sheet ? 0.98 : 0.62 + 0.42 * fract(seed * 47.0)) + lamp * 0.8, alpha * haze);
  }
}
`;

const FRAGMENT = /* glsl */ `
in vec2 vShape;
in vec2 vSprite;
in vec4 vColor;
flat in float vKind;
flat in vec4 vTurn;
out vec4 outColor;
uniform sampler2D uPuffs;
uniform sampler2D uSheets;
uniform sampler2D uSoft;
uniform vec2 uViewport;
${FX_SOFT}

void main() {
  if (vKind == 1.0 || vKind == 5.0 || vKind == 7.0) {
    vec4 puff = texture(uPuffs, vSprite);
    vec2 slope = puff.rg * 2.0 - 1.0;
    float upward = slope.x * vTurn.y + slope.y * vTurn.x;
    float light = 0.72 + 0.34 * upward + 0.2 * (puff.b - 0.5);
    float worn = vTurn.w * 0.5;
    float body = puff.a * smoothstep(worn - 0.22, worn + 0.5, puff.a + (puff.b - 0.5) * 0.5);
    float alpha = vColor.a * body * smoothstep(-0.05, 1.0, sceneGap() / vTurn.z);
    outColor = vec4(vColor.rgb * light * alpha, alpha);
    return;
  }

  if (vKind == 4.0) {
    vec4 film = texture(uSheets, vSprite);
    vec2 slope = film.rg * 2.0 - 1.0;
    float glint = smoothstep(0.35, 0.95, slope.y * vTurn.x + slope.x * vTurn.y);
    float tear = vTurn.w * 0.5;
    float alpha = clamp(film.a * smoothstep(tear - 0.1, tear + 0.62, film.a) * vColor.a * 1.5, 0.0, 0.85);
    outColor = vec4(vColor.rgb * vec3(1.02, 1.0, 0.96) * (0.58 + 0.34 * film.b + 0.45 * glint) * alpha, alpha);
    return;
  }

  float inside = dot(vShape, vShape);

  if (vKind == 6.0) {
    float turn = atan(vShape.y, vShape.x);
    inside *= 1.0 + 0.32 * sin(turn * 3.0 + vColor.r * 900.0) + 0.2 * sin(turn * 5.0 - vColor.g * 700.0);
  }

  if (inside > 1.0) discard;

  float edge = 1.0 - inside * inside;
  float alpha = vColor.a * (vKind == 2.0 || vKind == 6.0 ? smoothstep(0.0, 0.3, edge) : edge);

  if (vKind == 3.0) {
    outColor = vec4(vColor.rgb * edge * edge, 0.0);
    return;
  }

  outColor = vec4(vColor.rgb * alpha, alpha);
}
`;

export class BallisticPool {
  readonly far: Mesh;
  readonly near: Mesh;

  private readonly geometry = new InstancedBufferGeometry();
  private readonly buffer: InstancedInterleavedBuffer;
  private readonly data: Float32Array;
  private readonly farSplit = new Vector2(0, 1e6);
  private readonly nearSplit = new Vector2(0, 0);
  private limit: number;
  private cursor = 0;
  private first = 0;
  private written = 0;
  private lastExpiry = 0;
  private windX = 0;
  private windZ = 0;

  constructor(private readonly capacity: number, private readonly shared: FxUniforms, cockpit: FxUniforms, puffs: Texture, sheets: Texture) {
    this.limit = capacity;
    this.data = new Float32Array(capacity * STRIDE);
    this.buffer = new InstancedInterleavedBuffer(this.data, STRIDE, 1);
    this.buffer.setUsage(DynamicDrawUsage);

    this.geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), 3));
    this.geometry.setIndex([0, 1, 2, 2, 1, 3]);
    this.geometry.instanceCount = capacity;
    ['aStart', 'aVelocity', 'aBody', 'aLook', 'aExtra'].forEach((name, i) => {
      this.geometry.setAttribute(name, new InterleavedBufferAttribute(this.buffer, 4, i * 4));
    });

    const build = (split: Vector2, order: number, uniforms: FxUniforms): Mesh => {
      const material = new SkyMaterial({
        glslVersion: GLSL3,
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        uniforms: { ...uniforms, uPuffs: { value: puffs }, uSheets: { value: sheets }, uSplit: { value: split } },
        transparent: true,
        premultipliedAlpha: true,
        depthWrite: false,
        blending: NormalBlending,
      });
      const mesh = new Mesh(this.geometry, material);
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      mesh.matrixAutoUpdate = false;

      return mesh;
    };

    this.far = build(this.farSplit, 38, shared);
    this.near = build(this.nearSplit, 62, cockpit);
  }

  setLimit(limit: number): void {
    this.limit = Math.min(this.capacity, Math.max(64, Math.round(limit)));
    this.geometry.instanceCount = this.limit;
    this.cursor %= this.limit;
  }

  setSplit(distance: number): void {
    this.nearSplit.set(-1, distance);
    this.farSplit.set(distance, 1e6);
    this.near.visible = distance > 0;
  }

  breeze(x: number, z: number): void {
    this.windX = x;
    this.windZ = z;
  }

  spawn(kind: ParticleKind, x: number, y: number, z: number, vx: number, vy: number, vz: number, floor: number, size: number, alpha: number, life: number, grow = 0, tint = 0, delay = 0): void {
    const habit = HABITS[kind];
    const data = this.data;
    const at = this.cursor * STRIDE;
    const birth = this.shared.uClock.value + delay;

    if (this.written === 0) this.first = this.cursor;
    this.written++;
    this.cursor = (this.cursor + 1) % this.limit;
    this.lastExpiry = Math.max(this.lastExpiry, birth + life);

    data[at] = x;
    data[at + 1] = y;
    data[at + 2] = z;
    data[at + 3] = birth;
    data[at + 4] = vx;
    data[at + 5] = vy;
    data[at + 6] = vz;
    data[at + 7] = life;
    data[at + 8] = size;
    data[at + 9] = grow;
    data[at + 10] = habit.drag;
    data[at + 11] = habit.gravity;
    data[at + 12] = alpha;
    data[at + 13] = kind;
    data[at + 14] = floor;
    data[at + 15] = (at * 0.6180339) % 1;
    data[at + 16] = this.windX * habit.wind;
    data[at + 17] = this.windZ * habit.wind;
    data[at + 18] = habit.bounce;
    data[at + 19] = tint;
  }

  flush(): void {
    const active = this.lastExpiry > this.shared.uClock.value;
    this.far.visible = active;
    this.near.visible = active && this.nearSplit.y > 0;

    if (this.written === 0) return;

    if (this.written >= this.limit) {
      this.buffer.addUpdateRange(0, this.limit * STRIDE);
    } else {
      const head = Math.min(this.written, this.limit - this.first);
      this.buffer.addUpdateRange(this.first * STRIDE, head * STRIDE);

      if (head < this.written) this.buffer.addUpdateRange(0, (this.written - head) * STRIDE);
    }

    this.buffer.needsUpdate = true;
    this.written = 0;
  }

  shift(dx: number, dy: number, dz: number): void {
    for (let at = 0; at < this.data.length; at += STRIDE) {
      this.data[at] += dx;
      this.data[at + 1] += dy;
      this.data[at + 2] += dz;
      this.data[at + 14] += dy;
    }

    this.first = 0;
    this.written = this.limit;
  }

  rebase(seconds: number): void {
    for (let at = 3; at < this.data.length; at += STRIDE) {
      this.data[at] -= seconds;
    }

    this.lastExpiry -= seconds;
    this.first = 0;
    this.written = this.limit;
  }

  get alive(): number {
    const now = this.shared.uClock.value;
    let total = 0;

    for (let at = 0; at < this.data.length; at += STRIDE) {
      const age = now - this.data[at + 3];
      if (age >= 0 && age < this.data[at + 7]) total++;
    }

    return total;
  }

  clear(): void {
    for (let at = 7; at < this.data.length; at += STRIDE) {
      this.data[at] = 0;
      this.data[at - 4] = -1e4;
    }

    this.lastExpiry = 0;
    this.first = 0;
    this.written = this.limit;
  }

  dispose(): void {
    this.geometry.dispose();
    (this.far.material as ShaderMaterial).dispose();
    (this.near.material as ShaderMaterial).dispose();
  }
}
