import { type Box3, BufferAttribute, BufferGeometry, DataArrayTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RGBAFormat, RepeatWrapping, SRGBColorSpace, type Sphere, type Texture, UnsignedByteType, type Vector3 } from 'three';
import type { LayerRequest, LoaderReply, PackHead, PackRequest, PackStreams } from './loader.worker';
import { MODEL_NAMES, type ModelName } from './models';

export interface FineGeometry {
  model: number;
  level: number;
  geometry: BufferGeometry;
}

export interface PropModel {
  scale: number;
  radius: number;
  low: Vector3;
  high: Vector3;
  levels: { error: number; pack: number; geometry: BufferGeometry | null }[];
}

export interface PropTextures {
  color: DataArrayTexture;
  detail: DataArrayTexture;
  atlas: DataTexture;
  gloss: DataTexture;
}

type Order = Omit<PackRequest, 'id'> | Omit<LayerRequest, 'id'>;

const LAYERS = ['brick', 'plaster', 'oldplaster', 'masonry', 'sheet', 'planks', 'beam', 'concrete', 'rock', 'bark', 'painted', 'car', 'tiles', 'ashlar', 'hay', 'chips', 'limewash'];

const CARE: Partial<Record<ModelName, readonly number[]>> = {
  tower: [1, 1.6, 1.6],
  shelter: [1, 1.5],
  cart: [1, 1, 2, 2],
  yard: [1, 1, 1, 2],
  shrine: [1, 3, 1],
  bench: [1, 2],
  parapet: [1, 3],
  gabion: [1, 4],
  fenceplank0: [1, 5],
  fenceplank1: [1, 5],
  fenceplank2: [1, 5],
  fencesheet: [1, 1, 8],
  delineator: [1, 3.5, 3],
  barrier: [1, 2, 6],
};

class Loader {
  private readonly workers: Worker[] = [];
  private readonly waiting = new Map<number, { resolve: (reply: LoaderReply) => void; reject: (reason: Error) => void }>();
  private counter = 0;

  constructor(private readonly limit = Math.max(2, Math.min(6, (navigator.hardwareConcurrency || 4) - 2))) {}

  private spawn(): Worker {
    const worker = new Worker(new URL('./loader.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<LoaderReply>): void => {
      const waiting = this.waiting.get(event.data.id);
      this.waiting.delete(event.data.id);

      if (event.data.error) {
        waiting?.reject(new Error(event.data.error));
      } else {
        waiting?.resolve(event.data);
      }
    };
    worker.onerror = (event): void => {
      event.preventDefault();

      for (const waiting of this.waiting.values()) {
        waiting.reject(new Error('소품 자료를 준비하지 못했습니다: ' + event.message));
      }

      this.waiting.clear();
    };

    return worker;
  }

  run(order: Order): Promise<LoaderReply> {
    const id = ++this.counter;

    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      if (this.workers.length < this.limit) this.workers.push(this.spawn());

      this.workers[id % this.workers.length].postMessage({ ...order, id });
    });
  }

  close(): void {
    for (const worker of this.workers.splice(0)) {
      worker.terminate();
    }
  }
}

const absolute = (url: string): string => new URL(url, document.baseURI).href;

const slice = (streams: PackStreams, first: number, count: number, start: number, length: number): BufferGeometry => {
  const end = first + count;
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(streams.position.subarray(first * 4, end * 4), 4, true));
  geometry.setAttribute('normal', new BufferAttribute(streams.normal.subarray(first * 4, end * 4), 4, true));
  geometry.setAttribute('aPropUv', new BufferAttribute(streams.uv.subarray(first * 4, end * 4), 4, true));
  geometry.setAttribute('aTint', new BufferAttribute(streams.tint.subarray(first * 4, end * 4), 4, true));
  geometry.setAttribute('aSurface', new BufferAttribute(streams.surface.subarray(first * 4, end * 4), 4, false));
  geometry.setIndex(new BufferAttribute(streams.index.subarray(start, start + length), 1));

  return geometry;
};

const finish = <T extends DataTexture | DataArrayTexture>(texture: T, color: boolean, repeat: boolean, anisotropy: number): T => {
  texture.format = RGBAFormat;
  texture.type = UnsignedByteType;
  texture.colorSpace = color ? SRGBColorSpace : NoColorSpace;

  if (repeat) {
    texture.wrapS = RepeatWrapping;
    texture.wrapT = RepeatWrapping;
  }

  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  texture.onUpdate = (): void => {
    const { width, height, depth } = texture.image as { width: number; height: number; depth?: number };
    (texture as Texture).image = { data: null, width, height, depth };
  };

  return texture;
};

export class PropLibrary {
  private constructor(
    readonly models: PropModel[],
    readonly textures: PropTextures,
    readonly verts: number,
    readonly indices: number,
    private readonly head: PackHead,
    private readonly base: string,
  ) {}

  static async load(base: string, size: number): Promise<PropLibrary> {
    const loader = new Loader();
    const folder = absolute(`${base}textures/props/`);

    const readArray = async (suffix: string, color: boolean): Promise<DataArrayTexture> => {
      const data = new Uint8Array(size * size * 4 * LAYERS.length);

      await Promise.all(
        LAYERS.map(async (name, layer) => {
          const { pixels } = await loader.run({ kind: 'image', url: folder + name + suffix, size });
          data.set(pixels as Uint8Array, layer * size * size * 4);
        }),
      );

      return finish(new DataArrayTexture(data, size, size, LAYERS.length), color, true, 8);
    };

    const readFlat = async (name: string, edge: number, color: boolean): Promise<DataTexture> => {
      const { pixels } = await loader.run({ kind: 'image', url: folder + name, size: edge });

      return finish(new DataTexture(pixels as Uint8Array<ArrayBuffer>, edge, edge), color, false, 8);
    };

    try {
      const [pack, color, detail, atlas, gloss] = await Promise.all([
        loader.run({ kind: 'pack', url: absolute(`${base}models/props.bin`), pack: 0 }),
        readArray('_c.webp', true),
        readArray('_n.webp', false),
        readFlat('atlas_c.webp', size * 2, true),
        readFlat('atlas_r.webp', size, false),
      ]);
      const head = pack.head as PackHead;
      const streams = pack.streams as PackStreams;

      const models = MODEL_NAMES.map((name): PropModel => {
        const entry = head.models?.[name];

        if (!entry) throw new Error('소품 모델 자료가 이 버전과 맞지 않습니다.');

        const levels = entry.lods.map((lod, level) => ({
          error: lod.error * (CARE[name]?.[level] ?? 1),
          pack: lod.pack,
          geometry: lod.pack === 0 ? slice(streams, lod.v, lod.n, lod.i, lod.c) : null,
        }));
        const coarse = levels[levels.length - 1].geometry as BufferGeometry;
        coarse.computeBoundingBox();
        coarse.computeBoundingSphere();
        const reach = coarse.boundingSphere as Sphere;

        const box = coarse.boundingBox as Box3;

        return {
          scale: entry.scale,
          radius: (reach.radius + reach.center.length()) * entry.scale,
          low: box.min.clone().multiplyScalar(entry.scale),
          high: box.max.clone().multiplyScalar(entry.scale),
          levels,
        };
      });
      const total = (list?: number[]): number => (list ?? []).reduce((sum, value) => sum + value, 0);

      return new PropLibrary(models, { color, detail, atlas, gloss }, total(head.verts), total(head.indices), head, base);
    } finally {
      loader.close();
    }
  }

  async refine(): Promise<FineGeometry[]> {
    const loader = new Loader(1);

    try {
      const pack = await loader.run({ kind: 'pack', url: absolute(`${this.base}models/props-fine.bin`), pack: 1, verts: this.head.verts?.[1], indices: this.head.indices?.[1] });
      const streams = pack.streams as PackStreams;
      const result: FineGeometry[] = [];

      MODEL_NAMES.forEach((name, model) => {
        this.head.models?.[name].lods.forEach((lod, level) => {
          if (lod.pack === 1) result.push({ model, level, geometry: slice(streams, lod.v, lod.n, lod.i, lod.c) });
        });
      });

      return result;
    } finally {
      loader.close();
    }
  }
}
