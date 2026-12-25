import { type BufferGeometry, ImageBitmapLoader, LinearFilter, LinearMipmapLinearFilter, type Mesh, NoColorSpace, RepeatWrapping, SRGBColorSpace, Texture } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { fetchModel } from '../../../core/modelFile';
import { Quality } from '../../../core/types';

export const PIECES = ['near', 'far', 'lump', 'teeth', 'wall', 'gut', 'tongue', 'helmet', 'visor', 'shards', 'gape-face', 'gape-mouth', 'gape-body', 'gape-straps', 'gape-tongue', 'gullet', 'hair'] as const;

export type Piece = (typeof PIECES)[number];

const LAYERS = ['color', 'normal', 'orm'] as const;

const COATS = ['teeth', 'maw'] as const;

export type Coat = (typeof COATS)[number];

export type CoatMaps = Record<(typeof LAYERS)[number], Texture>;

export interface RideAssets {
  readonly pieces: Record<Piece, BufferGeometry>;
  readonly coats: Record<Coat, CoatMaps>;
  readonly cracks: Texture;
  readonly cells: Texture;
}

const LARGEST: Record<Quality, number> = {
  [Quality.Low]: 1024,
  [Quality.Medium]: 2048,
  [Quality.High]: 4096,
  [Quality.Ultra]: 4096,
};

const loadPieces = async (): Promise<Record<Piece, BufferGeometry>> => {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.parseAsync(await fetchModel(`${import.meta.env.BASE_URL}models/finale-ride.glb`), '');

  return Object.fromEntries(
    PIECES.map((name) => {
      const mesh = gltf.scene.getObjectByName(name) as Mesh | undefined;
      if (!mesh) throw new Error(`마지막 장면 모델에 필요한 부분이 없습니다 (${name}).`);

      return [name, mesh.geometry];
    }),
  ) as Record<Piece, BufferGeometry>;
};

const loadTexture = async (name: string, color: boolean, largest: number): Promise<Texture> => {
  const loader = new ImageBitmapLoader();
  loader.setOptions({ imageOrientation: 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const full = await loader.loadAsync(`${import.meta.env.BASE_URL}textures/finale/ride-${name}.webp`);
  const image = full.width > largest
    ? await createImageBitmap(full, { resizeWidth: largest, resizeHeight: Math.round((full.height * largest) / full.width), resizeQuality: 'high', premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
    : full;
  if (image !== full) full.close();

  const texture = new Texture(image);
  texture.flipY = false;
  texture.colorSpace = color ? SRGBColorSpace : NoColorSpace;
  texture.wrapS = RepeatWrapping;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = 8;
  texture.needsUpdate = true;

  return texture;
};

const loadCoat = async (name: Coat, largest: number): Promise<CoatMaps> => {
  const [color, normal, orm] = await Promise.all(LAYERS.map((layer) => loadTexture(`${name}-${layer}`, layer === 'color', largest)));

  return { color, normal, orm };
};

export const loadRide = async (quality: Quality): Promise<RideAssets> => {
  const largest = LARGEST[quality];
  const [pieces, cracks, cells, ...maps] = await Promise.all([loadPieces(), loadTexture('crack-map', false, 4096), loadTexture('crack-cells', false, 4096), ...COATS.map((name) => loadCoat(name, largest))]);

  return { pieces, cracks, cells, coats: Object.fromEntries(COATS.map((name, i) => [name, maps[i]])) as Record<Coat, CoatMaps> };
};
