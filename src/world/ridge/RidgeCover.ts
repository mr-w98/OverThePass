import { BufferAttribute, BufferGeometry, CustomBlending, DstAlphaFactor, DstColorFactor, DoubleSide, DynamicDrawUsage, GLSL3, HalfFloatType, type IUniform, LinearFilter, Mesh, OrthographicCamera, RGBAFormat, Scene, ShaderMaterial, WebGLRenderTarget, type WebGLRenderer, ZeroFactor } from 'three';
import { ATMOSPHERE_PARS } from '../../render/atmosphere';
import { COVER_REACH, coverUniforms } from '../terrain/CoverMap';
import { COVER_FRAGMENT } from './ridgeGlsl';

const SNAP = 16;
const MARKS = 1600;
const STEP = 0.35;
const HALF_WIDTH = 0.15;

interface Mark {
  x: number;
  z: number;
  sideX: number;
  sideZ: number;
  weight: number;
}

export class RidgeCover {
  private readonly scene = new Scene();
  private readonly strips = new Scene();
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quad: Mesh<BufferGeometry, ShaderMaterial>;
  private readonly strip: Mesh<BufferGeometry, ShaderMaterial>;
  private readonly points = new Float32Array(MARKS * 4 * 4);
  private readonly attribute = new BufferAttribute(this.points, 4);
  private target: WebGLRenderTarget | null = null;
  private size = 1024;
  private dirty = true;
  private last: Mark | null = null;
  private written = 0;
  private drawn = 0;

  constructor(land: Record<string, IUniform>) {
    const triangle = new BufferGeometry();
    triangle.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.quad = new Mesh(
      triangle,
      new ShaderMaterial({
        glslVersion: GLSL3,
        vertexShader: 'out vec2 vUv2; void main() { vUv2 = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }',
        fragmentShader: COVER_FRAGMENT.replace('${PARS}', ATMOSPHERE_PARS),
        depthTest: false,
        depthWrite: false,
        uniforms: { ...land, uCoverFrame: coverUniforms.uCoverFrame },
      }),
    );
    const geometry = new BufferGeometry();
    const index = new Uint16Array(MARKS * 6);

    for (let i = 0; i < MARKS; i++) {
      const a = i * 4;
      index.set([a, a + 1, a + 2, a + 1, a + 3, a + 2], i * 6);
    }

    this.attribute.setUsage(DynamicDrawUsage);
    geometry.setAttribute('aMark', this.attribute);
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(MARKS * 12), 3));
    geometry.setIndex(new BufferAttribute(index, 1));
    geometry.setDrawRange(0, 0);
    this.strip = new Mesh(
      geometry,
      new ShaderMaterial({
        glslVersion: GLSL3,
        vertexShader: `in vec4 aMark;
uniform vec4 uCoverFrame;
out float vAcross;
out float vWeight;
void main() {
  vAcross = aMark.z;
  vWeight = aMark.w;
  gl_Position = vec4((aMark.xy - uCoverFrame.xy) * uCoverFrame.z * 2.0, 0.0, 1.0);
}`,
        fragmentShader: `in float vAcross;
in float vWeight;
out vec4 outColor;
void main() {
  float press = vWeight * (1.0 - smoothstep(0.35, 1.0, abs(vAcross)));
  outColor = vec4(1.0, 1.0 - press, 1.0 - press, 1.0);
}`,
        side: DoubleSide,
        depthTest: false,
        depthWrite: false,
        transparent: true,
        blending: CustomBlending,
        blendSrc: DstColorFactor,
        blendDst: ZeroFactor,
        blendSrcAlpha: DstAlphaFactor,
        blendDstAlpha: ZeroFactor,
        uniforms: { uCoverFrame: coverUniforms.uCoverFrame },
      }),
    );
    this.quad.frustumCulled = false;
    this.strip.frustumCulled = false;
    this.scene.add(this.quad);
    this.strips.add(this.strip);
  }

  setDetail(size: number): void {
    if (size === this.size) return;

    this.size = size;
    this.rest();
  }

  press(x: number, z: number, headX: number, headZ: number, weight: number): void {
    const { last } = this;
    if (last && Math.hypot(x - last.x, z - last.z) < STEP) return;

    const next: Mark = { x, z, sideX: -headZ * HALF_WIDTH * 2, sideZ: headX * HALF_WIDTH * 2, weight };
    this.last = next;
    if (!last || weight <= 0.02 || Math.hypot(x - last.x, z - last.z) > 3) return;

    const at = (this.written % MARKS) * 16;
    const write = (k: number, mark: Mark, side: number): void => {
      this.points.set([mark.x + mark.sideX * side, mark.z + mark.sideZ * side, side, mark.weight], at + k * 4);
    };
    write(0, last, -1);
    write(1, last, 1);
    write(2, next, -1);
    write(3, next, 1);
    this.written++;
    this.attribute.addUpdateRange(at, 16);
    this.attribute.needsUpdate = true;
  }

  lift(): void {
    this.last = null;
  }

  forget(): void {
    this.last = null;
    this.written = 0;
    this.drawn = 0;
    this.dirty = true;
  }

  shift(dx: number, dz: number): void {
    const frame = coverUniforms.uCoverFrame.value;
    frame.x += dx;
    frame.y += dz;

    for (let at = 0; at < this.points.length; at += 4) {
      this.points[at] += dx;
      this.points[at + 1] += dz;
    }

    if (this.last) this.last = { ...this.last, x: this.last.x + dx, z: this.last.z + dz };
    this.attribute.clearUpdateRanges();
    this.attribute.needsUpdate = true;
  }

  rest(): void {
    this.target?.dispose();
    this.target = null;
    this.dirty = true;
  }

  update(renderer: WebGLRenderer, x: number, y: number, z: number): void {
    const frame = coverUniforms.uCoverFrame.value;

    if (this.dirty || Math.abs(x - frame.x) > SNAP * 0.6 || Math.abs(z - frame.y) > SNAP * 0.6 || Math.abs(y - frame.w) > 24) {
      frame.set(Math.round(x / SNAP) * SNAP, Math.round(z / SNAP) * SNAP, 1 / (COVER_REACH * 2), Math.round(y));
      this.dirty = true;
    }

    if (!this.dirty && this.drawn === this.written) return;

    this.target ??= new WebGLRenderTarget(this.size, this.size, { type: HalfFloatType, format: RGBAFormat, minFilter: LinearFilter, magFilter: LinearFilter, generateMipmaps: false, depthBuffer: false });
    coverUniforms.uCover.value = this.target.texture;
    const before = renderer.getRenderTarget();
    const { autoClear } = renderer;
    renderer.autoClear = false;
    renderer.setRenderTarget(this.target);

    if (this.dirty) {
      renderer.render(this.scene, this.camera);
      this.drawn = Math.max(0, this.written - MARKS);
    }

    this.drawStrips(renderer);
    renderer.setRenderTarget(before);
    renderer.autoClear = autoClear;
    this.dirty = false;
  }

  private drawStrips(renderer: WebGLRenderer): void {
    const { geometry } = this.strip;

    while (this.drawn < this.written) {
      const from = this.drawn % MARKS;
      const count = Math.min(this.written - this.drawn, MARKS - from);
      geometry.setDrawRange(from * 6, count * 6);
      renderer.render(this.strips, this.camera);
      this.drawn += count;
    }
  }

  dispose(): void {
    this.rest();
    this.quad.geometry.dispose();
    this.quad.material.dispose();
    this.strip.geometry.dispose();
    this.strip.material.dispose();
  }
}
