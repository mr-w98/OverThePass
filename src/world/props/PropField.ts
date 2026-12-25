import { BatchedMesh, type Material, Matrix4, type PerspectiveCamera, type Texture, Vector4, type WebGLRenderer } from 'three';
import type { FineGeometry, PropLibrary } from './PropLibrary';

const CAPACITY = 8192;
const STAGGER = 4;
const HOLD = 1.13;
const LEAP = 14;
const FADE_SECONDS = 0.45;
const FADE_STEPS = 64;
const UNSET = -1;
const HIDDEN = -2;

interface Fade {
  slot: number;
  ghost: number;
  shown: number;
}

export class PropField {
  readonly mesh: BatchedMesh;

  private readonly batch: BatchedMesh;
  private readonly geometries: Int32Array[];
  private readonly model = new Int16Array(CAPACITY).fill(-1);
  private readonly level = new Int8Array(CAPACITY).fill(UNSET);
  private readonly fading = new Uint8Array(CAPACITY);
  private readonly looks = new Float32Array(CAPACITY * 4);
  private readonly place = new Float32Array(CAPACITY * 3);
  private readonly matrix = new Matrix4();
  private readonly look = new Vector4();
  private readonly fades: Fade[] = [];
  private readonly eye = { x: 0, y: 0, z: 0 };
  private focal = 900;
  private tolerance = 0.8;
  private limit = 1400;
  private used = 0;
  private turn = 0;
  private fine: FineGeometry[] = [];
  private anisotropy = 0;
  private wanted = 8;

  constructor(private readonly library: PropLibrary, material: Material) {
    this.batch = new BatchedMesh(CAPACITY, library.verts, library.indices, material);
    this.mesh = this.batch;
    this.batch.frustumCulled = false;
    this.batch.matrixAutoUpdate = false;
    this.batch.sortObjects = false;
    this.batch.onBeforeRender = (...given): void => {
      BatchedMesh.prototype.onBeforeRender.apply(this.batch, given);
      this.filterTextures(given[0]);
    };

    this.geometries = library.models.map((model) =>
      Int32Array.from(model.levels, (level) => {
        const id = level.geometry ? this.batch.addGeometry(level.geometry) : -1;
        level.geometry = null;

        return id;
      }),
    );

    const probe = this.batch.addInstance(0);
    this.batch.setColorAt(probe, this.look.set(1, 1, 1, 1));
    this.batch.deleteInstance(probe);
  }

  private filterTextures(renderer: WebGLRenderer): void {
    if (this.anisotropy === this.wanted) return;

    const extension = renderer.extensions.get('EXT_texture_filter_anisotropic') as { TEXTURE_MAX_ANISOTROPY_EXT: number } | null;
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const { color, detail, atlas } = this.library.textures;
    this.anisotropy = this.wanted;

    if (!extension) return;

    const amount = Math.max(1, Math.min(this.wanted, renderer.capabilities.getMaxAnisotropy()));

    for (const texture of [color, detail, atlas] as Texture[]) {
      const handle = (renderer.properties.get(texture) as { __webglTexture?: WebGLTexture }).__webglTexture;

      if (!handle) {
        this.anisotropy = 0;
        continue;
      }

      const target = texture === atlas ? gl.TEXTURE_2D : gl.TEXTURE_2D_ARRAY;
      renderer.state.activeTexture(gl.TEXTURE0);
      renderer.state.bindTexture(target, handle);
      gl.texParameterf(target, extension.TEXTURE_MAX_ANISOTROPY_EXT, amount);
    }
  }

  refine(list: FineGeometry[]): void {
    this.fine = list;
  }

  get refined(): boolean {
    return this.fine.length === 0;
  }

  configure(tolerance: number, limit: number, anisotropy: number): void {
    this.tolerance = tolerance;
    this.limit = limit;
    this.wanted = anisotropy;
  }

  add(model: number, matrix: Matrix4, look: Vector4, gently = false): number {
    const slot = this.batch.addInstance(this.geometries[model][this.geometries[model].length - 1]);
    this.model[slot] = model;
    this.level[slot] = UNSET;
    this.fading[slot] = 0;
    this.used = Math.max(this.used, slot + 1);
    this.setMatrix(slot, matrix);
    this.setLook(slot, look);
    this.choose(slot, true);
    if (gently && this.level[slot] >= 0) this.blend(slot, UNSET);

    return slot;
  }

  remove(slot: number): void {
    this.finish(slot);
    this.batch.deleteInstance(slot);
    this.model[slot] = -1;
  }

  hide(slot: number): void {
    this.finish(slot);
    this.batch.setVisibleAt(slot, false);
    this.model[slot] = -1;
  }

  private finish(slot: number): void {
    if (this.fading[slot] === 0) return;

    const at = this.fades.findIndex((fade) => fade.slot === slot);
    const [{ ghost }] = this.fades.splice(at, 1);
    this.fading[slot] = 0;
    if (ghost !== UNSET) this.batch.deleteInstance(ghost);
    if (this.level[slot] === HIDDEN) this.batch.setVisibleAt(slot, false);
    this.tint(slot, slot, 1);
  }

  private tint(slot: number, source: number, shown: number): void {
    const look = this.look.fromArray(this.looks, source * 4);
    const step = Math.min(FADE_STEPS - 1, Math.max(1, Math.round(Math.abs(shown) * FADE_STEPS)));

    if (shown < 1) {
      look.y += step * 10;
      if (shown < 0) look.z += 10;
    }

    this.batch.setColorAt(slot, look);
  }

  private blend(slot: number, before: number): void {
    const { batch } = this;
    let ghost = UNSET;

    if (before >= 0 && this.level[slot] >= 0) {
      ghost = batch.addInstance(this.geometries[this.model[slot]][before]);
      this.model[ghost] = -1;
      batch.getMatrixAt(slot, this.matrix);
      batch.setMatrixAt(ghost, this.matrix);
    }

    this.fades.push({ slot, ghost, shown: 0 });
    this.fading[slot] = 1;
    this.mix(this.fades[this.fades.length - 1]);
  }

  private mix({ slot, ghost, shown }: Fade): void {
    this.tint(slot, slot, this.level[slot] === HIDDEN ? Math.min(-0.001, -shown) : shown);
    if (ghost !== UNSET) this.tint(ghost, slot, Math.min(-0.001, -shown));
  }

  private advance(dt: number): void {
    for (let i = this.fades.length - 1; i >= 0; i--) {
      const fade = this.fades[i];
      fade.shown += dt / FADE_SECONDS;

      if (fade.shown >= 1) {
        this.finish(fade.slot);
      } else {
        this.mix(fade);
      }
    }
  }

  setMatrix(slot: number, matrix: Matrix4): void {
    const e = matrix.elements;
    this.place[slot * 3] = e[12];
    this.place[slot * 3 + 1] = e[13];
    this.place[slot * 3 + 2] = e[14];
    const { scale } = this.library.models[this.model[slot]];
    this.matrix.copy(matrix);
    const out = this.matrix.elements;

    for (const k of [0, 1, 2, 4, 5, 6, 8, 9, 10]) {
      out[k] *= scale;
    }

    this.batch.setMatrixAt(slot, this.matrix);
    if (this.fading[slot] === 0) return;

    const { ghost } = this.fades.find((fade) => fade.slot === slot) as Fade;
    if (ghost !== UNSET) this.batch.setMatrixAt(ghost, this.matrix);
  }

  getMatrix(slot: number, out: Matrix4): Matrix4 {
    this.batch.getMatrixAt(slot, out);
    const { scale } = this.library.models[this.model[slot]];

    for (const k of [0, 1, 2, 4, 5, 6, 8, 9, 10]) {
      out.elements[k] /= scale;
    }

    return out;
  }

  setLook(slot: number, look: Vector4): void {
    look.toArray(this.looks, slot * 4);
    if (this.fading[slot] === 0) this.batch.setColorAt(slot, look);
  }

  getLook(slot: number, out: Vector4): Vector4 {
    return out.fromArray(this.looks, slot * 4);
  }

  private choose(slot: number, instant = false): void {
    if (this.fading[slot] === 1) {
      if (!instant) return;

      this.finish(slot);
    }

    const model = this.model[slot];
    const { eye, place } = this;
    const { radius, levels } = this.library.models[model];
    const distance = Math.hypot(place[slot * 3] - eye.x, place[slot * 3 + 1] - eye.y, place[slot * 3 + 2] - eye.z);
    const reach = Math.max(0.5, distance - radius);

    const before = this.level[slot];
    const least = before === HIDDEN ? 1.1 * HOLD : 1.1;

    if (reach > this.limit * (before === HIDDEN ? 1 / HOLD : 1) || (radius * 2 * this.focal) / reach < least) {
      if (before === HIDDEN) return;

      this.level[slot] = HIDDEN;

      if (instant || before === UNSET) {
        this.batch.setVisibleAt(slot, false);
      } else {
        this.blend(slot, before);
      }

      return;
    }

    const allowed = (this.tolerance * reach) / this.focal;
    const ids = this.geometries[model];
    let level = Math.max(0, before);

    while (level > 0 && levels[level].error > allowed) {
      level--;
    }

    while (level < levels.length - 1 && levels[level + 1].error * (before >= 0 ? HOLD : 1) <= allowed) {
      level++;
    }

    while (ids[level] < 0) {
      level++;
    }

    if (before === level) return;
    if (before === HIDDEN) this.batch.setVisibleAt(slot, true);

    this.level[slot] = level;
    this.batch.setGeometryIdAt(slot, ids[level]);
    if (!instant) this.blend(slot, before);
  }

  update(camera: PerspectiveCamera, height: number, dt = 1 / 60): void {
    const { x, y, z } = camera.position;
    const leapt = Math.hypot(x - this.eye.x, y - this.eye.y, z - this.eye.z) > LEAP;
    this.eye.x = camera.position.x;
    this.eye.y = camera.position.y;
    this.eye.z = camera.position.z;
    this.focal = camera.projectionMatrix.elements[5] * height * 0.5;

    const next = this.fine.pop();

    if (next) {
      this.geometries[next.model][next.level] = this.batch.addGeometry(next.geometry);
    }

    this.advance(dt);
    if (leapt) this.settle();
    this.turn = (this.turn + 1) % STAGGER;

    for (let slot = this.turn; slot < this.used; slot += STAGGER) {
      if (this.model[slot] >= 0) this.choose(slot);
    }
  }

  settle(): void {
    for (let slot = 0; slot < this.used; slot++) {
      if (this.model[slot] >= 0) this.choose(slot, true);
    }
  }

  shift(dx: number, dy: number, dz: number): void {
    for (let slot = 0; slot < this.used; slot++) {
      if (this.model[slot] < 0) continue;

      this.batch.getMatrixAt(slot, this.matrix);
      const e = this.matrix.elements;
      e[12] += dx;
      e[13] += dy;
      e[14] += dz;
      this.batch.setMatrixAt(slot, this.matrix);
      this.place[slot * 3] += dx;
      this.place[slot * 3 + 1] += dy;
      this.place[slot * 3 + 2] += dz;
    }

    for (const { slot, ghost } of this.fades) {
      if (ghost === UNSET) continue;

      this.batch.getMatrixAt(slot, this.matrix);
      this.batch.setMatrixAt(ghost, this.matrix);
    }

    this.eye.x += dx;
    this.eye.y += dy;
    this.eye.z += dz;
  }
}
