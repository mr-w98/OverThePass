import { ClampToEdgeWrapping, DataArrayTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, RepeatWrapping, SRGBColorSpace, Texture, UnsignedByteType } from 'three';
import type { AtlasRequest, LayersRequest, TextureLevel, TextureReply, TextureRequest } from './textureTypes';

interface Waiting {
  resolve: (levels: TextureLevel[]) => void;
  reject: (reason: Error) => void;
}

type Order = Omit<LayersRequest, 'id'> | Omit<AtlasRequest, 'id'>;

class Decoder {
  private readonly workers: Worker[] = [];
  private readonly waiting = new Map<number, Waiting>();
  private counter = 0;

  private spawn(): Worker {
    const worker = new Worker(new URL('./texture.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<TextureReply>): void => {
      const { id, levels, error } = event.data;
      const waiting = this.waiting.get(id);
      this.waiting.delete(id);

      if (levels) {
        waiting?.resolve(levels);
      } else {
        waiting?.reject(new Error(error ?? '재질을 불러오지 못했습니다.'));
      }

      if (this.waiting.size === 0) this.close();
    };
    worker.onerror = (event): void => {
      event.preventDefault();

      for (const waiting of this.waiting.values()) {
        waiting.reject(new Error('재질을 준비하지 못했습니다: ' + event.message));
      }

      this.waiting.clear();
      this.close();
    };

    return worker;
  }

  private close(): void {
    for (const worker of this.workers.splice(0)) {
      worker.terminate();
    }
  }

  run(order: Order): Promise<TextureLevel[]> {
    const limit = Math.max(2, Math.min(6, (navigator.hardwareConcurrency || 4) - 2));
    const id = ++this.counter;

    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      if (this.workers.length < limit) this.workers.push(this.spawn());

      this.workers[id % this.workers.length].postMessage({ ...order, id } as TextureRequest);
    });
  }
}

const decoder = new Decoder();
const absolute = (url: string): string => new URL(url, document.baseURI).href;

const finish = <T extends DataTexture | DataArrayTexture>(texture: T, color: boolean): T => {
  texture.format = RGBAFormat;
  texture.type = UnsignedByteType;
  texture.colorSpace = color ? SRGBColorSpace : '';
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.anisotropy = 8;
  texture.needsUpdate = true;

  return texture;
};

export const loadImageTexture = async (url: string, color: boolean, repeat: boolean): Promise<Texture> => {
  const response = await fetch(absolute(url));
  if (!response.ok) throw new Error('재질을 불러오지 못했습니다: ' + url.split('/').pop());

  const image = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none', imageOrientation: 'flipY' });
  const texture = new Texture(image);
  texture.flipY = false;
  texture.colorSpace = color ? SRGBColorSpace : '';
  texture.minFilter = LinearMipmapLinearFilter;
  texture.anisotropy = 8;

  if (repeat) {
    texture.wrapS = RepeatWrapping;
    texture.wrapT = RepeatWrapping;
  }

  texture.needsUpdate = true;

  return texture;
};

export const loadTextureArray = async (urls: string[], size: number, color: boolean): Promise<DataArrayTexture> => {
  const [level] = await decoder.run({ kind: 'layers', urls: urls.map(absolute), size });
  const texture = new DataArrayTexture(level.data as Uint8Array<ArrayBuffer>, size, size, urls.length);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.generateMipmaps = true;

  return finish(texture, color);
};

export const loadAtlas = async (color: string, cover: string, size: number, columns: number, rows: number): Promise<DataTexture> => {
  const levels = await decoder.run({ kind: 'atlas', color: absolute(color), cover: absolute(cover), size, columns, rows });
  const [base] = levels;
  const texture = new DataTexture(base.data as Uint8Array<ArrayBuffer>, base.width, base.height);
  texture.wrapS = ClampToEdgeWrapping;
  texture.wrapT = ClampToEdgeWrapping;
  texture.mipmaps = levels as unknown as typeof texture.mipmaps;
  texture.generateMipmaps = false;

  return finish(texture, true);
};

export const applyAnisotropy = (textures: readonly Texture[], anisotropy: number): void => {
  for (const texture of textures) {
    if (texture.anisotropy === anisotropy) continue;

    texture.anisotropy = anisotropy;
    texture.needsUpdate = true;
  }
};
