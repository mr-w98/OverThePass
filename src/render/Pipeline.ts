import { BackSide, Color, DepthTexture, DirectionalLight, Euler, GLSL3, Group, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, NearestFilter, NoToneMapping, type Object3D, PMREMGenerator, PerspectiveCamera, PlaneGeometry, RGBAFormat, RGFormat, Scene, ShaderMaterial, SphereGeometry, type Texture, UnsignedIntType, Vector2, Vector3, Vector4, WebGLRenderTarget, WebGLRenderer } from 'three';
import { LENS } from '../camera/lens';
import { type GraphicsSettings, Smoothing } from '../core/settings';
import { MapId, Quality, type Shiftable, type WeatherState } from '../core/types';
import { ATMOSPHERE_FUNCTIONS, ATMOSPHERE_PARS, SkyMaterial, atmosphere, createStormFog, frameIndex, installAtmosphere, turnSky } from './atmosphere';
import { FullscreenPass } from './fullscreen';
import type { SceneLook } from './look';
import { STORM_LOOK } from './look';
import { ADAPT, COMPOSITE, COPY, GLARE, COVER, MOTION, OCCLUSION, OCCLUSION_BLUR, RESOLVE, SHADE } from './passes';

const SKY_VERTEX = /* glsl */ `
out vec3 vRay;
uniform mat4 uInverseProjection;

void main() {
  vec4 view = uInverseProjection * vec4(position.xy * 2.0, 1.0, 1.0);
  vRay = (view.xyz / view.w) * mat3(viewMatrix);
  gl_Position = vec4(position.xy * 2.0, 0.999999, 1.0);
}
`;

const SKY_FRAGMENT = /* glsl */ `
in vec3 vRay;
out vec4 outColor;
${ATMOSPHERE_PARS}
${ATMOSPHERE_FUNCTIONS}

void main() {
  vec3 ray = normalize(vRay);
  float low = exp(-max(ray.y, 0.0) * mix(9.0, 4.2, smoothstep(0.008, 0.03, uFogDensity)));
  float curtain = textureLod(uNoise, ray.xz * 0.62 + vec2(uFogDrift.x * 0.0014, ray.y * 0.5 + uTime * 0.02), 1.5).g;
  vec3 color = mix(stormSky(ray), stormHaze(ray), low * (1.0 - uDusk * 0.62));
  outColor = vec4(color * (1.0 + (curtain - 0.5) * 0.16 * uRain), 1.0);
}
`;


const OCCLUSION_PIXELS = 2560 * 1440;

interface OcclusionLevel {
  scale: number;
  directions: number;
  steps: number;
}

const OCCLUSION_LEVELS: Record<Quality, OcclusionLevel | null> = {
  [Quality.Low]: null,
  [Quality.Medium]: { scale: 0.5, directions: 2, steps: 3 },
  [Quality.High]: { scale: 0.5, directions: 3, steps: 4 },
  [Quality.Ultra]: { scale: 1, directions: 3, steps: 5 },
};

interface MirrorLevel {
  height: number;
  every: number;
}

const MIRROR_LEVELS: Record<Quality, MirrorLevel | null> = {
  [Quality.Low]: null,
  [Quality.Medium]: { height: 0.12, every: 3 },
  [Quality.High]: { height: 0.15, every: 2 },
  [Quality.Ultra]: { height: 0.18, every: 1 },
};

const ORIGIN = new Vector3();
const MIRROR_ASPECT = 1.7;
const ADAPT_RATE = 1.3;

const REFLECTION_SCALE: Record<Quality, number> = {
  [Quality.Low]: 0.3,
  [Quality.Medium]: 0.4,
  [Quality.High]: 0.5,
  [Quality.Ultra]: 0.75,
};

const COCKPIT_SAMPLES: Record<Quality, number> = {
  [Quality.Low]: 2,
  [Quality.Medium]: 4,
  [Quality.High]: 4,
  [Quality.Ultra]: 8,
};

const HALTON = Array.from({ length: 16 }, (_, i): [number, number] => {
  const radical = (base: number): number => {
    let index = i + 1;
    let fraction = 1;
    let value = 0;

    while (index > 0) {
      fraction /= base;
      value += fraction * (index % base);
      index = Math.floor(index / base);
    }

    return value - 0.5;
  };

  return [radical(2), radical(3)];
});

const colorTarget = (samples = 0, mipmaps = false): WebGLRenderTarget => {
  return new WebGLRenderTarget(4, 4, {
    type: HalfFloatType,
    format: RGBAFormat,
    samples,
    depthBuffer: samples > 0,
    minFilter: mipmaps ? LinearMipmapLinearFilter : LinearFilter,
    magFilter: LinearFilter,
    generateMipmaps: mipmaps,
  });
};

export type { SceneLook } from './look';

export interface MirrorStage {
  enter(camera: PerspectiveCamera): void;
  leave(): void;
}

interface Targets {
  adapted: [WebGLRenderTarget, WebGLRenderTarget];
  glare: [WebGLRenderTarget, WebGLRenderTarget];
  mirror: WebGLRenderTarget;
  world: WebGLRenderTarget;
  shaded: WebGLRenderTarget;
  occlusion: WebGLRenderTarget;
  occlusionSwap: WebGLRenderTarget;
  history: [WebGLRenderTarget, WebGLRenderTarget];
  soft: WebGLRenderTarget;
  effects: WebGLRenderTarget;
  motion: WebGLRenderTarget;
  cockpit: WebGLRenderTarget;
}

export class Pipeline implements Shiftable {
  readonly renderer: WebGLRenderer;
  readonly world = new Scene();
  readonly effects = new Scene();
  readonly cockpit = new Scene();
  readonly camera = new PerspectiveCamera(72, 16 / 9, LENS.near, 2600);
  readonly cockpitCamera = new PerspectiveCamera(72, 16 / 9, 0.025, 14);
  private readonly mirrorCamera = new PerspectiveCamera(54, MIRROR_ASPECT, 0.4, 1400);
  readonly soft: { value: Texture | null } = { value: null };
  readonly softMatrix = { value: new Matrix4() };
  readonly softView = { value: new Matrix4() };
  readonly softReady = { value: 0 };
  readonly mirror: { value: Texture | null } = { value: null };
  readonly mirrorMatrix = { value: new Matrix4() };
  readonly mirrorReady = { value: 0 };
  readonly frameIndex = frameIndex;
  readonly renderSize = new Vector2(4, 4);
  readonly outputSize = new Vector2(4, 4);

  fade = 1;
  daze = 0;
  readonly stance = new Euler(0, 0, 0, 'YXZ');
  sunlight = 1;
  closeUp = false;
  stage: MirrorStage | null = null;

  private graphics: GraphicsSettings;
  private look: SceneLook = STORM_LOOK;
  private readonly clip = new Vector2();
  private targets!: Targets;
  private readonly copy: FullscreenPass;
  private readonly occlusion: FullscreenPass;
  private readonly occlusionBlur: FullscreenPass;
  private readonly shade: FullscreenPass;
  private readonly resolve: FullscreenPass;
  private readonly motion: FullscreenPass;
  private readonly cover: FullscreenPass;
  private readonly adapt: FullscreenPass;
  private readonly glare: FullscreenPass;
  private readonly composite: FullscreenPass;
  private readonly sky: ShaderMaterial;
  private readonly sun = new DirectionalLight(0xffffff, 0.5);
  private readonly cockpitSun = new DirectionalLight(0xffffff, 0.35);
  private readonly skyRoom = new Scene();
  private readonly generator: PMREMGenerator;
  private environment: WebGLRenderTarget | null = null;
  private litStorm = -1;
  private litClearing = -1;

  private readonly plainProjection = new Matrix4();
  private readonly current = new Matrix4();
  private readonly reproject = new Matrix4();
  private readonly previous = new Matrix4();
  private readonly shiftMatrix = new Matrix4();
  private readonly jitter = new Vector2();
  private readonly sunPoint = new Vector3();
  private readonly facing = new Vector3();
  private readonly beneath = new Vector3(0, -0.55, 0);
  private flip = 0;
  private hasPrevious = false;
  private viewWidth = 4;
  private viewHeight = 4;
  private deviceRatio = 1;
  private mirrorTurn = 0;
  private lensAmount = 1;
  private lens: Texture | null = null;

  constructor(canvas: HTMLCanvasElement, graphics: GraphicsSettings) {
    installAtmosphere();
    this.graphics = graphics;

    this.renderer = new WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    this.renderer.toneMapping = NoToneMapping;
    this.renderer.setClearColor(new Color(0, 0, 0), 0);
    this.renderer.info.autoReset = false;
    this.generator = new PMREMGenerator(this.renderer);

    const clip = { value: this.clip.set(this.camera.near, this.camera.far) };
    const empty = { value: null };
    this.copy = new FullscreenPass(COPY, { uColor: { ...empty }, uDepth: { ...empty }, uClip: clip, uTexel: { value: new Vector2() } });
    this.occlusion = new FullscreenPass(
      OCCLUSION,
      { uDepth: { ...empty }, uClip: clip, uTexel: { value: new Vector2() }, uUnproject: { value: new Vector4() }, uFrame: this.frameIndex, uReach: { value: 0.95 } },
      { DIRECTIONS: 3, STEPS: 4 },
    );
    this.occlusionBlur = new FullscreenPass(OCCLUSION_BLUR, { uOcclusion: { ...empty }, uStep: { value: new Vector2() } });
    this.shade = new FullscreenPass(SHADE, { uColor: { ...empty }, uOcclusion: { ...empty }, uDepth: { ...empty }, uClip: clip, uFogDensity: atmosphere.uFogDensity, uStrength: { value: 0.9 } });
    this.resolve = new FullscreenPass(RESOLVE, {
      uColor: { ...empty },
      uDepth: { ...empty },
      uHistory: { ...empty },
      uReproject: { value: this.reproject },
      uJitter: { value: this.jitter },
      uSourceSize: { value: this.renderSize },
      uTargetSize: { value: this.outputSize },
      uValid: { value: 0 },
      uFreeze: { value: 0 },
    });
    this.motion = new FullscreenPass(
      MOTION,
      {
        uColor: { ...empty },
        uDepth: { ...empty },
        uReproject: { value: this.reproject },
        uShutter: { value: 0 },
        uFrame: this.frameIndex,
        uResolution: { value: this.outputSize },
      },
      { SAMPLES: 18 },
    );
    this.cover = new FullscreenPass(COVER, { uCockpit: { ...empty }, uSoft: { ...empty }, uSpread: { value: new Vector2() } }, {}, true);
    this.adapt = new FullscreenPass(ADAPT, { uSoft: { ...empty }, uBefore: { ...empty }, uBlend: { value: 1 } });
    this.composite = new FullscreenPass(COMPOSITE, {
      uAdapted: { ...empty },
      uWorld: { ...empty },
      uSoft: { ...empty },
      uEffects: { ...empty },
      uCockpit: { ...empty },
      uLens: { ...empty },
      uLensAmount: { value: 0 },
      uExposure: { value: 1 },
      uTime: { value: 0 },
      uFade: { value: 1 },
      uGrain: { value: 0.5 },
      uSharpness: { value: 0.3 },
      uDaze: { value: 0 },
      uEffectsJitter: { value: new Vector2() },
      uResolution: { value: this.outputSize },
      toneMappingExposure: { value: 1 },
      uGrade: { value: new Vector3() },
      uGradeLow: { value: new Vector3() },
      uGradeMiddle: { value: new Vector3() },
      uGradeHigh: { value: new Vector3() },
      uGlare: { ...empty },
      uSunSpot: { value: new Vector4() },
      uSunColor: atmosphere.uSunColor,
    });
    this.glare = new FullscreenPass(GLARE, { uSoft: { ...empty }, uCockpit: { ...empty }, uBefore: { ...empty }, uSunSpot: { value: new Vector4() }, uSunlit: { value: 1 }, uBlend: { value: 1 } });

    this.sky = new SkyMaterial({
      glslVersion: GLSL3,
      vertexShader: SKY_VERTEX,
      fragmentShader: SKY_FRAGMENT,
      uniforms: { ...atmosphere, uInverseProjection: { value: this.camera.projectionMatrixInverse } },
      depthWrite: false,
      depthTest: true,
    });
    const dome = new Mesh(new PlaneGeometry(1, 1), this.sky);
    dome.frustumCulled = false;
    dome.renderOrder = 5;
    this.world.add(dome);
    this.world.fog = createStormFog();
    this.effects.fog = this.world.fog;
    this.world.add(this.sun, this.sun.target);
    this.cockpit.add(this.cockpitSun, this.cockpitSun.target);
    const { shadow } = this.cockpitSun;
    shadow.mapSize.set(2048, 2048);
    shadow.bias = -0.0006;
    shadow.normalBias = 0.004;
    shadow.radius = 2;
    Object.assign(shadow.camera, { left: -1.15, right: 1.15, top: 1.05, bottom: -1.05, near: 34, far: 44 });
    shadow.camera.updateProjectionMatrix();

    this.buildSkyRoom();
    this.rebuild();
  }

  private buildSkyRoom(): void {
    const material = new SkyMaterial({
      glslVersion: GLSL3,
      side: BackSide,
      uniforms: atmosphere,
      vertexShader: 'out vec3 vRay; void main() { vRay = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `#define SKY_FILL
in vec3 vRay;
out vec4 outColor;
${ATMOSPHERE_PARS}
${ATMOSPHERE_FUNCTIONS}
void main() {
  vec3 ray = normalize(vRay);
  vec3 sky = mix(stormHaze(ray), stormSky(ray), smoothstep(0.0, 0.3, ray.y));
  outColor = vec4(mix(uAmbientGround * 0.8, sky, smoothstep(-0.09, 0.05, ray.y)), 1.0);
}`,
    });
    this.skyRoom.add(new Mesh(new SphereGeometry(5, 48, 24), material));
  }

  dress(look: SceneLook): void {
    this.look = look;
    turnSky(look.shadows);
    this.camera.far = look.far;
    this.mirrorCamera.far = Math.min(look.far, look.shadows ? 16000 : 1400);
    this.mirrorCamera.updateProjectionMatrix();
    this.clip.set(this.camera.near, this.camera.far);
    this.litStorm = -1;
    this.cockpitSun.castShadow = look.shadows && this.graphics.cockpitDetail > Quality.Low;
    this.renderer.shadowMap.enabled = this.cockpitSun.castShadow;
    const { uniforms } = this.composite;
    uniforms.uGrade.value.set(look.grade, look.key, look.dimmest);
    uniforms.uGradeLow.value.copy(look.low);
    uniforms.uGradeMiddle.value.copy(look.middle);
    uniforms.uGradeHigh.value.copy(look.high);
    this.cut();
  }

  updateLighting(weather: WeatherState, force = false): void {
    const sun = atmosphere.uSunColor.value;
    const strength = Math.max(sun.x, sun.y, sun.z, 1e-3);
    const direction = atmosphere.uSunDirection.value;

    for (const light of [this.sun, this.cockpitSun]) {
      light.color.setRGB(sun.x / strength, sun.y / strength, sun.z / strength);
      light.intensity = 0.35 + strength * 0.75;
      light.target.position.copy(this.camera.position).addScaledVector(this.look.shadows ? this.beneath : ORIGIN, 1);
      light.position.copy(light.target.position).addScaledVector(direction, 40);
      light.updateMatrixWorld();
      light.target.updateMatrixWorld();
    }

    const drift = Math.abs(weather.storm - this.litStorm) + Math.abs(weather.clearing - this.litClearing) * 1.6;

    if (!force && drift < 0.09) return;

    this.litStorm = weather.storm;
    this.litClearing = weather.clearing;
    const next = this.generator.fromScene(this.skyRoom, 0, 0.1, 20);
    this.world.environment = next.texture;
    this.cockpit.environment = next.texture;
    this.environment?.dispose();
    this.environment = next;
  }

  get fresh(): boolean {
    return !this.hasPrevious;
  }

  get settings(): Readonly<GraphicsSettings> {
    return this.graphics;
  }

  private get temporal(): boolean {
    return this.graphics.smoothing !== Smoothing.Off;
  }

  configure(graphics: GraphicsSettings): void {
    const before = this.graphics;
    this.graphics = graphics;

    if (before.smoothing !== graphics.smoothing || before.cockpitDetail !== graphics.cockpitDetail || before.ambientOcclusion !== graphics.ambientOcclusion) this.rebuild();

    this.layout();
  }

  private rebuild(): void {
    this.release();

    const samples = this.graphics.smoothing === Smoothing.TemporalMultisample ? 4 : 0;
    const depth = new DepthTexture(4, 4, UnsignedIntType);
    depth.minFilter = NearestFilter;
    depth.magFilter = NearestFilter;
    const world = new WebGLRenderTarget(4, 4, { type: HalfFloatType, format: RGBAFormat, samples, depthTexture: depth });
    const effects = new WebGLRenderTarget(4, 4, { type: HalfFloatType, format: RGBAFormat, depthTexture: depth });
    const occlusionTarget = (): WebGLRenderTarget => new WebGLRenderTarget(4, 4, { type: HalfFloatType, format: RGFormat, depthBuffer: false });

    const adapted = (): WebGLRenderTarget => new WebGLRenderTarget(1, 1, { type: HalfFloatType, format: RGBAFormat, depthBuffer: false });

    this.targets = {
      adapted: [adapted(), adapted()],
      glare: [adapted(), adapted()],
      mirror: new WebGLRenderTarget(4, 4, { type: HalfFloatType, format: RGBAFormat, samples: 4, minFilter: LinearFilter, magFilter: LinearFilter }),
      world,
      effects,
      shaded: colorTarget(),
      occlusion: occlusionTarget(),
      occlusionSwap: occlusionTarget(),
      history: [colorTarget(), colorTarget()],
      soft: colorTarget(0, true),
      motion: colorTarget(),
      cockpit: colorTarget(COCKPIT_SAMPLES[this.graphics.cockpitDetail], true),
    };

    const level = OCCLUSION_LEVELS[this.graphics.ambientOcclusion];

    if (level) {
      this.occlusion.material.defines = { DIRECTIONS: level.directions, STEPS: level.steps };
      this.occlusion.material.needsUpdate = true;
    }

    this.soft.value = this.targets.soft.texture;
    this.mirror.value = this.targets.mirror.texture;
    this.cut();
  }

  private release(): void {
    if (!this.targets) return;

    const { history, adapted, glare, ...rest } = this.targets;

    for (const target of [...Object.values(rest), ...history, ...adapted, ...glare]) {
      target.dispose();
    }
  }

  setLens(texture: Texture | null, amount: number): void {
    this.lens = texture;
    this.lensAmount = amount;
  }

  resize(width: number, height: number, deviceRatio: number): void {
    this.viewWidth = Math.max(1, width);
    this.viewHeight = Math.max(1, height);
    this.deviceRatio = deviceRatio;
    this.layout();
  }

  private layout(): void {
    const { output, renderScale, reflections, ambientOcclusion } = this.graphics;
    const limit = this.renderer.capabilities.maxTextureSize;
    const aspect = this.viewWidth / this.viewHeight;
    let height = output === 'native' ? this.viewHeight * this.deviceRatio : Number(output);
    height = Math.min(height, limit / Math.max(1, aspect), limit);
    const outW = Math.max(2, Math.round(height * aspect));
    const outH = Math.max(2, Math.round(height));
    const scale = Math.min(renderScale, limit / Math.max(outW, outH));
    const w = Math.max(2, Math.round(outW * scale));
    const h = Math.max(2, Math.round(outH * scale));
    const level = OCCLUSION_LEVELS[ambientOcclusion];
    const shareO = Math.min(level?.scale ?? 0.5, Math.sqrt(OCCLUSION_PIXELS / (w * h)));
    const shareR = REFLECTION_SCALE[reflections];
    const mirrorHeight = Math.max(32, Math.round(outH * (MIRROR_LEVELS[this.graphics.cockpitDetail]?.height ?? 0)));
    const { mirror, world, effects, shaded, occlusion, occlusionSwap, history, soft, motion, cockpit } = this.targets;

    this.renderer.setPixelRatio(1);
    this.renderer.setSize(outW, outH, false);
    this.outputSize.set(outW, outH);
    this.renderSize.set(w, h);
    mirror.setSize(Math.round(mirrorHeight * MIRROR_ASPECT), mirrorHeight);
    world.setSize(w, h);
    effects.setSize(w, h);
    shaded.setSize(w, h);
    occlusion.setSize(Math.max(2, Math.round(w * shareO)), Math.max(2, Math.round(h * shareO)));
    occlusionSwap.setSize(occlusion.width, occlusion.height);
    history[0].setSize(outW, outH);
    history[1].setSize(outW, outH);
    motion.setSize(outW, outH);
    cockpit.setSize(outW, outH);
    soft.setSize(Math.max(2, Math.round(outW * shareR)), Math.max(2, Math.round(outH * shareR)));

    this.camera.aspect = aspect;
    this.cut();
  }

  cut(): void {
    this.hasPrevious = false;
    this.softReady.value = 0;
    this.mirrorReady.value = 0;
  }

  shift(dx: number, dy: number, dz: number): void {
    this.shiftMatrix.makeTranslation(-dx, -dy, -dz);
    this.previous.multiply(this.shiftMatrix);
    this.softMatrix.value.multiply(this.shiftMatrix);
    this.softView.value.multiply(this.shiftMatrix);
  }

  async compile(bodies: readonly Object3D[], samples: readonly Mesh[]): Promise<void> {
    const { renderer } = this;
    const extra = [...bodies, ...samples];
    const stage = new Group();
    const homes = extra.map((node) => node.parent);
    renderer.setRenderTarget(this.targets.world);
    const jobs = [renderer.compileAsync(this.world, this.camera)];
    renderer.setRenderTarget(this.targets.effects);
    jobs.push(renderer.compileAsync(this.effects, this.camera));
    renderer.setRenderTarget(this.targets.cockpit);
    jobs.push(renderer.compileAsync(this.cockpit, this.cockpitCamera));

    if (extra.length > 0) {
      renderer.setRenderTarget(this.targets.world);
      stage.add(...extra);
      this.world.add(stage);
      jobs.push(renderer.compileAsync(stage, this.camera, this.world));
      this.world.remove(stage);
      extra.forEach((node, i) => homes[i]?.add(node));
    }

    renderer.setRenderTarget(null);
    await Promise.all(jobs);

    for (const program of renderer.info.programs ?? []) {
      program.getUniforms();
    }

    if (extra.length > 0) this.rehearse(extra);

    for (const { geometry } of samples) {
      geometry.dispose();
    }
  }

  private rehearse(nodes: Object3D[]): void {
    const { renderer, world } = this;
    const homes = nodes.map((node) => node.parent);
    const culled: Object3D[] = [];

    for (const node of nodes) {
      node.traverse((part) => {
        if (!part.frustumCulled) return;

        part.frustumCulled = false;
        culled.push(part);
      });
    }

    world.add(...nodes);
    renderer.setRenderTarget(this.targets.world);
    renderer.render(world, this.camera);
    renderer.setRenderTarget(null);
    world.remove(...nodes);
    nodes.forEach((node, i) => homes[i]?.add(node));

    for (const part of culled) {
      part.frustumCulled = true;
    }
  }

  render(dt: number): void {
    const { renderer, camera, targets, graphics } = this;
    const frozen = dt <= 0;
    renderer.info.reset();
    if (this.temporal) this.frameIndex.value = (this.frameIndex.value + 1) % 4096;

    camera.near = this.closeUp ? LENS.close : LENS.near;
    this.clip.x = camera.near;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    this.plainProjection.copy(camera.projectionMatrix);
    this.current.multiplyMatrices(this.plainProjection, camera.matrixWorldInverse);
    if (!this.hasPrevious) this.previous.copy(this.current);
    this.reproject.copy(this.current).invert().premultiply(this.previous);

    this.syncCockpitCamera();
    if (!frozen) this.reflectBehind();

    if (this.temporal) {
      const [jx, jy] = HALTON[this.frameIndex.value % HALTON.length];
      this.jitter.set(jx, jy);
      camera.projectionMatrix.elements[8] -= (2 * jx) / this.renderSize.x;
      camera.projectionMatrix.elements[9] -= (2 * jy) / this.renderSize.y;
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    } else {
      this.jitter.set(0, 0);
    }

    this.sky.uniforms.uInverseProjection.value = camera.projectionMatrixInverse;
    renderer.autoClear = true;
    renderer.setRenderTarget(targets.cockpit);
    renderer.render(this.cockpit, this.cockpitCamera);
    this.lendBikeShadow();

    renderer.autoClear = false;
    renderer.setRenderTarget(targets.world);
    renderer.clear();
    if (this.hasPrevious && this.daze < 0.02) this.hideCovered();
    renderer.setRenderTarget(targets.world);
    renderer.render(this.world, camera);
    renderer.autoClear = true;

    const depth = targets.world.depthTexture;
    let lit = targets.world.texture;

    if (OCCLUSION_LEVELS[graphics.ambientOcclusion]) lit = this.occlude(depth);

    let resolved = lit;

    if (this.temporal) {
      const source = targets.history[this.flip];
      const target = targets.history[1 - this.flip];
      this.resolve.uniforms.uColor.value = lit;
      this.resolve.uniforms.uDepth.value = depth;
      this.resolve.uniforms.uHistory.value = source.texture;
      this.resolve.uniforms.uValid.value = this.hasPrevious ? 1 : 0;
      this.resolve.uniforms.uFreeze.value = frozen ? 1 : 0;
      this.resolve.render(renderer, target);
      this.flip = 1 - this.flip;
      resolved = target.texture;
    }

    this.copy.uniforms.uColor.value = resolved;
    this.copy.uniforms.uDepth.value = depth;
    this.copy.uniforms.uTexel.value.set(0.5 / targets.soft.width, 0.5 / targets.soft.height);
    this.copy.render(renderer, targets.soft);
    this.softMatrix.value.copy(this.current);
    this.softView.value.copy(camera.matrixWorldInverse);
    this.softReady.value = 1;
    this.adaptTo(dt);
    this.aimGlare(dt);

    renderer.autoClear = false;
    renderer.setRenderTarget(targets.effects);
    renderer.clear(true, false, false);
    renderer.render(this.effects, camera);
    renderer.autoClear = true;

    let world = resolved;

    if (graphics.motionBlur > 0.01 && !frozen) {
      this.motion.uniforms.uColor.value = resolved;
      this.motion.uniforms.uDepth.value = depth;
      this.motion.uniforms.uShutter.value = Math.min(1.5, (graphics.motionBlur * 1.6) / 60 / dt);
      this.motion.render(renderer, targets.motion);
      world = targets.motion.texture;
    }

    this.previous.copy(this.current);
    this.hasPrevious = true;

    this.present(world);
  }

  private lendBikeShadow(): void {
    const { shadow, castShadow } = this.cockpitSun;
    const depth = shadow.map?.depthTexture ?? null;
    const usable = castShadow && depth !== null && !this.stageFallen;
    atmosphere.uBikeReady.value = usable ? 1 : 0;
    atmosphere.uBikeMap.value = depth;
    if (usable) atmosphere.uBikeMatrix.value.copy(shadow.matrix);
  }

  private get stageFallen(): boolean {
    return this.stage === null;
  }

  private hideCovered(): void {
    const { cover, targets } = this;
    cover.uniforms.uCockpit.value = targets.cockpit.texture;
    cover.uniforms.uSoft.value = targets.soft.texture;
    cover.uniforms.uSpread.value.set(12 / 1080 / this.camera.aspect, 12 / 1080);
    cover.render(this.renderer, targets.world);
  }

  private adaptTo(dt: number): void {
    const { adapt, targets } = this;
    const [before, after] = targets.adapted;
    adapt.uniforms.uSoft.value = targets.soft.texture;
    adapt.uniforms.uBefore.value = before.texture;
    adapt.uniforms.uBlend.value = this.hasPrevious ? 1 - Math.exp(-ADAPT_RATE * dt) : 1;
    adapt.render(this.renderer, after);
    targets.adapted = [after, before];
  }

  private aimGlare(dt: number): void {
    const spot = this.composite.uniforms.uSunSpot.value as Vector4;

    if (this.look.map !== MapId.Ridge) {
      spot.set(0, 0, 0, 0);
      return;
    }

    const { glare, targets, camera, sunPoint } = this;
    const { uSunDirection } = atmosphere;
    sunPoint.copy(uSunDirection.value).multiplyScalar(1000).add(camera.position).applyMatrix4(this.current);
    camera.getWorldDirection(this.facing);
    const ahead = this.facing.dot(uSunDirection.value) > 0.05 ? 1 : 0;
    spot.set(sunPoint.x * 0.5 + 0.5, sunPoint.y * 0.5 + 0.5, ahead, camera.aspect);
    const [before, after] = targets.glare;
    glare.uniforms.uSoft.value = targets.soft.texture;
    glare.uniforms.uCockpit.value = targets.cockpit.texture;
    glare.uniforms.uBefore.value = before.texture;
    glare.uniforms.uSunlit.value = this.sunlight;
    glare.uniforms.uBlend.value = this.hasPrevious ? 1 - Math.exp(-14 * dt) : 1;
    (glare.uniforms.uSunSpot.value as Vector4).copy(spot);
    glare.render(this.renderer, after);
    targets.glare = [after, before];
  }

  private reflectBehind(): void {
    const { renderer, camera, mirrorCamera, stage, softReady } = this;
    const level = MIRROR_LEVELS[this.graphics.cockpitDetail];

    if (!level || !stage) {
      this.mirrorReady.value = 0;

      return;
    }

    this.mirrorTurn = (this.mirrorTurn + 1) % level.every;
    if (this.mirrorTurn !== 0 && this.mirrorReady.value > 0) return;

    mirrorCamera.position.copy(camera.position);
    mirrorCamera.rotation.set(-0.05 - this.stance.x, this.stance.y + Math.PI, -this.stance.z, 'YXZ');
    mirrorCamera.updateMatrixWorld();

    const ready = softReady.value;
    softReady.value = 0;
    stage.enter(mirrorCamera);
    this.sky.uniforms.uInverseProjection.value = mirrorCamera.projectionMatrixInverse;
    renderer.setRenderTarget(this.targets.mirror);
    renderer.render(this.world, mirrorCamera);
    stage.leave();
    softReady.value = ready;

    this.mirrorMatrix.value.extractRotation(mirrorCamera.matrixWorldInverse).premultiply(mirrorCamera.projectionMatrix);
    this.mirrorReady.value = 1;
  }

  private syncCockpitCamera(): void {
    const { camera, cockpitCamera } = this;
    cockpitCamera.fov = camera.fov;
    cockpitCamera.aspect = camera.aspect;
    cockpitCamera.position.copy(camera.position);
    cockpitCamera.quaternion.copy(camera.quaternion);
    cockpitCamera.updateProjectionMatrix();
    cockpitCamera.updateMatrixWorld();
  }

  private occlude(depth: Texture | null): Texture {
    const { renderer, targets } = this;
    const { occlusion, occlusionSwap, shaded } = targets;
    const tangent = Math.tan((this.camera.fov * Math.PI) / 360);
    const { uniforms } = this.occlusion;
    uniforms.uDepth.value = depth;
    uniforms.uTexel.value.set(1 / this.renderSize.x, 1 / this.renderSize.y);
    uniforms.uUnproject.value.set(2 * tangent * this.camera.aspect, 2 * tangent, -tangent * this.camera.aspect, -tangent);
    this.occlusion.render(renderer, occlusion);

    this.occlusionBlur.uniforms.uOcclusion.value = occlusion.texture;
    this.occlusionBlur.uniforms.uStep.value.set(1 / occlusion.width, 0);
    this.occlusionBlur.render(renderer, occlusionSwap);
    this.occlusionBlur.uniforms.uOcclusion.value = occlusionSwap.texture;
    this.occlusionBlur.uniforms.uStep.value.set(0, 1 / occlusion.height);
    this.occlusionBlur.render(renderer, occlusion);

    this.shade.uniforms.uDepth.value = depth;
    this.shade.uniforms.uColor.value = targets.world.texture;
    this.shade.uniforms.uOcclusion.value = occlusion.texture;
    this.shade.render(renderer, shaded);

    return shaded.texture;
  }

  private present(world: Texture): void {
    const { targets, graphics } = this;
    const { uniforms } = this.composite;
    uniforms.uAdapted.value = targets.adapted[0].texture;
    uniforms.uGlare.value = targets.glare[0].texture;
    uniforms.uWorld.value = world;
    uniforms.uSoft.value = targets.soft.texture;
    uniforms.uEffects.value = targets.effects.texture;
    uniforms.uEffectsJitter.value.set(this.jitter.x / this.renderSize.x, this.jitter.y / this.renderSize.y);
    uniforms.uCockpit.value = targets.cockpit.texture;
    uniforms.uLens.value = this.lens;
    uniforms.uLensAmount.value = this.lens ? this.lensAmount * graphics.lensDrops : 0;
    uniforms.uExposure.value = graphics.brightness * 1.12;
    uniforms.uTime.value = atmosphere.uTime.value;
    uniforms.uFade.value = this.fade;
    uniforms.uGrain.value = graphics.filmGrain;
    uniforms.uSharpness.value = graphics.sharpness;
    uniforms.uDaze.value = this.daze;
    this.composite.render(this.renderer, null);
  }
}
