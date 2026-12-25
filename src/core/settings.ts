import { Quality } from './types';

export enum Preset {
  Low = 'low',
  Medium = 'medium',
  High = 'high',
  Ultra = 'ultra',
  Cinematic = 'cinematic',
  Custom = 'custom',
}

export enum Smoothing {
  Off = 'off',
  Temporal = 'temporal',
  TemporalMultisample = 'temporal-msaa',
}

export enum Handling {
  Easy = 'easy',
  Standard = 'standard',
  Realistic = 'realistic',
}

export type OutputLimit = 'native' | '2160' | '1440' | '1080' | '720';

export interface GraphicsSettings {
  preset: Preset;
  output: OutputLimit;
  renderScale: number;
  smoothing: Smoothing;
  sharpness: number;
  reflections: Quality;
  ambientOcclusion: Quality;
  vegetation: Quality;
  viewDistance: number;
  anisotropy: number;
  weather: Quality;
  fog: Quality;
  cockpitDetail: Quality;
  motionBlur: number;
  lensDrops: number;
  filmGrain: number;
  brightness: number;
  fieldOfView: number;
  frameLimit: number;
}

export interface GameSettings {
  graphics: GraphicsSettings;
  handling: Handling;
  cameraMotion: number;
  masterVolume: number;
  engineVolume: number;
  weatherVolume: number;
  pursuitVolume: number;
  gentleEnding: boolean;
  chaseNotice: boolean;
  showFps: boolean;
}

type Tunable = Omit<GraphicsSettings, 'preset' | 'motionBlur' | 'lensDrops' | 'filmGrain' | 'brightness' | 'fieldOfView' | 'frameLimit'>;

export const PRESETS: Record<Exclude<Preset, Preset.Custom>, Tunable> = {
  [Preset.Low]: {
    output: '1080',
    renderScale: 0.67,
    smoothing: Smoothing.Temporal,
    sharpness: 0.5,
    reflections: Quality.Low,
    ambientOcclusion: Quality.Low,
    vegetation: Quality.Low,
    viewDistance: 0.6,
    anisotropy: 4,
    weather: Quality.Low,
    fog: Quality.Low,
    cockpitDetail: Quality.Low,
  },
  [Preset.Medium]: {
    output: 'native',
    renderScale: 0.77,
    smoothing: Smoothing.Temporal,
    sharpness: 0.4,
    reflections: Quality.Medium,
    ambientOcclusion: Quality.Medium,
    vegetation: Quality.Medium,
    viewDistance: 0.8,
    anisotropy: 8,
    weather: Quality.Medium,
    fog: Quality.Medium,
    cockpitDetail: Quality.Medium,
  },
  [Preset.High]: {
    output: 'native',
    renderScale: 1,
    smoothing: Smoothing.Temporal,
    sharpness: 0.3,
    reflections: Quality.High,
    ambientOcclusion: Quality.High,
    vegetation: Quality.High,
    viewDistance: 1,
    anisotropy: 16,
    weather: Quality.High,
    fog: Quality.High,
    cockpitDetail: Quality.High,
  },
  [Preset.Ultra]: {
    output: 'native',
    renderScale: 1,
    smoothing: Smoothing.TemporalMultisample,
    sharpness: 0.25,
    reflections: Quality.Ultra,
    ambientOcclusion: Quality.Ultra,
    vegetation: Quality.Ultra,
    viewDistance: 1.3,
    anisotropy: 16,
    weather: Quality.Ultra,
    fog: Quality.Ultra,
    cockpitDetail: Quality.Ultra,
  },
  [Preset.Cinematic]: {
    output: 'native',
    renderScale: 1.5,
    smoothing: Smoothing.Temporal,
    sharpness: 0.15,
    reflections: Quality.Ultra,
    ambientOcclusion: Quality.Ultra,
    vegetation: Quality.Ultra,
    viewDistance: 1.6,
    anisotropy: 16,
    weather: Quality.Ultra,
    fog: Quality.Ultra,
    cockpitDetail: Quality.Ultra,
  },
};

export const applyPreset = (graphics: GraphicsSettings, preset: Exclude<Preset, Preset.Custom>): GraphicsSettings => {
  return { ...graphics, ...PRESETS[preset], preset };
};

export const createDefaultSettings = (preset: Exclude<Preset, Preset.Custom>): GameSettings => ({
  graphics: applyPreset(
    {
      ...PRESETS[Preset.High],
      preset,
      motionBlur: 0.5,
      lensDrops: 1,
      filmGrain: 0.5,
      brightness: 1,
      fieldOfView: 72,
      frameLimit: 0,
    },
    preset,
  ),
  handling: Handling.Standard,
  cameraMotion: 1,
  masterVolume: 0.8,
  engineVolume: 1,
  weatherVolume: 1,
  pursuitVolume: 1,
  gentleEnding: false,
  chaseNotice: false,
  showFps: false,
});

export type SettingsListener = (next: Readonly<GameSettings>, previous: Readonly<GameSettings>) => void;

const STORAGE = 'mountain-pass-settings-2';

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

const merge = <T extends object>(base: T, saved: unknown): T => {
  if (!isObject(saved)) return base;

  const result = { ...base } as Record<string, unknown>;

  for (const [key, value] of Object.entries(base)) {
    const stored = saved[key];

    if (isObject(value)) {
      result[key] = merge(value, stored);
    } else if (typeof stored === typeof value && (typeof stored !== 'number' || Number.isFinite(stored))) {
      result[key] = stored;
    }
  }

  return result as T;
};

export class SettingsStore {
  private value: GameSettings;
  private readonly listeners = new Set<SettingsListener>();

  constructor(preset: Exclude<Preset, Preset.Custom>) {
    const defaults = createDefaultSettings(preset);

    try {
      this.value = merge(defaults, JSON.parse(localStorage.getItem(STORAGE) ?? 'null'));
    } catch {
      this.value = defaults;
    }
  }

  get current(): Readonly<GameSettings> {
    return this.value;
  }

  update(change: Partial<Omit<GameSettings, 'graphics'>> & { graphics?: Partial<GraphicsSettings> }): void {
    const previous = this.value;
    const { graphics, ...rest } = change;
    this.value = { ...previous, ...rest, graphics: { ...previous.graphics, ...graphics } };

    try {
      localStorage.setItem(STORAGE, JSON.stringify(this.value));
    } catch {
      this.value = { ...this.value };
    }

    for (const listener of this.listeners) {
      listener(this.value, previous);
    }
  }

  subscribe(listener: SettingsListener): () => void {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  }
}
