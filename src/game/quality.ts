import { Preset } from '../core/settings';

export const suggestPreset = (): Exclude<Preset, Preset.Custom> => {
  const coarse = matchMedia('(pointer: coarse)').matches;
  const small = Math.min(screen.width, screen.height) < 820;
  const memory = (navigator as { deviceMemory?: number }).deviceMemory ?? 8;

  if (coarse && small) return memory <= 4 ? Preset.Low : Preset.Medium;
  if (memory <= 4 || navigator.hardwareConcurrency <= 4) return Preset.Medium;

  return Preset.High;
};
