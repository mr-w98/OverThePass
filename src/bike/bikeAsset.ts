import { BufferAttribute, BufferGeometry, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping, Sphere, Texture, Vector3 } from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { fetchModel } from '../core/modelFile';

export const SPACE = {
  low: new Vector3(-0.64, -0.04, -1.16),
  span: 2.28,
};

type Stream = [offset: number, bytes: number, count: number, size: number, mode: string];

interface PackedMesh {
  name: string;
  vertices: number;
  indices: number;
  min: [number, number, number];
  max: [number, number, number];
  position: Stream;
  normal: Stream;
  uv: Stream;
  ao: Stream;
  tag: Stream;
  index: Stream;
}

export interface BikePart {
  readonly name: string;
  readonly geometry: BufferGeometry;
}

export interface BikeAsset {
  readonly parts: BikePart[];
  readonly bakeCockpit: Texture;
  readonly bakeBody: Texture;
}

const DECODERS = 3;

const assetUrl = (path: string): string => `${import.meta.env.BASE_URL}${path}`;

const fetchAsset = async (path: string): Promise<Response> => {
  const response = await fetch(assetUrl(path));

  if (!response.ok) throw new Error(`${path}: ${response.status}`);

  return response;
};

export const loadBikeTexture = async (path: string, tiled: boolean): Promise<Texture> => {
  const response = await fetchAsset(path);
  const bitmap = await createImageBitmap(await response.blob(), {
    imageOrientation: 'flipY',
    premultiplyAlpha: 'none',
    colorSpaceConversion: 'none',
  });

  const texture = new Texture(bitmap);
  texture.flipY = false;
  texture.colorSpace = NoColorSpace;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = 8;
  texture.needsUpdate = true;

  if (tiled) {
    texture.wrapS = RepeatWrapping;
    texture.wrapT = RepeatWrapping;
  } else {
    texture.channel = 1;
  }

  return texture;
};

const buildPart = async (entry: PackedMesh, buffer: ArrayBuffer, base: number): Promise<BikePart> => {
  const decode = async (stream: Stream): Promise<Uint8Array> => {
    const [offset, bytes, count, size, mode] = stream;

    return MeshoptDecoder.decodeGltfBufferAsync(count, size, new Uint8Array(buffer, base + offset, bytes), mode);
  };

  const [position, normal, uv, ao, tag, index] = await Promise.all([entry.position, entry.normal, entry.uv, entry.ao, entry.tag, entry.index].map(decode));
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Uint16Array(position.buffer), 4, true));
  geometry.setAttribute('normal', new BufferAttribute(new Int16Array(normal.buffer), 4, true));
  geometry.setAttribute('uv', new BufferAttribute(new Int16Array(uv.buffer), 2, true));
  geometry.setAttribute('uv1', new BufferAttribute(new Uint16Array(ao.buffer), 2, true));
  geometry.setAttribute('aTag', new BufferAttribute(tag, 4));
  geometry.setIndex(new BufferAttribute(entry.index[3] === 2 ? new Uint16Array(index.buffer) : new Uint32Array(index.buffer), 1));

  const low = new Vector3(...entry.min).sub(SPACE.low).divideScalar(SPACE.span);
  const high = new Vector3(...entry.max).sub(SPACE.low).divideScalar(SPACE.span);
  geometry.boundingSphere = new Sphere(low.clone().add(high).multiplyScalar(0.5), low.distanceTo(high) / 2 + 0.02);

  return { name: entry.name, geometry };
};

const loadGeometry = async (name: string): Promise<BikePart[]> => {
  const buffer = await fetchModel(assetUrl(`models/${name}.bin`));
  const headerBytes = new DataView(buffer).getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, headerBytes))) as { meshes: PackedMesh[] };

  return Promise.all(header.meshes.map((entry) => buildPart(entry, buffer, 4 + headerBytes)));
};

export const loadBikeAsset = async (detailed: boolean): Promise<BikeAsset> => {
  const name = detailed ? 'bike' : 'bike-lite';
  MeshoptDecoder.useWorkers(DECODERS);

  const [parts, bakeCockpit, bakeBody] = await Promise.all([
    loadGeometry(name),
    loadBikeTexture(`textures/${name}-bake-cockpit.webp`, false),
    loadBikeTexture(`textures/${name}-bake-body.webp`, false),
  ]);

  return { parts, bakeCockpit, bakeBody };
};
