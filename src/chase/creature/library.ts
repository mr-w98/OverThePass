import { type Group, ImageBitmapLoader, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping, SRGBColorSpace, Texture } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { fetchModel } from '../../core/modelFile';
import { Quality } from '../../core/types';

const LAYERS = ['color', 'normal', 'orm'] as const;

export const HUNTER_PARTS = ['body', 'hands', 'face', 'mouth', 'eyes', 'hair', 'rags', 'straps', 'far'] as const;

export type HunterPart = (typeof HUNTER_PARTS)[number];

export const HIDES = ['skin', 'hands', 'face', 'mouth', 'gear'] as const;

export type Hide = (typeof HIDES)[number];

export interface HideMaps {
  color: Texture;
  normal: Texture;
  orm: Texture;
}

export type HunterHide = Record<Hide, HideMaps>;

const LARGEST: Record<Quality, number> = {
  [Quality.Low]: 1024,
  [Quality.Medium]: 2048,
  [Quality.High]: 4096,
  [Quality.Ultra]: 4096,
};

export const loadHunter = async (): Promise<Group> => {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.parseAsync(await fetchModel(`${import.meta.env.BASE_URL}models/hunter.glb`), '');

  return gltf.scene;
};

const loadTexture = async (name: string, color: boolean, largest: number): Promise<Texture> => {
  const loader = new ImageBitmapLoader();
  loader.setOptions({ imageOrientation: 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const full = await loader.loadAsync(`${import.meta.env.BASE_URL}textures/hunter/${name}.webp`);
  const image = full.width > largest
    ? await createImageBitmap(full, { resizeWidth: largest, resizeHeight: Math.round((full.height * largest) / full.width), resizeQuality: 'high', premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
    : full;
  if (image !== full) full.close();

  const texture = new Texture(image);
  texture.flipY = false;
  texture.colorSpace = color ? SRGBColorSpace : NoColorSpace;
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = 8;
  texture.needsUpdate = true;

  return texture;
};

const loadMaps = async (name: Hide, largest: number): Promise<HideMaps> => {
  const [color, normal, orm] = await Promise.all(LAYERS.map((layer) => loadTexture(`${name}-${layer}`, layer === 'color', largest)));

  return { color, normal, orm };
};

export const loadHide = async (quality = Quality.High): Promise<HunterHide> => {
  const maps = await Promise.all(HIDES.map((name) => loadMaps(name, LARGEST[quality])));

  return Object.fromEntries(HIDES.map((name, i) => [name, maps[i]])) as HunterHide;
};
