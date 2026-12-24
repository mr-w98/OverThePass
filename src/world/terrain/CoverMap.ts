import { BufferAttribute, BufferGeometry, CustomBlending, DoubleSide, DstAlphaFactor, DstColorFactor, GLSL3, HalfFloatType, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, Mesh, OrthographicCamera, RGBAFormat, Scene, ShaderMaterial, type Texture, Vector4, WebGLRenderTarget, type WebGLRenderer, ZeroFactor } from 'three';
import { atmosphere } from '../../render/atmosphere';
import { grid } from './landLight';

const REACH = 128;
const SNAP = 16;
const DEPTH = 420;

export const COVER_REACH = REACH;

export const COVER = /* glsl */ `
uniform highp sampler2D uCover;
uniform highp vec4 uCoverFrame;

vec4 coverAt(vec2 place) {
  vec4 cover = textureLod(uCover, (place - uCoverFrame.xy) * uCoverFrame.z + 0.5, 0.0);
  cover.r += uCoverFrame.w;

  return cover;
}
`;

const PLACE = /* glsl */ `
uniform highp vec4 uCoverFrame;

vec4 onMap(vec3 place) {
  return vec4((place.xz - uCoverFrame.xy) * uCoverFrame.z * 2.0, clamp((uCoverFrame.w - place.y) / ${DEPTH.toFixed(1)}, -0.99, 0.99), 1.0);
}
`;

const LAND_VERTEX = /* glsl */ `
in vec4 aMix;
in vec4 aZone;
in vec4 aGrow;
out float vHeight;
out vec2 vPlace;
out vec4 vKind;
${PLACE}

void main() {
  vec3 place = (modelMatrix * vec4(position, 1.0)).xyz;
  vHeight = place.y - uCoverFrame.w;
  vPlace = place.xz;
  vKind = vec4(aGrow.x, aMix.y, aZone.y, aGrow.y);
  gl_Position = onMap(place);
}
`;

const LAND_FRAGMENT = /* glsl */ `
in float vHeight;
in vec2 vPlace;
in vec4 vKind;
out vec4 outColor;
uniform sampler2D uNoise;

void main() {
  float broad = textureLod(uNoise, vPlace * ${grid(0.0137)} + 0.31, 0.0).g;
  float local = textureLod(uNoise, vPlace * ${grid(0.047)} + 0.83, 0.0).g;
  float bare = smoothstep(0.2, 0.36, broad * 0.45 + local * 0.55);
  float growth = vKind.x * mix(0.3, 1.0, bare) * mix(0.72, 1.24, local);
  outColor = vec4(vHeight, clamp(growth, 0.0, 1.2), vKind.y, vKind.z);
}
`;

const DISC_VERTEX = /* glsl */ `
in vec3 aDisc;
out vec2 vSpot;
flat out float vFloor;
${PLACE}

void main() {
  vSpot = position.xy * 1.1;
  vFloor = aDisc.z > 2.4 ? 0.0 : 0.2;
  vec3 place = (modelMatrix * vec4(aDisc.x, 0.0, aDisc.y, 1.0)).xyz;
  place.xz += vSpot * aDisc.z;
  gl_Position = onMap(vec3(place.x, uCoverFrame.w, place.z));
}
`;

const DISC_FRAGMENT = /* glsl */ `
in vec2 vSpot;
flat in float vFloor;
out vec4 outColor;

void main() {
  outColor = vec4(1.0, mix(vFloor, 1.0, smoothstep(0.86, 1.08, length(vSpot))), 1.0, 1.0);
}
`;

export interface CoverPiece {
  land: Mesh;
  discs: Mesh | null;
  x: number;
  z: number;
  radius: number;
}

export const coverUniforms = { uCover: { value: null as Texture | null }, uCoverFrame: { value: new Vector4(0, 0, 1 / (REACH * 2), 0) } };

export class CoverMap {
  private readonly uniforms = coverUniforms;
  readonly trigger: Mesh;

  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly pieces = new Set<CoverPiece>();
  private readonly landMaterial: ShaderMaterial;
  private readonly discMaterial: ShaderMaterial;
  private readonly quad = new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), 3);
  private readonly quadIndex = new BufferAttribute(new Uint16Array([0, 1, 2, 2, 1, 3]), 1);
  private target: WebGLRenderTarget | null = null;
  private size = 1024;
  private dirty = true;

  constructor() {
    this.landMaterial = new ShaderMaterial({ glslVersion: GLSL3, vertexShader: LAND_VERTEX, fragmentShader: LAND_FRAGMENT, side: DoubleSide, uniforms: { uCoverFrame: this.uniforms.uCoverFrame, uNoise: atmosphere.uNoise } });
    this.discMaterial = new ShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: DISC_VERTEX,
      fragmentShader: DISC_FRAGMENT,
      side: DoubleSide,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: CustomBlending,
      blendSrc: DstColorFactor,
      blendDst: ZeroFactor,
      blendSrcAlpha: DstAlphaFactor,
      blendDstAlpha: ZeroFactor,
      uniforms: { uCoverFrame: this.uniforms.uCoverFrame },
    });

    const speck = new BufferGeometry();
    speck.setAttribute('position', new BufferAttribute(new Float32Array(9), 3));
    this.trigger = new Mesh(speck, new ShaderMaterial({ vertexShader: 'void main() { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }', fragmentShader: 'void main() { gl_FragColor = vec4(0.0); }', colorWrite: false, depthWrite: false, depthTest: false }));
    this.trigger.frustumCulled = false;
    this.trigger.matrixAutoUpdate = false;
    this.trigger.renderOrder = -100;
    this.trigger.onBeforeRender = (renderer): void => {
      if (this.dirty) this.draw(renderer);
    };
  }

  setDetail(size: number): void {
    if (size === this.size) return;

    this.size = size;
    this.rest();
  }

  add(source: Mesh, discs: Float32Array | null, x: number, z: number, radius: number): CoverPiece {
    const land = new Mesh(source.geometry, this.landMaterial);
    const piece: CoverPiece = { land, discs: discs && discs.length > 0 ? this.buildDiscs(discs) : null, x, z, radius };

    for (const mesh of [piece.land, piece.discs]) {
      if (!mesh) continue;

      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(source.matrix);
      this.scene.add(mesh);
    }

    this.pieces.add(piece);
    if (this.covers(piece)) this.dirty = true;

    return piece;
  }

  private buildDiscs(list: Float32Array): Mesh {
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute('position', this.quad);
    geometry.setIndex(this.quadIndex);
    geometry.setAttribute('aDisc', new InstancedBufferAttribute(list, 3));
    geometry.instanceCount = list.length / 3;
    const mesh = new Mesh(geometry, this.discMaterial);
    mesh.renderOrder = 1;

    return mesh;
  }

  remove(piece: CoverPiece): void {
    this.pieces.delete(piece);
    this.scene.remove(piece.land);
    if (!piece.discs) return;

    this.scene.remove(piece.discs);
    piece.discs.geometry.dispose();
  }

  shift(dx: number, dz: number): void {
    const frame = this.uniforms.uCoverFrame.value;
    frame.x += dx;
    frame.y += dz;

    for (const { land, discs } of this.pieces) {
      for (const mesh of [land, discs]) {
        if (!mesh) continue;

        mesh.matrix.elements[12] += dx;
        mesh.matrix.elements[14] += dz;
      }
    }
  }

  private covers({ land, x, z, radius }: CoverPiece): boolean {
    const frame = this.uniforms.uCoverFrame.value;
    const e = land.matrix.elements;

    return Math.abs(x + e[12] - frame.x) < REACH + radius && Math.abs(z + e[14] - frame.y) < REACH + radius;
  }

  follow(x: number, y: number, z: number): void {
    const frame = this.uniforms.uCoverFrame.value;
    if (Math.abs(x - frame.x) < SNAP * 0.6 && Math.abs(z - frame.y) < SNAP * 0.6 && Math.abs(y - frame.w) < 24) return;

    frame.x = Math.round(x / SNAP) * SNAP;
    frame.y = Math.round(z / SNAP) * SNAP;
    frame.w = Math.round(y);
    this.dirty = true;
  }

  rest(): void {
    this.target?.dispose();
    this.target = null;
    this.dirty = true;
  }

  private draw(renderer: WebGLRenderer): void {
    this.target ??= new WebGLRenderTarget(this.size, this.size, { type: HalfFloatType, format: RGBAFormat, minFilter: LinearFilter, magFilter: LinearFilter, generateMipmaps: false });
    this.uniforms.uCover.value = this.target.texture;

    for (const piece of this.pieces) {
      const shown = this.covers(piece);
      piece.land.visible = shown;
      if (piece.discs) piece.discs.visible = shown;
    }

    const before = renderer.getRenderTarget();
    const { autoClear } = renderer;
    renderer.autoClear = true;
    renderer.setRenderTarget(this.target);
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(before);
    renderer.autoClear = autoClear;
    this.dirty = false;
  }
}
