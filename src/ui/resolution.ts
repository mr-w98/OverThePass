import type { OutputLimit } from '../core/settings';

export interface PixelSize {
  width: number;
  height: number;
}

export const outputSize = (output: OutputLimit, width: number, height: number, deviceRatio: number): PixelSize => {
  const nativeWidth = Math.max(1, width * deviceRatio);
  const nativeHeight = Math.max(1, height * deviceRatio);

  if (output === 'native') return { width: Math.round(nativeWidth), height: Math.round(nativeHeight) };

  const target = Number(output);
  const scale = target / nativeHeight;

  return { width: Math.round(nativeWidth * scale), height: Math.round(nativeHeight * scale) };
};

export const renderSize = (output: OutputLimit, renderScale: number, width: number, height: number, deviceRatio: number): PixelSize => {
  const base = outputSize(output, width, height, deviceRatio);

  return { width: Math.max(1, Math.round(base.width * renderScale)), height: Math.max(1, Math.round(base.height * renderScale)) };
};
