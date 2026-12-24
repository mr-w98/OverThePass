import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { fetchModel } from '../../core/modelFile';

export interface PackHead {
  verts?: number[];
  indices?: number[];
  vertexBytes: number;
  models?: Record<string, { scale: number; lods: { pack: number; error: number; v: number; n: number; i: number; c: number }[] }>;
}

export interface PackStreams {
  position: Int16Array;
  normal: Int8Array;
  uv: Int16Array;
  tint: Uint8Array;
  surface: Uint8Array;
  index: Uint32Array;
}

export interface PackRequest {
  id: number;
  kind: 'pack';
  url: string;
  pack: number;
  verts?: number;
  indices?: number;
}

export interface LayerRequest {
  id: number;
  kind: 'image';
  url: string;
  size: number;
}

export interface LoaderReply {
  id: number;
  head?: PackHead;
  streams?: PackStreams;
  pixels?: Uint8Array;
  error?: string;
}

const MAGIC = 0x32505250;
const STRIDE = 24;

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<PackRequest | LayerRequest>) => void) | null;
  postMessage(message: LoaderReply, transfer: Transferable[]): void;
};

const fetchFile = async (url: string): Promise<Response> => {
  const response = await fetch(url);

  if (!response.ok) throw new Error(`소품 자료를 불러오지 못했습니다 (${response.status}).`);

  return response;
};

const unpack = async (data: ArrayBuffer): Promise<ArrayBuffer> => {
  const mark = new Uint8Array(data, 0, 2);

  if (mark[0] !== 0x1f || mark[1] !== 0x8b) return data;

  return new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
};

const separate = (vertices: Uint8Array, count: number, index: Uint32Array): PackStreams => {
  const wide = new Int16Array(vertices.buffer);
  const signed = new Int8Array(vertices.buffer);
  const streams: PackStreams = {
    position: new Int16Array(count * 4),
    normal: new Int8Array(count * 4),
    uv: new Int16Array(count * 4),
    tint: new Uint8Array(count * 4),
    surface: new Uint8Array(count * 4),
    index,
  };

  for (let i = 0; i < count; i++) {
    const at = i * STRIDE;

    for (let k = 0; k < 4; k++) {
      streams.position[i * 4 + k] = wide[i * 12 + k];
      streams.normal[i * 4 + k] = signed[at + 8 + k];
      streams.tint[i * 4 + k] = vertices[at + 16 + k];
      streams.surface[i * 4 + k] = vertices[at + 20 + k];
    }

    streams.uv[i * 4] = wide[i * 12 + 6];
    streams.uv[i * 4 + 1] = wide[i * 12 + 7];
    streams.uv[i * 4 + 2] = wide[i * 12 + 3];
    streams.uv[i * 4 + 3] = signed[at + 11] * 258;
  }

  return streams;
};

const readPack = async (request: PackRequest): Promise<void> => {
  const buffer = await unpack(await fetchModel(request.url));
  const view = new DataView(buffer);

  if (view.getUint32(0, true) !== MAGIC) throw new Error('소품 모델 파일의 형식이 올바르지 않습니다.');

  const length = view.getUint32(4, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, length))) as PackHead;
  const verts = head.verts?.[request.pack] ?? request.verts ?? 0;
  const indices = head.indices?.[request.pack] ?? request.indices ?? 0;
  const body = 8 + length;

  await MeshoptDecoder.ready;
  const vertices = new Uint8Array(verts * STRIDE);
  const index = new Uint32Array(indices);
  MeshoptDecoder.decodeVertexBuffer(vertices, verts, STRIDE, new Uint8Array(buffer, body, head.vertexBytes));
  MeshoptDecoder.decodeIndexBuffer(new Uint8Array(index.buffer), indices, 4, new Uint8Array(buffer, body + head.vertexBytes));
  const streams = separate(vertices, verts, index);
  scope.postMessage({ id: request.id, head, streams }, Object.values(streams).map((stream) => stream.buffer));
};

const readImage = async (request: LayerRequest): Promise<void> => {
  const { size } = request;
  const response = await fetchFile(request.url);
  const bitmap = await createImageBitmap(await response.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const canvas = new OffscreenCanvas(size, size);
  const context = canvas.getContext('2d', { willReadFrequently: true });

  if (!context) throw new Error('소품 재질을 펼칠 캔버스를 만들지 못했습니다.');

  context.imageSmoothingQuality = 'high';
  context.translate(0, size);
  context.scale(1, -1);
  context.drawImage(bitmap, 0, 0, size, size);
  bitmap.close();
  const pixels = new Uint8Array(context.getImageData(0, 0, size, size).data.buffer);
  scope.postMessage({ id: request.id, pixels }, [pixels.buffer]);
};

scope.onmessage = (event): void => {
  const request = event.data;
  const task = request.kind === 'pack' ? readPack(request) : readImage(request);

  task.catch((error: unknown) => {
    scope.postMessage({ id: request.id, error: error instanceof Error ? error.message : String(error) }, []);
  });
};
