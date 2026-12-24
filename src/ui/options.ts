import { type GameSettings, type GraphicsSettings, Handling, PRESETS, Preset, Smoothing, applyPreset, createDefaultSettings } from '../core/settings';
import { Quality } from '../core/types';
import { outputSize, renderSize } from './resolution';

export enum Cost {
  None = 0,
  Light = 1,
  Medium = 2,
  Heavy = 3,
}

export interface Choice {
  value: string | number | boolean;
  label: string;
  help?: string;
}

export type SettingsChange = Partial<Omit<GameSettings, 'graphics'>> & { graphics?: Partial<GraphicsSettings> };

interface OptionBase {
  id: string;
  label: string;
  help: string;
  cost: Cost;
  detail?(settings: GameSettings): string;
}

export interface ChoiceOption extends OptionBase {
  kind: 'choice';
  choices(settings: GameSettings): Choice[];
  read(settings: GameSettings): Choice['value'];
  write(settings: GameSettings, value: Choice['value']): SettingsChange;
}

export interface RangeOption extends OptionBase {
  kind: 'range';
  low: number;
  high: number;
  step: number;
  stride: number;
  read(settings: GameSettings): number;
  write(settings: GameSettings, value: number): SettingsChange;
  format(value: number): string;
}

export type Option = ChoiceOption | RangeOption;

export interface OptionGroup {
  title: string;
  options: Option[];
}

type PresetKey = keyof (typeof PRESETS)[Preset.High];
type GraphicsKey = Exclude<keyof GraphicsSettings, 'preset'>;

const PRESET_ORDER = [Preset.Low, Preset.Medium, Preset.High, Preset.Ultra, Preset.Cinematic] as const;

const PRESET_NAMES: Record<Preset, string> = {
  [Preset.Low]: '낮음',
  [Preset.Medium]: '중간',
  [Preset.High]: '높음',
  [Preset.Ultra]: '매우 높음',
  [Preset.Cinematic]: '최고',
  [Preset.Custom]: '사용자 지정',
};

const PRESET_HELP: Record<Preset, string> = {
  [Preset.Low]: '1080p보다 작게 그립니다. 성능 부담이 가장 작습니다.',
  [Preset.Medium]: '화면 해상도의 77%로 그립니다.',
  [Preset.High]: '화면 해상도로 그립니다.',
  [Preset.Ultra]: '바이크 윤곽을 더 다듬고, 나무와 집을 더 멀리서부터 보여 줍니다.',
  [Preset.Cinematic]: '화면보다 1.5배 크게 그려서 줄여 보여 줍니다. 그만큼 무거워집니다.',
  [Preset.Custom]: '항목을 직접 조정한 상태입니다.',
};

const PRESET_KEYS = Object.keys(PRESETS[Preset.High]) as PresetKey[];

const LEVELS: Choice[] = [
  { value: Quality.Low, label: '낮음' },
  { value: Quality.Medium, label: '중간' },
  { value: Quality.High, label: '높음' },
  { value: Quality.Ultra, label: '매우 높음' },
];

export const matchPreset = (graphics: GraphicsSettings): Preset => {
  const found = PRESET_ORDER.find((name) => PRESET_KEYS.every((key) => PRESETS[name][key] === graphics[key]));

  return found ?? Preset.Custom;
};

const percent = (value: number): string => Math.round(value * 100) + '%';

const pixels = (size: { width: number; height: number }): string => size.width + ' × ' + size.height;

const changeGraphics = <K extends GraphicsKey>(settings: GameSettings, key: K, value: GraphicsSettings[K]): SettingsChange => {
  const graphics = { ...settings.graphics, [key]: value };

  return { graphics: { [key]: value, preset: matchPreset(graphics) } };
};

const level = (key: 'reflections' | 'ambientOcclusion' | 'vegetation' | 'weather' | 'fog' | 'cockpitDetail', label: string, help: string, cost: Cost): ChoiceOption => ({
  kind: 'choice',
  id: key,
  label,
  help,
  cost,
  choices: () => LEVELS,
  read: (settings) => settings.graphics[key],
  write: (settings, value) => changeGraphics(settings, key, value as Quality),
});

type RangeKey = 'renderScale' | 'sharpness' | 'viewDistance' | 'motionBlur' | 'lensDrops' | 'filmGrain' | 'brightness' | 'fieldOfView';

const graphicsRange = (key: RangeKey, label: string, help: string, cost: Cost, range: [number, number, number, number], format: RangeOption['format'] = percent): RangeOption => ({
  kind: 'range',
  id: key,
  label,
  help,
  cost,
  low: range[0],
  high: range[1],
  step: range[2],
  stride: range[3],
  read: (settings) => settings.graphics[key],
  write: (settings, value) => changeGraphics(settings, key, value),
  format,
});

type RideKey = 'cameraMotion' | 'masterVolume' | 'engineVolume' | 'weatherVolume';

const rideRange = (key: RideKey, label: string, help: string): RangeOption => ({
  kind: 'range',
  id: key,
  label,
  help,
  cost: Cost.None,
  low: 0,
  high: 1,
  step: 0.01,
  stride: 0.05,
  read: (settings) => settings[key],
  write: (_settings, value) => ({ [key]: value }),
  format: percent,
});

const viewport = (): [number, number, number] => [innerWidth, innerHeight, devicePixelRatio || 1];

export const GRAPHICS: OptionGroup[] = [
  {
    title: '',
    options: [
      {
        kind: 'choice',
        id: 'preset',
        label: '전체 품질',
        help: '',
        cost: Cost.None,
        choices: (settings) => {
          const names: Preset[] = settings.graphics.preset === Preset.Custom ? [...PRESET_ORDER, Preset.Custom] : [...PRESET_ORDER];

          return names.map((name) => ({ value: name, label: PRESET_NAMES[name], help: PRESET_HELP[name] }));
        },
        read: (settings) => settings.graphics.preset,
        write: (settings, value) => {
          if (value === Preset.Custom) return {};

          return { graphics: applyPreset(settings.graphics, value as (typeof PRESET_ORDER)[number]) };
        },
      },
    ],
  },
  {
    title: '화면',
    options: [
      {
        kind: 'choice',
        id: 'output',
        label: '출력 해상도',
        help: '화면에 내보내는 크기입니다. 모니터보다 크게 잡으면 더 또렷해지지만 그만큼 무거워집니다.',
        cost: Cost.Heavy,
        choices: () => [
          { value: '720', label: '720p' },
          { value: '1080', label: '1080p' },
          { value: '1440', label: '1440p' },
          { value: '2160', label: '4K 2160p' },
          { value: 'native', label: '모니터에 맞춤' },
        ],
        read: (settings) => settings.graphics.output,
        write: (settings, value) => changeGraphics(settings, 'output', value as GraphicsSettings['output']),
        detail: (settings) => pixels(outputSize(settings.graphics.output, ...viewport())),
      },
      {
        ...graphicsRange('renderScale', '렌더 배율', '장면을 실제로 그리는 크기입니다. 100%를 넘기면 가는 가지와 전선이 매끈해집니다.', Cost.Heavy, [0.5, 2, 0.01, 0.05]),
        detail: (settings) => pixels(renderSize(settings.graphics.output, settings.graphics.renderScale, ...viewport())),
      },
      {
        kind: 'choice',
        id: 'smoothing',
        label: '안티앨리어싱',
        help: '계단 모양 윤곽과 나뭇잎의 깜빡임을 줄입니다. MSAA를 더하면 바이크 윤곽까지 매끈해집니다.',
        cost: Cost.Medium,
        choices: () => [
          { value: Smoothing.Off, label: '끔' },
          { value: Smoothing.Temporal, label: 'TAA' },
          { value: Smoothing.TemporalMultisample, label: 'TAA + MSAA' },
        ],
        read: (settings) => settings.graphics.smoothing,
        write: (settings, value) => changeGraphics(settings, 'smoothing', value as Smoothing),
      },
      graphicsRange('sharpness', '선명도', '부드러워진 윤곽을 다시 세웁니다. 너무 높이면 빗줄기가 거칠어 보입니다.', Cost.None, [0, 1, 0.01, 0.05]),
      graphicsRange('brightness', '밝기', '장면 전체의 노출입니다. 밝은 방에서는 조금 올리세요.', Cost.None, [0.6, 1.5, 0.01, 0.05]),
      graphicsRange('fieldOfView', '시야각', '넓힐수록 옆 풍경이 더 보이고 속도가 빠르게 느껴집니다.', Cost.Light, [60, 95, 1, 1], (value) => Math.round(value) + '°'),
      {
        kind: 'choice',
        id: 'frameLimit',
        label: '프레임 제한',
        help: '초당 그리는 횟수의 상한입니다. 낮추면 발열과 소음이 줄어듭니다.',
        cost: Cost.None,
        choices: () => [30, 60, 90, 120, 144, 0].map((value) => ({ value, label: value === 0 ? '제한 없음' : value + ' fps' })),
        read: (settings) => settings.graphics.frameLimit,
        write: (settings, value) => changeGraphics(settings, 'frameLimit', value as number),
      },
      {
        kind: 'choice',
        id: 'showFps',
        label: '프레임 표시',
        help: '왼쪽 위에 초당 프레임과 한 장을 그리는 시간을 보여 줍니다.',
        cost: Cost.None,
        choices: () => [
          { value: false, label: '끔' },
          { value: true, label: '켬' },
        ],
        read: (settings) => settings.showFps,
        write: (_settings, value) => ({ showFps: value as boolean }),
      },
    ],
  },
  {
    title: '장면',
    options: [
      level('reflections', '노면 반사', '젖은 아스팔트에 비치는 표지와 나무의 정밀도입니다. 낮음으로 두면 하늘만 보이고 나무는 비치지 않습니다.', Cost.Heavy),
      level('ambientOcclusion', '틈새 음영', '풀뿌리와 바위 밑처럼 빛이 덜 드는 곳에 그늘을 더합니다.', Cost.Medium),
      level('vegetation', '나무와 풀', '숲의 빽빽함과 잎의 세밀함을 정합니다.', Cost.Heavy),
      graphicsRange('viewDistance', '시야 거리', '안개 너머로 나무와 집이 나타나기 시작하는 거리입니다.', Cost.Medium, [0.5, 2, 0.05, 0.05]),
      {
        kind: 'choice',
        id: 'anisotropy',
        label: '텍스처 필터링',
        help: '비스듬히 보이는 먼 노면과 차선을 또렷하게 합니다.',
        cost: Cost.Light,
        choices: () => [1, 2, 4, 8, 16].map((value) => ({ value, label: value === 1 ? '끔' : value + '배' })),
        read: (settings) => settings.graphics.anisotropy,
        write: (settings, value) => changeGraphics(settings, 'anisotropy', value as number),
      },
      level('weather', '비와 물보라', '빗줄기, 노면의 튐, 바퀴가 일으키는 물보라의 양입니다.', Cost.Medium),
      level('fog', '안개', '길 위를 지나는 안개의 양입니다. 낮음으로 두면 나오지 않습니다.', Cost.Medium),
      level('cockpitDetail', '바이크', '계기판과 장갑, 엔진을 그리는 정밀도입니다. 낮음으로 두면 백미러에 뒤쪽 길이 보이지 않습니다.', Cost.Light),
    ],
  },
  {
    title: '렌즈',
    options: [
      graphicsRange('motionBlur', '모션 블러', '빠를수록 길가가 번지는 정도입니다. 0%면 항상 또렷합니다.', Cost.Light, [0, 1, 0.01, 0.05]),
      graphicsRange('lensDrops', '렌즈 물방울', '시야에 맺히는 빗방울의 양입니다.', Cost.Light, [0, 1, 0.01, 0.05]),
      graphicsRange('filmGrain', '필름 입자', '어두운 곳에 얹는 고운 입자입니다.', Cost.None, [0, 1, 0.01, 0.05]),
    ],
  },
];

const HANDLING: Choice[] = [
  { value: Handling.Easy, label: '쉬움', help: '커브에서 기울기를 조금 거들어 줍니다. 방향은 직접 정합니다.' },
  { value: Handling.Standard, label: '표준', help: '기울기와 방향을 모두 직접 정합니다.' },
  { value: Handling.Realistic, label: '사실적', help: '기울기 한계가 낮고 젖은 노면이 더 미끄럽습니다.' },
];

export const CONTROLS: OptionGroup[] = [
  {
    title: '주행',
    options: [
      {
        kind: 'choice',
        id: 'handling',
        label: '조작감',
        help: '',
        cost: Cost.None,
        choices: () => HANDLING,
        read: (settings) => settings.handling,
        write: (_settings, value) => ({ handling: value as Handling }),
      },
      rideRange('cameraMotion', '카메라 움직임', '제동과 요철에서 머리가 흔들리는 정도입니다. 어지러우면 낮추세요.'),
    ],
  },
];

export const SOUND: OptionGroup[] = [
  {
    title: '',
    options: [
      rideRange('masterVolume', '전체 음량', '모든 소리의 크기입니다. 달리는 중에는 M 키로 끄고 켭니다.'),
      rideRange('engineVolume', '엔진', '배기음과 흡기음, 변속 소리입니다.'),
      rideRange('weatherVolume', '비와 바람', '헬멧에 부딪히는 비, 바람, 젖은 타이어 소리입니다. 천둥과 까마귀, 개울은 미국 국립공원관리청(NPS)의 녹음을 썼습니다.'),
    ],
  },
];

export const KEYS: [string[], string][] = [
  [['W', '↑'], '가속'],
  [['S', '↓'], '제동'],
  [['A', 'D', '←', '→'], '기울이기'],
  [['Space'], '뒷브레이크'],
  [['Shift'], '몸 숙이기'],
  [['R'], '도로로 돌아가기'],
  [['B'], '바이크 상태'],
  [['Esc'], '일시정지'],
  [['M'], '소리 끄기'],
  [['F'], '프레임 표시'],
];

export const defaultsFor = (tab: 'graphics' | 'controls' | 'sound', base: Exclude<Preset, Preset.Custom>): SettingsChange => {
  const defaults = createDefaultSettings(base);

  if (tab === 'graphics') return { graphics: defaults.graphics, showFps: defaults.showFps };
  if (tab === 'controls') return { handling: defaults.handling, cameraMotion: defaults.cameraMotion };

  return { masterVolume: defaults.masterVolume, engineVolume: defaults.engineVolume, weatherVolume: defaults.weatherVolume };
};
