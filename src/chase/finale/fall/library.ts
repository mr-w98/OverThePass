import { type BufferGeometry, ImageBitmapLoader, LinearFilter, LinearMipmapLinearFilter, type Mesh, NoColorSpace, SRGBColorSpace, Texture, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { fetchModel } from '../../../core/modelFile';
import { Quality } from '../../../core/types';

const LAYERS = ['color', 'normal', 'orm'] as const;

export const ORGANS = ['front', 'flesh', 'bone', 'well', 'people', 'caul'] as const;

export type Organ = (typeof ORGANS)[number];

export const TISSUES = ['flesh', 'bone', 'well', 'caul'] as const;

export type Tissue = (typeof TISSUES)[number];

export type TissueMaps = Record<(typeof LAYERS)[number], Texture>;

export interface RibSeed {
  readonly name: string;
  readonly parent: string;
  readonly at: Vector3;
  readonly axis: Vector3;
  readonly out: Vector3;
}

export interface ChestAssets {
  readonly organs: Record<Organ, BufferGeometry>;
  readonly tissues: Record<Tissue, TissueMaps>;
  readonly joints: readonly string[];
  readonly ribs: readonly RibSeed[];
  readonly hidden: readonly number[];
  readonly triangles: number;
  readonly eye: { readonly at: Vector3; readonly size: number };
}

interface Extras {
  joints: string[];
  ribs: { name: string; parent: string; at: number[]; axis: number[]; out: number[] }[];
  hide: number[];
  body: number;
  eye: { at: number[]; size: number };
}

const LARGEST: Record<Quality, number> = {
  [Quality.Low]: 1024,
  [Quality.Medium]: 2048,
  [Quality.High]: 2048,
  [Quality.Ultra]: 2048,
};

const vector = ([x, y, z]: number[]): Vector3 => new Vector3(x, y, z);

const loadTexture = async (name: string, color: boolean, largest: number): Promise<Texture> => {
  const loader = new ImageBitmapLoader();
  loader.setOptions({ imageOrientation: 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const full = await loader.loadAsync(`${import.meta.env.BASE_URL}textures/finale/${name}.webp`);
  const image = full.width > largest
    ? await createImageBitmap(full, { resizeWidth: largest, resizeHeight: Math.round((full.height * largest) / full.width), resizeQuality: 'high', premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
    : full;
  if (image !== full) full.close();

  const texture = new Texture(image);
  texture.flipY = false;
  texture.colorSpace = color ? SRGBColorSpace : NoColorSpace;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = 8;
  texture.needsUpdate = true;

  return texture;
};

const loadTissue = async (name: Tissue, largest: number): Promise<TissueMaps> => {
  const [color, normal, orm] = await Promise.all(LAYERS.map((layer) => loadTexture(`fall-${name}-${layer}`, layer === 'color', largest)));

  return { color, normal, orm };
};

export const loadChest = async (quality: Quality): Promise<ChestAssets> => {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const [data, ...maps] = await Promise.all([fetchModel(`${import.meta.env.BASE_URL}models/finale-fall.glb`), ...TISSUES.map((name) => loadTissue(name, LARGEST[quality]))]);
  const gltf = await loader.parseAsync(data, '');
  const { joints, ribs, hide, body, eye } = gltf.scene.userData as Extras;

  const organs = Object.fromEntries(
    ORGANS.map((name) => {
      const mesh = gltf.scene.getObjectByName(name) as Mesh | undefined;
      if (!mesh) throw new Error(`마지막 장면 모델에 필요한 부분이 없습니다 (${name}).`);

      return [name, mesh.geometry];
    }),
  ) as Record<Organ, BufferGeometry>;

  return {
    organs,
    tissues: Object.fromEntries(TISSUES.map((name, i) => [name, maps[i]])) as Record<Tissue, TissueMaps>,
    joints,
    ribs: ribs.map(({ name, parent, at, axis, out }) => ({ name, parent, at: vector(at), axis: vector(axis), out: vector(out) })),
    hidden: hide,
    triangles: body,
    eye: { at: vector(eye.at), size: eye.size },
  };
};
