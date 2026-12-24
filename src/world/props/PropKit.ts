import type { Texture } from 'three';
import { Quality } from '../../core/types';
import type { Route } from '../../road/route';
import { Breakage } from './Breakage';
import { PropField } from './PropField';
import { PropLibrary } from './PropLibrary';
import { type PropMaterial, createPropMaterial } from './PropMaterial';
import { type ChunkMaterials, createChunkMaterials } from './chunkMaterials';

const COARSE = 512;
const FULL = 1024;

export class PropKit {
  readonly field: PropField;
  readonly surface: PropMaterial;
  readonly materials: ChunkMaterials = createChunkMaterials();
  readonly breakage: Breakage;
  readonly textures: readonly Texture[];
  height = 1080;

  private refining = false;

  static async load(route: Route, quality: Quality, base: string): Promise<PropKit> {
    return new PropKit(route, await PropLibrary.load(base, quality === Quality.Low ? COARSE : FULL));
  }

  private constructor(
    route: Route,
    private readonly library: PropLibrary,
  ) {
    this.surface = createPropMaterial(library.textures);
    this.field = new PropField(library, this.surface.material);
    this.breakage = new Breakage(route, library, this.field);
    this.textures = Object.values(library.textures) as Texture[];
  }

  sharpen(): void {
    if (this.refining) return;

    this.refining = true;
    this.library.refine().then(
      (list) => this.field.refine(list),
      (error: unknown) => console.warn(error),
    );
  }
}
