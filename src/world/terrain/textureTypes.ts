export interface TextureLevel {
  data: Uint8Array;
  width: number;
  height: number;
}

export interface LayersRequest {
  id: number;
  kind: 'layers';
  urls: string[];
  size: number;
}

export interface AtlasRequest {
  id: number;
  kind: 'atlas';
  color: string;
  cover: string;
  size: number;
  columns: number;
  rows: number;
}

export type TextureRequest = LayersRequest | AtlasRequest;

export interface TextureReply {
  id: number;
  levels?: TextureLevel[];
  error?: string;
}
