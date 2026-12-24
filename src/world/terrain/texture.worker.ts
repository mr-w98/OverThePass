import type { AtlasRequest, LayersRequest, TextureLevel, TextureReply, TextureRequest } from './textureTypes';

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<TextureRequest>) => void) | null;
  postMessage(message: TextureReply, transfer: Transferable[]): void;
};

const readImage = async (url: string, size: number, flip: boolean): Promise<{ data: Uint8ClampedArray; width: number; height: number }> => {
  const response = await fetch(url);
  if (!response.ok) throw new Error('재질을 불러오지 못했습니다: ' + url.split('/').pop());

  const image = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none', imageOrientation: flip ? 'flipY' : 'from-image' });
  const scale = Math.min(1, size / image.width);
  const width = Math.round(image.width * scale);
  const height = Math.round(image.height * scale);
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('재질을 준비할 2D 캔버스를 만들 수 없습니다.');

  context.imageSmoothingQuality = 'high';
  context.drawImage(image, 0, 0, width, height);
  image.close();

  return { data: context.getImageData(0, 0, width, height).data, width, height };
};

const loadLayers = async (request: LayersRequest): Promise<TextureLevel[]> => {
  const { urls, size } = request;
  const layer = size * size * 4;
  const data = new Uint8Array(layer * urls.length);

  await Promise.all(
    urls.map(async (url, index) => {
      const image = await readImage(url, size, false);
      data.set(image.data, layer * index);
    }),
  );

  return [{ data, width: size, height: size }];
};

const bins = new Uint32Array(256);

const gainOf = (data: Uint8Array, width: number, x0: number, y0: number, x1: number, y1: number, target: number): number => {
  bins.fill(0);

  for (let y = y0; y < y1; y++) {
    const end = (y * width + x1) * 4 + 3;

    for (let i = (y * width + x0) * 4 + 3; i < end; i += 4) {
      bins[data[i]]++;
    }
  }

  const wanted = target * (x1 - x0) * (y1 - y0);
  let sum = 0;

  for (let i = 255; i > 5; i--) {
    sum += bins[i];
    if (sum >= wanted) return Math.min(6, 127.5 / i);
  }

  return 1;
};

const amplify = (source: Uint8Array, out: Uint8Array, width: number, x0: number, y0: number, x1: number, y1: number, gain: number): void => {
  for (let y = y0; y < y1; y++) {
    const end = (y * width + x1) * 4 + 3;

    for (let i = (y * width + x0) * 4 + 3; i < end; i += 4) {
      const value = source[i] * gain;
      out[i] = value > 255 ? 255 : value;
    }
  }
};

const halve = (source: Uint8Array, w: number, h: number, nw: number, nh: number): Uint8Array => {
  const out = new Uint8Array(nw * nh * 4);
  const right = w > 1 ? 4 : 0;
  const below = h > 1 ? w * 4 : 0;

  for (let y = 0; y < nh; y++) {
    let a = y * (h > 1 ? 2 : 1) * w * 4;
    let to = y * nw * 4;

    for (let x = 0; x < nw; x++) {
      const b = a + right;
      const c = a + below;
      const d = b + below;
      const wa = source[a + 3] + 1;
      const wb = source[b + 3] + 1;
      const wc = source[c + 3] + 1;
      const wd = source[d + 3] + 1;
      const weight = 1 / (wa + wb + wc + wd);
      out[to] = (source[a] * wa + source[b] * wb + source[c] * wc + source[d] * wd) * weight + 0.5;
      out[to + 1] = (source[a + 1] * wa + source[b + 1] * wb + source[c + 1] * wc + source[d + 1] * wd) * weight + 0.5;
      out[to + 2] = (source[a + 2] * wa + source[b + 2] * wb + source[c + 2] * wc + source[d + 2] * wd) * weight + 0.5;
      out[to + 3] = (wa + wb + wc + wd - 2) >> 2;
      a += right * 2;
      to += 4;
    }
  }

  return out;
};

const buildLevels = (color: Uint8ClampedArray, cover: Uint8ClampedArray, width: number, height: number, columns: number, rows: number): TextureLevel[] => {
  const base = new Uint8Array(color.buffer, color.byteOffset, color.byteLength);

  for (let i = 0; i < base.length; i += 4) {
    base[i + 3] = cover[i];
  }

  const targets = new Float32Array(columns * rows);
  const cellWidth = width / columns;
  const cellHeight = height / rows;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      let inside = 0;

      for (let y = r * cellHeight; y < (r + 1) * cellHeight; y++) {
        const end = (y * width + (c + 1) * cellWidth) * 4 + 3;

        for (let i = (y * width + c * cellWidth) * 4 + 3; i < end; i += 4) {
          if (base[i] > 127) inside++;
        }
      }

      targets[r * columns + c] = inside / (cellWidth * cellHeight);
    }
  }

  const levels: TextureLevel[] = [{ data: base, width, height }];
  let source = base;
  let w = width;
  let h = height;

  while (w > 1 || h > 1) {
    const nw = Math.max(1, w >> 1);
    const nh = Math.max(1, h >> 1);
    const plain = halve(source, w, h, nw, nh);
    const data = plain.slice();

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < columns; c++) {
        const x0 = Math.floor((c * nw) / columns);
        const y0 = Math.floor((r * nh) / rows);
        const x1 = Math.max(x0 + 1, Math.floor(((c + 1) * nw) / columns));
        const y1 = Math.max(y0 + 1, Math.floor(((r + 1) * nh) / rows));
        amplify(plain, data, nw, x0, y0, x1, y1, gainOf(plain, nw, x0, y0, x1, y1, targets[r * columns + c]));
      }
    }

    levels.push({ data, width: nw, height: nh });
    source = plain;
    w = nw;
    h = nh;
  }

  return levels;
};

const loadAtlas = async (request: AtlasRequest): Promise<TextureLevel[]> => {
  const { color, cover, size, columns, rows } = request;
  const [paint, mask] = await Promise.all([readImage(color, size, true), readImage(cover, size, true)]);

  return buildLevels(paint.data, mask.data, paint.width, paint.height, columns, rows);
};

scope.onmessage = async (event): Promise<void> => {
  const request = event.data;

  try {
    const levels = request.kind === 'layers' ? await loadLayers(request) : await loadAtlas(request);
    scope.postMessage({ id: request.id, levels }, levels.map((level) => level.data.buffer as ArrayBuffer));
  } catch (error) {
    scope.postMessage({ id: request.id, error: error instanceof Error ? error.message : String(error) }, []);
  }
};
