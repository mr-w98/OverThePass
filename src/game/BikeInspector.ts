import { BackSide, BoxGeometry, type BufferGeometry, Color, DirectionalLight, GLSL3, HalfFloatType, LinearFilter, type Material, Mesh, MeshBasicMaterial, OrthographicCamera, PMREMGenerator, PerspectiveCamera, PlaneGeometry, RGBAFormat, Scene, ShaderChunk, ShaderMaterial, SphereGeometry, Vector2, Vector3, WebGLRenderTarget, type WebGLRenderer } from 'three';
import { type BikeModel, type BikeStatus, BikeZone } from '../bike/BikeModel';
import { clamp, damp, lerp, saturate, smoothstep, wrapAngle } from '../core/math';
import type { RideState } from '../core/types';
import { atmosphere } from '../render/atmosphere';
import { FullscreenPass } from '../render/fullscreen';
import { type Condition, ConditionPart, PARTS, PART_INFO, partOfZone } from '../ui/condition';
import type { InspectPanel, InspectView } from '../ui/InspectPanel';

const DEGREE = Math.PI / 180;
const FIELD = 27;
const LARGEST = 3840 * 2160;
const HALF_LENGTH = 1.24;
const HALF_HEIGHT = 0.86;
const CENTER = new Vector3(0, 0.6, 0);
const OVERVIEW = { yaw: -126 * DEGREE, pitch: 11 * DEGREE };
const LOWEST = -3 * DEGREE;
const HIGHEST = 78 * DEGREE;
const TAP = 6;
const SHADOW_X = 0.9;
const SHADOW_Z = 1.5;
const FAINT = new Color(1, 0.36, 0.07);
const SEVERE = new Color(1, 0.05, 0.02);
const CHOSEN = new Color(0.5, 0.52, 0.48);

interface Outlook {
  yaw: number;
  pitch: number;
  near: number;
}

const OUTLOOKS: Record<ConditionPart, Outlook> = {
  [ConditionPart.Mirrors]: { yaw: -30, pitch: 14, near: 0.56 },
  [ConditionPart.Gauge]: { yaw: -12, pitch: 32, near: 0.42 },
  [ConditionPart.Bars]: { yaw: -30, pitch: 34, near: 0.58 },
  [ConditionPart.Headlight]: { yaw: -158, pitch: 6, near: 0.42 },
  [ConditionPart.Indicators]: { yaw: -138, pitch: 10, near: 0.4 },
  [ConditionPart.Front]: { yaw: -116, pitch: 8, near: 0.58 },
  [ConditionPart.Tank]: { yaw: -72, pitch: 28, near: 0.5 },
  [ConditionPart.Engine]: { yaw: -100, pitch: 4, near: 0.5 },
  [ConditionPart.Exhaust]: { yaw: 108, pitch: 4, near: 0.62 },
  [ConditionPart.Side]: { yaw: -84, pitch: 12, near: 0.52 },
  [ConditionPart.Rear]: { yaw: -52, pitch: 12, near: 0.56 },
};

const FLOOR_VERTEX = `
out vec3 vPlace;

void main() {
  vPlace = (modelMatrix * vec4(position, 1.0)).xyz;
  gl_Position = projectionMatrix * viewMatrix * vec4(vPlace, 1.0);
}`;

const FLOOR_FRAGMENT = `
in vec3 vPlace;
out vec4 outColor;
uniform sampler2D uNoise;
uniform sampler2D uShadow;

float strip(float value, float from, float to) {
  float soft = max(fwidth(value), 0.002);

  return smoothstep(from - soft, from + soft, value) * (1.0 - smoothstep(to - soft, to + soft, value));
}

void main() {
  vec2 at = vPlace.xz;
  float reach = length(at * vec2(1.0, 0.86));
  float shown = 1.0 - smoothstep(1.3, 3.5, reach);
  vec4 broad = texture(uNoise, at * 0.31);
  vec4 fine = texture(uNoise, at * 5.3);
  vec4 grit = texture(uNoise, at * 17.0);
  float stones = smoothstep(0.62, 0.86, fine.a) * 0.5 + grit.b * 0.5;
  vec3 color = vec3(0.034, 0.036, 0.034) * mix(0.7, 1.25, broad.r) * mix(0.72, 1.32, stones);
  float sides = strip(abs(at.x), 0.94, 1.02) * step(abs(at.y), 1.86);
  float ends = strip(abs(at.y), 1.78, 1.86) * step(abs(at.x), 1.02);
  float worn = smoothstep(0.36, 0.56, fine.g * 0.55 + broad.g * 0.55 + grit.r * 0.12);
  float kept = 1.0 - smoothstep(1.0, 1.85, reach);
  color = mix(color, vec3(0.3, 0.31, 0.275), max(sides, ends * step(at.y, 0.0)) * worn * kept * 0.8);
  float light = 0.35 + 1.15 * exp(-dot(at - vec2(-0.5, -0.4), at - vec2(-0.5, -0.4)) * 0.32);
  vec2 spot = at / vec2(${(SHADOW_X * 2).toFixed(2)}, ${(SHADOW_Z * 2).toFixed(2)}) + 0.5;
  float inside = step(0.0, spot.x) * step(spot.x, 1.0) * step(0.0, spot.y) * step(spot.y, 1.0);
  float shade = texture(uShadow, spot).r * inside;
  outColor = vec4(color * light * (1.0 - shade * 0.94) * shown, shown);
}`;

const SHADOW_VERTEX = `
out float vHeight;

void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vHeight = world.y;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

const SHADOW_FRAGMENT = `
in float vHeight;
out vec4 outColor;

void main() {
  float near = clamp(1.0 - vHeight / 0.85, 0.0, 1.0);
  outColor = vec4(vec3(near * near * 0.86 + 0.1), 1.0);
}`;

const BLUR = `
uniform sampler2D uSource;
uniform vec2 uStep;

void main() {
  float sum = 0.0;
  float weight = 0.0;

  for (int i = -9; i <= 9; i++) {
    float w = exp(-float(i * i) * 0.035);
    sum += textureLod(uSource, vUv + uStep * float(i), 0.0).r * w;
    weight += w;
  }

  outColor = vec4(sum / weight, 0.0, 0.0, 1.0);
}
`;

const FINISH = `
uniform sampler2D uStage;
uniform float uReveal;
uniform float uCenter;
uniform float uTaken;
uniform float uAspect;
${ShaderChunk.tonemapping_pars_fragment}

void main() {
  vec4 stage = textureLod(uStage, vUv, 0.0);
  vec3 color = AgXToneMapping(stage.rgb);
  float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
  color = max(mix(vec3(luma), color, 1.2), 0.0);
  color = mix(color, color * color * (3.0 - 2.0 * color), 0.4);
  vec3 encoded = mix(1.055 * pow(color, vec3(1.0 / 2.4)) - 0.055, color * 12.92, vec3(lessThanEqual(color, vec3(0.0031308))));

  vec2 away = (vUv - vec2(uCenter, 0.56)) * vec2(uAspect, 1.0);
  float glow = exp(-dot(away, away) * 2.2);
  vec3 wall = mix(vec3(0.056, 0.064, 0.057), vec3(0.132, 0.147, 0.133), glow);
  float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  float clear = mix(0.12, 1.0, smoothstep(uTaken * 0.72, uTaken * 1.12 + 0.001, vUv.x));
  vec3 shown = mix(wall, encoded, clamp(stage.a, 0.0, 1.0));
  shown = mix(wall * 0.86, shown, clear) + grain * 0.008;
  outColor = vec4(shown * uReveal, 1.0);
}
`;

export class BikeInspector implements InspectView {
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(FIELD, 16 / 9, 0.05, 30);
  private readonly shadowCamera = new OrthographicCamera(-SHADOW_X, SHADOW_X, SHADOW_Z, -SHADOW_Z, 0, 2);
  private readonly shadowMaterial = new ShaderMaterial({ glslVersion: GLSL3, vertexShader: SHADOW_VERTEX, fragmentShader: SHADOW_FRAGMENT, side: BackSide });
  private readonly shadows: [WebGLRenderTarget, WebGLRenderTarget];
  private readonly blur = new FullscreenPass(BLUR, { uSource: { value: null }, uStep: { value: new Vector2() } });
  private readonly finish = new FullscreenPass(FINISH, { uStage: { value: null }, uReveal: { value: 0 }, uCenter: { value: 0.5 }, uTaken: { value: 0 }, uAspect: { value: 1.7 }, toneMappingExposure: { value: 1 } });
  private readonly floor: Mesh<PlaneGeometry, ShaderMaterial>;
  private readonly drawing = new Vector2();
  private readonly target = CENTER.clone();
  private readonly wantedTarget = CENTER.clone();
  private readonly point = new Vector3();
  private readonly tint = new Color();
  private readonly touches = new Map<number, Vector2>();
  private readonly shades = new Map<BikeZone, number>();

  private lit = false;
  private stage: WebGLRenderTarget | null = null;
  private model: BikeStatus | null = null;
  private kept: BikeStatus | null = null;
  private condition: Condition | null = null;
  private chosen: ConditionPart | null = null;
  private hovered: ConditionPart | null = null;
  private ready = false;
  private session = 0;
  private compiled: Promise<void> = Promise.resolve();
  private reveal = 0;
  private fit = 5;
  private near = 1;
  private wantedNear = 1;
  private yaw = OVERVIEW.yaw;
  private pitch = OVERVIEW.pitch;
  private wantedYaw = OVERVIEW.yaw;
  private wantedPitch = OVERVIEW.pitch;
  private spinYaw = 0;
  private spinPitch = 0;
  private spread = 0;
  private strayed = 0;
  private pointerX = Infinity;
  private pointerY = 0;
  private pointerMoved = false;
  private rest = 0;
  private width = 0;
  private height = 0;

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly panel: InspectPanel,
  ) {
    const shadow = (): WebGLRenderTarget => new WebGLRenderTarget(300, 500, { type: HalfFloatType, format: RGBAFormat, minFilter: LinearFilter, magFilter: LinearFilter });
    this.shadows = [shadow(), shadow()];
    this.shadowCamera.position.set(0, -0.02, 0);
    this.shadowCamera.up.set(0, 0, 1);
    this.shadowCamera.lookAt(0, 1, 0);

    this.floor = new Mesh(
      new PlaneGeometry(8, 8),
      new ShaderMaterial({
        glslVersion: GLSL3,
        vertexShader: FLOOR_VERTEX,
        fragmentShader: FLOOR_FRAGMENT,
        uniforms: { uNoise: atmosphere.uNoise, uShadow: { value: this.shadows[0].texture } },
        transparent: true,
        premultipliedAlpha: true,
        depthWrite: false,
      }),
    );
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.renderOrder = -1;
    this.scene.add(this.floor);

    const key = new DirectionalLight(0xfff4e6, 2.5);
    key.position.set(-2.4, 3.4, -2.2);
    const rim = new DirectionalLight(0xdfeeff, 2.1);
    rim.position.set(2.6, 2.2, 2.4);
    this.scene.add(key, rim);
    this.bindPointer(panel.stage);
    panel.view = this;
  }

  private lightStage(): void {
    this.lit = true;
    const studio = new Scene();
    const box = new BoxGeometry(1, 1, 1);
    const trash: (BufferGeometry | Material)[] = [box];

    const glow = (x: number, y: number, z: number, w: number, h: number, d: number, r: number, g: number, b: number): void => {
      const material = new MeshBasicMaterial({ color: new Color(r, g, b) });
      const panel = new Mesh(box, material);
      panel.position.set(x, y, z);
      panel.scale.set(w, h, d);
      trash.push(material);
      studio.add(panel);
    };

    const walls = new Mesh(new SphereGeometry(9, 24, 12), new MeshBasicMaterial({ color: new Color(0.05, 0.056, 0.052), side: BackSide }));
    trash.push(walls.geometry, walls.material);
    studio.add(walls);
    glow(-1.5, 5.4, -0.6, 3.6, 0.1, 6.4, 3.4, 3.5, 3.4);
    glow(-6, 2.4, -2.6, 0.1, 3.4, 3, 1.5, 1.45, 1.35);
    glow(6, 2.2, 2.2, 0.1, 3.6, 1.2, 3.2, 3.4, 3.6);
    glow(1.4, 1.8, 6.4, 3.2, 1.1, 0.1, 0.7, 0.74, 0.8);
    glow(0, -1.2, 0, 14, 0.1, 14, 0.028, 0.03, 0.028);

    const generator = new PMREMGenerator(this.renderer);
    this.scene.environment = generator.fromScene(studio, 0.02, 0.1, 20).texture;
    this.scene.environmentIntensity = 0.9;
    generator.dispose();

    for (const item of trash) {
      item.dispose();
    }
  }

  async rehearse(bike: BikeModel, state: RideState): Promise<void> {
    if (this.kept) return;
    if (!this.lit) this.lightStage();

    const { renderer, scene, camera } = this;
    const sample = this.createStage(16, 16);
    this.kept = bike.createStatusModel();
    this.kept.update(state);
    scene.add(this.kept.root);
    this.castShadow();

    renderer.setRenderTarget(sample);
    const compiling = renderer.compileAsync(scene, camera);
    renderer.setRenderTarget(null);
    await compiling;

    renderer.setRenderTarget(sample);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    this.kept.root.removeFromParent();
    sample.dispose();
  }

  private createStage(width: number, height: number): WebGLRenderTarget {
    return new WebGLRenderTarget(width, height, { type: HalfFloatType, format: RGBAFormat, samples: 4, minFilter: LinearFilter, magFilter: LinearFilter });
  }

  open(bike: BikeModel, state: RideState, condition: Condition): void {
    this.close();
    if (!this.lit) this.lightStage();

    const session = ++this.session;
    this.model = bike.createStatusModel();
    this.model.update(state);
    this.scene.add(this.model.root);
    this.condition = condition;
    this.chosen = null;
    this.hovered = null;
    this.reveal = 0;
    this.near = 1.16;
    this.wantedNear = 1;
    this.yaw = OVERVIEW.yaw - 0.34;
    this.pitch = OVERVIEW.pitch + 0.05;
    this.wantedYaw = OVERVIEW.yaw;
    this.wantedPitch = OVERVIEW.pitch;
    this.spinYaw = 0;
    this.spinPitch = 0;
    this.target.copy(CENTER);
    this.wantedTarget.copy(CENTER);
    this.pointerX = Infinity;
    this.width = 0;
    this.shades.clear();
    this.applyTints(1);
    this.castShadow();
    this.ready = false;
    this.wake();
    this.layout();
    this.renderer.setRenderTarget(this.stage);
    const compiling = this.renderer.compileAsync(this.scene, this.camera);
    this.renderer.setRenderTarget(null);

    this.compiled = compiling
      .then(
        () => undefined,
        (error: unknown) => {
          console.warn(error);
        },
      )
      .finally(() => {
        if (session === this.session) this.ready = true;
      });
  }

  close(): void {
    this.session++;
    this.retire();
    this.stage?.dispose();
    this.stage = null;
    this.touches.clear();
    this.panel.stage.classList.remove('held');
  }

  private retire(): void {
    const { model } = this;
    this.model = null;
    if (!model) return;

    model.root.removeFromParent();
    void this.compiled.then(() => {
      model.dispose();
    });
  }

  private castShadow(): void {
    const { renderer, shadows, scene, blur } = this;
    const [first, second] = shadows;
    const { environment } = scene;
    this.floor.visible = false;
    scene.environment = null;
    scene.overrideMaterial = this.shadowMaterial;
    renderer.setRenderTarget(first);
    renderer.render(scene, this.shadowCamera);
    scene.overrideMaterial = null;
    scene.environment = environment;
    this.floor.visible = true;

    for (let i = 0; i < 2; i++) {
      blur.uniforms.uSource.value = first.texture;
      blur.uniforms.uStep.value.set(1 / first.width, 0);
      blur.render(renderer, second);
      blur.uniforms.uSource.value = second.texture;
      blur.uniforms.uStep.value.set(0, 1 / first.height);
      blur.render(renderer, first);
    }

    renderer.setRenderTarget(null);
  }

  private wake(): void {
    this.rest = 0;
  }

  focus(part: ConditionPart | null): void {
    if (!this.model || !this.condition) return;

    this.chosen = part;
    this.panel.highlight(part);
    this.spinYaw = 0;
    this.spinPitch = 0;
    this.wake();

    if (!part) {
      this.wantedTarget.copy(CENTER);
      this.wantedNear = 1;
      this.turnTo(OVERVIEW.yaw, OVERVIEW.pitch);

      return;
    }

    const { yaw, pitch, near } = OUTLOOKS[part];
    const zone = this.worstZone(part);
    const mirrored = PART_INFO[part].sided && zone === PART_INFO[part].zones[1];
    this.model.anchor(zone, this.wantedTarget);
    this.wantedTarget.lerp(CENTER, 0.18);
    this.wantedNear = near;
    this.turnTo((mirrored ? -yaw : yaw) * DEGREE, pitch * DEGREE);
  }

  hover(part: ConditionPart | null): void {
    if (part === this.hovered) return;

    this.hovered = part;
    this.panel.highlight(part ?? this.chosen);
    this.wake();
  }

  private turnTo(yaw: number, pitch: number): void {
    this.wantedYaw = this.yaw + wrapAngle(yaw - this.yaw);
    this.wantedPitch = pitch;
  }

  private worstZone(part: ConditionPart): BikeZone {
    const { zones } = PART_INFO[part];
    const { condition } = this;

    return condition ? zones.reduce((worst, zone) => (condition.zone(zone) > condition.zone(worst) ? zone : worst)) : zones[0];
  }

  turn(x: number, y: number): void {
    this.wantedYaw += x;
    this.wantedPitch = clamp(this.wantedPitch + y, LOWEST, HIGHEST);
    this.wake();
  }

  zoom(amount: number): void {
    this.wantedNear = clamp(this.wantedNear * Math.exp(amount), 0.24, 1.35);
    this.wake();
  }

  private bindPointer(stage: HTMLElement): void {
    const release = (event: PointerEvent): void => {
      if (!this.touches.delete(event.pointerId)) return;

      if (this.touches.size === 0) {
        stage.classList.remove('held');
        if (this.strayed < TAP) this.tap(event.clientX, event.clientY);
      }

      this.spread = 0;
      this.wake();
    };

    stage.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;

      stage.setPointerCapture(event.pointerId);
      if (this.touches.size === 0) this.strayed = 0;
      this.touches.set(event.pointerId, new Vector2(event.clientX, event.clientY));
      this.spinYaw = 0;
      this.spinPitch = 0;
      this.spread = 0;
      stage.classList.add('held');
      this.wake();
    });
    stage.addEventListener('pointermove', (event) => {
      const held = this.touches.get(event.pointerId);

      if (!held) {
        this.pointerX = event.clientX;
        this.pointerY = event.clientY;
        this.pointerMoved = event.pointerType === 'mouse';
        this.wake();

        return;
      }

      this.drag(held, event.clientX, event.clientY);
    });
    stage.addEventListener('pointerleave', () => {
      this.pointerX = Infinity;
      this.pointerMoved = true;
      this.wake();
    });
    stage.addEventListener('pointerup', release);
    stage.addEventListener('pointercancel', release);
    stage.addEventListener(
      'wheel',
      (event) => {
        event.preventDefault();
        this.zoom(clamp(event.deltaY * (event.deltaMode === 1 ? 0.04 : 0.0011), -0.3, 0.3));
      },
      { passive: false },
    );
  }

  private drag(held: Vector2, x: number, y: number): void {
    const dx = x - held.x;
    const dy = y - held.y;
    held.set(x, y);
    this.strayed += Math.abs(dx) + Math.abs(dy);
    this.wake();

    if (this.touches.size > 1) {
      const [a, b] = [...this.touches.values()];
      const spread = a.distanceTo(b);
      if (this.spread > 0) this.zoom(Math.log(this.spread / Math.max(1, spread)));
      this.spread = spread;

      return;
    }

    const scale = 3.6 / Math.max(320, innerHeight);
    const share = Math.min(1, 0.45 + this.near * 0.6);
    this.yaw -= dx * scale * share;
    this.pitch = clamp(this.pitch + dy * scale * share, LOWEST, HIGHEST);
    this.wantedYaw = this.yaw;
    this.wantedPitch = this.pitch;
    this.spinYaw = clamp(lerp(this.spinYaw, -dx * scale * share * 60, 0.45), -3, 3);
    this.spinPitch = clamp(lerp(this.spinPitch, dy * scale * share * 60, 0.45), -2, 2);
  }

  private find(x: number, y: number): ConditionPart | null {
    const zone = this.model?.pick((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2, this.camera) ?? null;

    return zone === null ? null : partOfZone(zone);
  }

  private tap(x: number, y: number): void {
    this.spinYaw = 0;
    this.spinPitch = 0;
    const part = this.find(x, y);
    this.panel.choose(part === this.chosen ? null : part);
  }

  private applyTints(blend: number): boolean {
    const { model, condition } = this;
    if (!model || !condition) return false;

    const spotlight = this.hovered ?? this.chosen;
    let moving = false;

    for (const part of PARTS) {
      const lit = spotlight === null || spotlight === part;

      for (const zone of PART_INFO[part].zones) {
        const level = condition.zone(zone);
        const wanted = lit ? 1 : 0.4;
        const before = this.shades.get(zone) ?? 1;
        const shade = lerp(before, wanted, blend);
        moving ||= Math.abs(shade - wanted) > 0.004;
        this.shades.set(zone, shade);
        model.setShade(zone, shade);

        if (level > 0.02) {
          this.tint.lerpColors(FAINT, SEVERE, smoothstep(0.08, 0.7, level));
          model.setTint(zone, this.tint, spotlight === part ? 0.28 + 0.3 * level : 0.06 + 0.22 * level);
        } else {
          model.setTint(zone, CHOSEN, spotlight === part ? 0.2 : 0);
        }
      }
    }

    const frame = spotlight === null ? 1 : 0.4;

    for (const zone of [BikeZone.Frame, BikeZone.Seat]) {
      const shade = lerp(this.shades.get(zone) ?? 1, frame, blend);
      this.shades.set(zone, shade);
      model.setShade(zone, shade);
    }

    return moving;
  }

  private layout(): void {
    const { renderer, drawing, camera } = this;
    renderer.getDrawingBufferSize(drawing);
    if (this.stage && this.width === drawing.x && this.height === drawing.y) return;

    this.width = drawing.x;
    this.height = drawing.y;
    const scale = Math.min(1, Math.sqrt(LARGEST / (drawing.x * drawing.y)));
    const w = Math.max(2, Math.round(drawing.x * scale));
    const h = Math.max(2, Math.round(drawing.y * scale));
    this.stage?.dispose();
    this.stage = this.createStage(w, h);

    const taken = saturate(this.panel.columnWidth / Math.max(1, innerWidth)) * 0.92;
    const free = 1 - taken;
    const aspect = drawing.x / drawing.y;
    camera.aspect = aspect;
    camera.setViewOffset(w, h, (-taken * w) / 2, 0, w, h);
    camera.updateProjectionMatrix();
    const slope = Math.tan((FIELD * DEGREE) / 2);
    this.fit = Math.max(HALF_HEIGHT / slope, HALF_LENGTH / (slope * aspect * free));
    this.finish.uniforms.uCenter.value = taken + free / 2;
    this.finish.uniforms.uTaken.value = taken;
    this.finish.uniforms.uAspect.value = aspect;
    this.wake();
  }

  private move(dt: number): boolean {
    if (this.touches.size === 0) {
      this.wantedYaw += this.spinYaw * dt;
      this.wantedPitch = clamp(this.wantedPitch + this.spinPitch * dt, LOWEST, HIGHEST);
      this.spinYaw = damp(this.spinYaw, 0, 4.2, dt);
      this.spinPitch = damp(this.spinPitch, 0, 5.4, dt);
    }

    const spinning = Math.abs(this.spinYaw) > 0.02;
    const pace = spinning ? 30 : 4.6;
    this.yaw = damp(this.yaw, this.wantedYaw, pace, dt);
    this.pitch = damp(this.pitch, this.wantedPitch, pace, dt);
    this.near = damp(this.near, this.wantedNear, 5.4, dt);
    this.target.lerp(this.wantedTarget, 1 - Math.exp(-5 * dt));

    const cos = Math.cos(this.pitch);
    const away = this.fit * this.near;
    this.camera.position.set(Math.sin(this.yaw) * cos, Math.sin(this.pitch), Math.cos(this.yaw) * cos).multiplyScalar(away).add(this.target);
    this.camera.position.y = Math.max(0.06, this.camera.position.y);
    this.camera.lookAt(this.target);
    this.camera.updateMatrixWorld();

    return spinning || this.touches.size > 0 || Math.abs(this.yaw - this.wantedYaw) + Math.abs(this.pitch - this.wantedPitch) + Math.abs(this.near - this.wantedNear) > 0.0006;
  }

  private placeMarks(): void {
    const { model, camera, point } = this;
    if (!model) return;

    for (const part of PARTS) {
      model.anchor(this.worstZone(part), point);
      const hidden = Math.abs(point.x) > 0.1 && Math.sign(point.x) !== Math.sign(camera.position.x) && Math.abs(camera.position.x) > 0.5;
      point.project(camera);
      this.panel.mark(part, ((point.x + 1) / 2) * innerWidth, ((1 - point.y) / 2) * innerHeight, !hidden);
    }
  }

  render(elapsed: number): void {
    if (!this.model) return;

    const dt = Math.min(elapsed, 0.05);
    this.layout();
    const moving = this.move(dt);

    if (this.pointerMoved && this.touches.size === 0) {
      this.pointerMoved = false;
      this.hover(Number.isFinite(this.pointerX) ? this.find(this.pointerX, this.pointerY) : null);
    }

    const fading = this.applyTints(1 - Math.exp(-9 * dt));
    if (this.ready) this.reveal = Math.min(1, this.reveal + dt * 3.4);
    if (moving || fading || this.reveal < 1) this.wake();
    if (this.rest > 2) return;

    this.rest++;
    this.placeMarks();
    const { renderer, stage, finish } = this;
    renderer.info.reset();

    if (this.ready && stage) {
      renderer.setRenderTarget(stage);
      renderer.render(this.scene, this.camera);
      finish.uniforms.uStage.value = stage.texture;
    }

    finish.uniforms.uReveal.value = this.reveal * this.reveal * (3 - 2 * this.reveal);
    finish.render(renderer, null);
  }
}
