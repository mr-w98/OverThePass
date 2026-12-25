import { BufferAttribute, BufferGeometry, type InterleavedBufferAttribute, type Mesh } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { fetchModel } from '../../core/modelFile';

export enum Piece {
  Van = 'van',
  DoorLeft = 'doorL',
  DoorRight = 'doorR',
  Hazard = 'hazard',
  Coat = 'coat',
  Trunk = 'trunk',
  Crown = 'crown',
  Stand = 'stand',
  Stump = 'stump',
  Limb = 'limb',
  Drift = 'drift',
  Boulder = 'boulder',
  Rubble = 'rubble',
  Helmet = 'helmet',
  PebbleA = 'pebble0',
  PebbleB = 'pebble1',
  PebbleC = 'pebble2',
  PebbleD = 'pebble3',
}

export enum Leafage {
  Crown = 'crown_leaves',
  Stand = 'stand_leaves',
  TwigLong = 'twig1',
  TwigMiddle = 'twig0',
  TwigShort = 'twig2',
}

export interface SceneryModels {
  solids: Map<Piece, BufferGeometry[]>;
  leaves: Map<Leafage, BufferGeometry>;
}

type Source = BufferAttribute | InterleavedBufferAttribute;

interface Skin {
  kind: number;
  rough: number;
  metal: number;
  emit: number;
}

const SKIN = / k(\d+) r([\d.]+) m([\d.]+) e([\d.]+)$/;
const FAR = '_far';
const UV_RANGE = 16;

const skinOf = (name: string): Skin => {
  const match = SKIN.exec(name);

  if (!match) throw new Error('추격 소품의 재질 정보를 읽지 못했습니다.');

  return { kind: Number(match[1]), rough: Number(match[2]), metal: Number(match[3]), emit: Number(match[4]) };
};

const meshesOf = (root: { traverse(visit: (node: unknown) => void): void }): Mesh[] => {
  const list: Mesh[] = [];
  root.traverse((node) => {
    if ((node as Mesh).isMesh) list.push(node as Mesh);
  });

  return list;
};

const copy = (from: Source, to: Float32Array, at: number, width: number): void => {
  for (let i = 0; i < from.count; i++) {
    for (let k = 0; k < width; k++) {
      to[(at + i) * width + k] = from.getComponent(i, k);
    }
  }
};

const mergeIndex = (parts: readonly Mesh[]): Uint32Array => {
  const total = parts.reduce((sum, { geometry }) => sum + (geometry.index?.count ?? 0), 0);
  const index = new Uint32Array(total);
  let write = 0;
  let base = 0;

  for (const { geometry } of parts) {
    const source = geometry.index;

    for (let i = 0; i < (source?.count ?? 0); i++) {
      index[write++] = base + (source?.getX(i) ?? 0);
    }

    base += geometry.attributes.position.count;
  }

  return index;
};

const toSolid = (parts: readonly Mesh[]): BufferGeometry => {
  const count = parts.reduce((sum, { geometry }) => sum + geometry.attributes.position.count, 0);
  const position = new Float32Array(count * 3);
  const normal = new Float32Array(count * 3);
  const uv = new Float32Array(count * 4);
  const tint = new Float32Array(count * 4);
  const surface = new Uint8Array(count * 4);
  let base = 0;

  for (const { geometry, material } of parts) {
    const { attributes } = geometry;
    const skin = skinOf((material as { name: string }).name);
    const places = attributes.uv as Source;
    const light = attributes.uv1 as Source;
    copy(attributes.position as Source, position, base, 3);
    copy(attributes.normal as Source, normal, base, 3);
    copy(attributes.color as Source, tint, base, 4);

    for (let i = 0; i < places.count; i++) {
      const at = (base + i) * 4;
      uv[at] = places.getX(i) / UV_RANGE;
      uv[at + 1] = (1 - places.getY(i)) / UV_RANGE;
      uv[at + 2] = light.getX(i);
      uv[at + 3] = Math.sqrt(Math.max(0, 1 - light.getY(i)) / 2.5);
      surface[at] = skin.kind;
      surface[at + 1] = Math.round(skin.rough * 127);
      surface[at + 2] = Math.round(skin.metal * 255);
      surface[at + 3] = Math.round(skin.emit * 255);
    }

    base += places.count;
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setAttribute('normal', new BufferAttribute(normal, 3));
  geometry.setAttribute('aPropUv', new BufferAttribute(uv, 4));
  geometry.setAttribute('aTint', new BufferAttribute(tint, 4));
  geometry.setAttribute('aSurface', new BufferAttribute(surface, 4, false));
  geometry.setIndex(new BufferAttribute(mergeIndex(parts), 1));
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();

  return geometry;
};

const toLeaves = ({ geometry: source }: Mesh): BufferGeometry => {
  const { attributes } = source;
  const count = attributes.position.count;
  const position = new Float32Array(count * 3);
  const pivot = new Float32Array(count * 3);
  const normal = new Float32Array(count * 4);
  const uv = new Float32Array(count * 2);
  const data = new Float32Array(count * 4);
  copy(attributes.position as Source, position, 0, 3);
  copy((attributes.color_1 ?? attributes.color) as Source, data, 0, 4);

  for (let i = 0; i < count; i++) {
    normal[i * 4] = attributes.normal.getX(i);
    normal[i * 4 + 1] = attributes.normal.getY(i);
    normal[i * 4 + 2] = attributes.normal.getZ(i);
    uv[i * 2] = attributes.uv.getX(i);
    uv[i * 2 + 1] = 1 - attributes.uv.getY(i);
    pivot[i * 3] = attributes.uv1.getX(i);
    pivot[i * 3 + 1] = 1 - attributes.uv1.getY(i);
    pivot[i * 3 + 2] = attributes.uv2.getX(i);
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setAttribute('aPivot', new BufferAttribute(pivot, 3));
  geometry.setAttribute('aNormal', new BufferAttribute(normal, 4));
  geometry.setAttribute('uv', new BufferAttribute(uv, 2));
  geometry.setAttribute('aData', new BufferAttribute(data, 4));
  geometry.setIndex(source.index);
  geometry.computeBoundingSphere();

  return geometry;
};

export const loadPieces = async (url: string): Promise<SceneryModels> => {
  const { scene } = await new GLTFLoader().parseAsync(await fetchModel(url), '');
  const groups = new Map(scene.children.map((node) => [node.name, meshesOf(node)]));

  const partsOf = (name: string): Mesh[] => {
    const parts = groups.get(name);

    if (!parts || parts.length === 0) throw new Error('추격 소품 자료가 이 버전과 맞지 않습니다.');

    return parts;
  };

  const solids = new Map<Piece, BufferGeometry[]>();
  const leaves = new Map<Leafage, BufferGeometry>();

  for (const name of Object.values(Piece)) {
    const levels = [toSolid(partsOf(name))];
    if (groups.has(name + FAR)) levels.push(toSolid(partsOf(name + FAR)));

    solids.set(name, levels);
  }

  for (const name of Object.values(Leafage)) {
    leaves.set(name, toLeaves(partsOf(name)[0]));
  }

  return { solids, leaves };
};
