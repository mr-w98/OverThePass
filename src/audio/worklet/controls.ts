export enum Control {
  Mode = 0,
  Rpm = 1,
  Throttle = 2,
  Load = 3,
  Cut = 4,
  Speed = 5,
  Gear = 6,
  Traction = 7,
  EngineDamage = 8,
  Damage = 9,
  Rain = 10,
  Film = 11,
  Storm = 12,
  Gust = 13,
  GustLead = 14,
  Canopy = 15,
  Shelter = 16,
  AirForward = 17,
  AirLeft = 18,
  Tuck = 19,
  HeadYaw = 20,
  WaterFront = 21,
  WaterRear = 22,
  GravelFront = 23,
  GravelRear = 24,
  Grass = 25,
  GripUse = 26,
  SlipFront = 27,
  SlipRear = 28,
  ImpactFront = 29,
  ImpactRear = 30,
  BrakeFront = 31,
  BrakeRear = 32,
  Abs = 33,
  Wobble = 34,
  Scrape = 35,
  ScrapeImpulse = 36,
  ScrapeHardness = 37,
  ScrapePan = 38,
  ScrapeSpeed = 39,
  CrashSeverity = 40,
  CrashImpact = 41,
  BikeScrape = 42,
  BikeDistance = 43,
  BikePan = 44,
  RiderScrape = 45,
  EchoLeft = 46,
  EchoRight = 47,
  Clearing = 48,
  Stream = 49,
  StreamPan = 50,
  Glass = 51,
  Plastic = 52,
  VolumeEngine = 53,
  VolumeWeather = 54,
  Dusk = 55,
  Tarmac = 56,
  Soil = 57,
  Stone = 58,
  Dust = 59,
  Climb = 60,
  Packed = 61,
  Count = 62,
}

export const INSTANT: readonly Control[] = [
  Control.Mode,
  Control.Gear,
  Control.ImpactFront,
  Control.ImpactRear,
  Control.ScrapeImpulse,
  Control.CrashImpact,
  Control.CrashSeverity,
  Control.Glass,
  Control.Plastic,
];

export const QUICK: readonly Control[] = [
  Control.WaterFront,
  Control.WaterRear,
  Control.Scrape,
  Control.ScrapePan,
  Control.BikeScrape,
  Control.SlipFront,
  Control.SlipRear,
  Control.Cut,
];

export const GRADUAL: readonly Control[] = [
  Control.Dusk,
  Control.Tarmac,
  Control.Soil,
  Control.Stone,
  Control.Grass,
  Control.Dust,
  Control.Packed,
];

export const LAYERS = [
  'exhaust',
  'intake',
  'mechanical',
  'rain',
  'helmet',
  'drips',
  'foliage',
  'roof',
  'wind',
  'thunder',
  'nature',
  'tyre',
  'splash',
  'gravel',
  'skid',
  'brake',
  'knock',
  'scrape',
  'crash',
  'space',
  'soil',
  'brush',
  'meadow',
] as const;

export type LayerName = (typeof LAYERS)[number];

export enum Layer {
  Exhaust = 0,
  Intake = 1,
  Mechanical = 2,
  Rain = 3,
  Helmet = 4,
  Drips = 5,
  Foliage = 6,
  Roof = 7,
  Wind = 8,
  Thunder = 9,
  Nature = 10,
  Tyre = 11,
  Splash = 12,
  Gravel = 13,
  Skid = 14,
  Brake = 15,
  Knock = 16,
  Scrape = 17,
  Crash = 18,
  Space = 19,
  Soil = 20,
  Brush = 21,
  Meadow = 22,
}

export enum Clip {
  ThunderNear = 0,
  ThunderFar = 1,
  ThunderLong = 2,
  Raven = 3,
  Stream = 4,
}

export interface ClipData {
  clip: Clip;
  rate: number;
  data: Float32Array;
  marks: number[];
}

export const GUEST_PARAMS = ['part', 'smother', 'still', 'veilLeft', 'veilRight', 'bare', 'press', 'rev', 'away'] as const;

export type GuestParam = (typeof GUEST_PARAMS)[number];

export type SoundMessage =
  | { type: 'controls'; values: Float32Array }
  | { type: 'clip'; clip: ClipData }
  | { type: 'break'; strength: number; hardness: number; pan: number }
  | { type: 'reset' }
  | { type: 'guest'; present: boolean }
  | { type: 'calm' }
  | { type: 'sync'; id: number };
