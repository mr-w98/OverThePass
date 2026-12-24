import { BufferAttribute, ClampToEdgeWrapping, type DataArrayTexture, DataTexture, DynamicDrawUsage, FloatType, GLSL3, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, LinearMipmapLinearFilter, Mesh, NearestFilter, type PerspectiveCamera, RGBAFormat, RedFormat, ShaderMaterial, type Texture, UnsignedByteType, Vector2 } from 'three';
import { Quality } from '../../core/types';
import { ATMOSPHERE_FUNCTIONS, ATMOSPHERE_PARS, atmosphere, SkyMaterial } from '../../render/atmosphere';
import { COVER, coverUniforms } from '../terrain/CoverMap';
import { LAND_LIGHT, MEADOW } from '../terrain/landLight';
import { ViewVolume } from '../vegetation/Scatter';
import type { RidgeField } from './RidgeField';
import { LAND_FRAGMENT, LAND_VERTEX } from './ridgeGlsl';
import { CENTER, FAR, NEAR } from './ridgePlan';
import { CEILING } from './ridgeSample';

const LEAF = 5;
const LEVELS = 13;
const SPREAD = 4.5;
const HEADROOM = 460;
const CELLS: Record<Quality, number> = {
  [Quality.Low]: 12,
  [Quality.Medium]: 16,
  [Quality.High]: 24,
  [Quality.Ultra]: 32,
};

const fill = (source: string): string => {
  return source.replace('${PARS}', ATMOSPHERE_PARS).replace('${FUNCTIONS}', ATMOSPHERE_FUNCTIONS).replace('${LIGHT}', LAND_LIGHT).replace('${MEADOW}', MEADOW).replace('${COVER}', COVER);
};

const texture = (data: Float32Array | Uint8Array, width: number, height: number, format: typeof RGBAFormat | typeof RedFormat, smooth: boolean): DataTexture => {
  const map = new DataTexture(data as Uint8Array<ArrayBuffer>, width, height, format, data instanceof Float32Array ? FloatType : UnsignedByteType);
  map.wrapS = ClampToEdgeWrapping;
  map.wrapT = ClampToEdgeWrapping;
  map.magFilter = smooth ? LinearFilter : NearestFilter;
  map.minFilter = smooth ? LinearMipmapLinearFilter : NearestFilter;
  map.generateMipmaps = smooth;
  map.anisotropy = smooth ? 8 : 1;
  map.needsUpdate = true;

  return map;
};

const patch = (cells: number): { position: BufferAttribute; index: BufferAttribute } => {
  const side = cells + 1;
  const points = new Float32Array(side * side * 3);
  const index = new Uint16Array(cells * cells * 6);
  let at = 0;

  for (let j = 0; j < side; j++) {
    for (let i = 0; i < side; i++) {
      points.set([i / cells, j / cells, 0], (j * side + i) * 3);
    }
  }

  for (let j = 0; j < cells; j++) {
    for (let i = 0; i < cells; i++) {
      const a = j * side + i;
      index.set((i + j) % 2 === 0 ? [a, a + 1, a + side + 1, a, a + side + 1, a + side] : [a, a + 1, a + side, a + 1, a + side + 1, a + side], at);
      at += 6;
    }
  }

  return { position: new BufferAttribute(points, 3), index: new BufferAttribute(index, 1) };
};

class NodeSet {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;

  private nodes = new Float32Array(1024 * 3);
  private attribute!: InstancedBufferAttribute;
  private count = 0;

  constructor(material: ShaderMaterial, cells: number) {
    this.mesh = new Mesh(new InstancedBufferGeometry(), material);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.shape(cells);
  }

  shape(cells: number): void {
    this.mesh.geometry.dispose();
    const geometry = new InstancedBufferGeometry();
    const { position, index } = patch(cells);
    geometry.setAttribute('position', position);
    geometry.setIndex(index);
    this.mesh.geometry = geometry;
    this.bind();
  }

  private bind(): void {
    this.attribute = new InstancedBufferAttribute(this.nodes, 3);
    this.attribute.setUsage(DynamicDrawUsage);
    this.mesh.geometry.setAttribute('iNode', this.attribute);
  }

  push(east: number, north: number, size: number): void {
    if ((this.count + 1) * 3 > this.nodes.length) {
      const wider = new Float32Array(this.nodes.length * 2);
      wider.set(this.nodes);
      this.nodes = wider;
      this.bind();
    }

    this.nodes.set([east, north, size], this.count * 3);
    this.count++;
  }

  flush(): void {
    this.mesh.geometry.instanceCount = this.count;
    this.attribute.clearUpdateRanges();
    this.attribute.addUpdateRange(0, this.count * 3);
    this.attribute.needsUpdate = true;
    this.count = 0;
  }
}

export class RidgeTerrain {
  readonly uniforms;
  readonly ahead: NodeSet;
  readonly behind: NodeSet;
  readonly material: ShaderMaterial;

  private readonly maps: DataTexture[];
  private readonly view = new ViewVolume();
  private readonly eye = new Vector2();

  constructor(
    field: RidgeField,
    { color, detail }: { color: DataArrayTexture; detail: DataArrayTexture },
    private readonly origin: { readonly x: number; readonly z: number },
  ) {
    const { skin, far } = field;
    const land = texture(skin.height, NEAR.columns, NEAR.rows, RGBAFormat, false);
    const farLand = texture(far.height, FAR.size, FAR.size, RGBAFormat, false);
    const cover = texture(skin.cover, NEAR.columns, NEAR.rows, RGBAFormat, true);
    const relief = texture(skin.relief, NEAR.columns, NEAR.rows, RGBAFormat, true);
    const trail = texture(skin.trail, NEAR.columns, NEAR.rows, RGBAFormat, true);
    const farRelief = texture(far.relief, FAR.size, FAR.size, RGBAFormat, true);
    const ceiling = texture(skin.ceiling, CEILING.columns, CEILING.rows, RedFormat, false);
    this.maps = [land, farLand, cover, relief, trail, farRelief, ceiling];
    this.uniforms = {
      ...atmosphere,
      uLand: { value: land },
      uFarLand: { value: farLand },
      uLandCover: { value: cover },
      uTrail: { value: trail },
      uRidgeOrigin: { value: new Vector2() },
    };
    this.material = new SkyMaterial({
      glslVersion: GLSL3,
      vertexShader: fill(LAND_VERTEX),
      fragmentShader: fill(LAND_FRAGMENT),
      defines: { FINE: 1 },
      uniforms: {
        ...this.uniforms,
        ...coverUniforms,
        uEyeSpot: { value: this.eye },
        uCells: { value: 24 },
        uRelief: { value: relief },
        uFarRelief: { value: farRelief },
        uGroundColor: { value: color },
        uGroundDetail: { value: detail },
      },
    });
    this.ahead = new NodeSet(this.material, CELLS[Quality.High]);
    this.behind = new NodeSet(this.material, CELLS[Quality.Medium]);
    this.behind.mesh.visible = false;
  }

  get textures(): readonly Texture[] {
    return this.maps;
  }

  bindCeiling(): void {
    atmosphere.uCeiling.value = this.maps[6];
    this.follow();
  }

  private follow(): void {
    const { x, z } = this.origin;
    this.uniforms.uRidgeOrigin.value.set(x, z);
    atmosphere.uCeilingFrame.value.set((x - NEAR.west) / CEILING.cell, (CENTER - z - NEAR.south) / CEILING.cell, 1 / CEILING.cell, 0);
  }

  setQuality(quality: Quality): void {
    const cells = CELLS[quality];
    this.material.uniforms.uCells.value = cells;
    this.ahead.shape(cells);
    this.behind.shape(cells);
    const fine = quality !== Quality.Low;

    if ('FINE' in this.material.defines !== fine) {
      this.material.defines = fine ? { FINE: 1 } : {};
      this.material.needsUpdate = true;
    }
  }

  update(camera: PerspectiveCamera): void {
    this.follow();
    this.view.aim(camera);
    this.eye.set(camera.position.x + this.origin.x, CENTER - camera.position.z - this.origin.z);
    this.select(this.ahead, this.view);
  }

  selectBehind(camera: PerspectiveCamera): void {
    this.view.aim(camera);
    this.select(this.behind, this.view);
  }

  private select(set: NodeSet, view: ViewVolume): void {
    const size = LEAF * 2 ** (LEVELS - 1);
    const i0 = Math.floor(this.eye.x / size);
    const j0 = Math.floor(this.eye.y / size);

    for (let j = j0 - 1; j <= j0 + 1; j++) {
      for (let i = i0 - 1; i <= i0 + 1; i++) {
        this.visit(set, view, i * size, j * size, size);
      }
    }

    set.flush();
  }

  private visit(set: NodeSet, view: ViewVolume, east: number, north: number, size: number): void {
    const dx = Math.max(east - this.eye.x, 0, this.eye.x - east - size);
    const dy = Math.max(north - this.eye.y, 0, this.eye.y - north - size);
    const nearest = Math.hypot(dx, dy);
    if (nearest > 24000) return;

    const x = east - this.origin.x;
    const z = CENTER - north - size - this.origin.z;
    const reach = Math.min(HEADROOM + nearest * 0.12, 40 + (nearest + size * 1.5) * 1.2);
    const { y } = view.eye;
    if (!view.seesBox(x, y - reach - 40, z, x + size, y + reach, z + size)) return;

    if (size > LEAF && nearest < (size / 2) * SPREAD) {
      const half = size / 2;
      this.visit(set, view, east, north, half);
      this.visit(set, view, east + half, north, half);
      this.visit(set, view, east, north + half, half);
      this.visit(set, view, east + half, north + half, half);

      return;
    }

    set.push(east, north, size);
  }

  dispose(): void {
    this.ahead.mesh.geometry.dispose();
    this.behind.mesh.geometry.dispose();
    this.material.dispose();
    atmosphere.uCeiling.value = null;

    for (const map of this.maps) {
      map.dispose();
    }
  }
}
