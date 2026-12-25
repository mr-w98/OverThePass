import { ROAD } from '../../road/course';

export const LANE = -ROAD.laneWidth / 2;

export const BIKE_TAIL = 0.98;

export const PACE = {
  start: 26,
  fresh: 17,
  floor: 34,
  growth: 0.02,
  patience: 6,
  fury: 0.4,
  peak: 46,
  frenzy: 7,
  rise: 6,
  risen: 4.6,
  seasoned: 240,
};

export const RUN = {
  corner: 9.4,
  brake: 10.5,
  push: 8.5,
  tired: 4.2,
  halt: 13,
  swerve: 9,
  drift: 3.6,
  edge: 4.35,
  inside: 2.7,
  astray: 5.4,
};

export const FLANK = {
  enter: 3.2,
  leave: 4.4,
  gap: 0.72,
  aside: 1.55,
  creep: 1.2,
  lurk: [2.9, 4.8] as const,
  reflex: 0.85,
  urge: 1.15,
  prowl: [4.6, 7] as const,
  crouch: [4.6, 7.4] as const,
  sling: [11.5, 15] as const,
  tail: 1.15,
  behind: 0.95,
  trailing: 1.45,
  lag: 0.45,
  reach: 2,
  stroll: 1.3,
};

export const GAIT = {
  slow: 0.72,
  walk: 1.4,
  sprint: 2.5,
  walkSpeed: 8,
  sprintSpeed: 34,
};

export const SWIPE = {
  lock: 0.3,
  swing: 0.34,
  clear: 0.82,
  reach: 0.22,
  height: 1.1,
  lunge: 0.72,
  slowest: 6,
  first: 1.75,
  least: [1.35, 1.1] as const,
  bars: 0.45,
  earnest: 0.75,
  hooks: 1,
  looms: -1.3,
  drops: [0.36, 0.74] as const,
};

export const FEINT = {
  holds: [0.8, 1.25],
  beside: 0.15,
  behind: 1.5,
  near: 1.25,
  after: [0.12, 0.45],
  from: 38,
  weight: 0.62,
  strikes: 0.72,
} as const;

export const SKILL = {
  evades: 0.16,
  hurts: 0.38,
  fades: 0.012,
  heat: 0.35,
  presses: 0.4,
  spares: 0.5,
} as const;

export const REACT = [0.45, 0.32] as const;

export const STALK = {
  wake: [3.6, 4.8],
  from: [27, 31],
  near: 8.5,
  nearBy: 8.6,
  first: [12.4, 13.8],
} as const;

export const PRESSURE = {
  quota: 2,
  growth: 0.5,
  most: 5,
  pause: [0.5, 1.7],
  brisk: [0.1, 0.55],
  after: [0.2, 0.6],
  pounces: [0.15, 0.55],
  breather: [3.9, 5.7],
  shortest: [3.5, 4.5],
  waves: 3.5,
  stale: 1.5,
  overdue: 26,
  posts: 0.3,
  tide: [95, 175],
  gasp: [3, 3.6],
  flood: 5,
  links: 2,
  grasps: 0.6,
  earnest: 0.6,
} as const;

export const RUSH = {
  nearest: 4.6,
  strays: 12,
  furthest: 62,
  braking: 2.4,
  corner: 4.4,
  entries: 0.9,
  ahead: 1.1,
  slack: 2.6,
  eager: 1.6,
  least: 3,
  most: 13,
  lesser: 0.4,
  fastest: 47,
  grip: 1.18,
  push: 2.7,
  lasts: 3.1,
  rest: [2.6, 4.6],
  rise: 7,
  fall: 3.2,
  tiring: 0.05,
} as const;

export const ABREAST = {
  ahead: 2.45,
  closer: 1.2,
  aside: 1.58,
  lean: 0.56,
  bend: 1.6,
  under: 0.42,
  needs: 4,
  room: 1.74,
  slowest: 7.5,
  start: 5,
  rise: 6.5,
  patience: 2.8,
  stay: [0.8, 1.25],
  met: 0.3,
  longest: 3.1,
  settle: 0.32,
  turn: 0.6,
  away: 0.38,
  back: 8.5,
  lingers: 1.5,
  clear: 1.7,
  tight: 0.78,
  behind: 0.45,
} as const;

export const HARRY = {
  slowest: 9,
  near: -1.15,
  far: -2.2,
  wide: 1.1,
  beat: 1.9,
  aside: 1.8,
  bend: 1.6,
  outer: [0.8, 3.4],
  leads: 2.2,
  closer: 0.2,
  room: 1.9,
  under: 0.42,
  onward: 0.55,
  urge: 2.6,
  gains: 8,
  push: 2.4,
  counts: -0.5,
  stay: [1.3, 2.1],
  brisk: [0.9, 1.5],
  hounds: [0.3, 0.6],
  patience: 3.2,
  furthest: -4.8,
  settled: 7,
} as const;

export const CROSS = {
  slowest: 10,
  needs: 5,
  closes: 1.4,
  start: 5,
  bend: 1.2,
  room: 1.9,
  aside: 1.9,
  behind: 0.5,
  ahead: [7.6, 9.6],
  early: 1.4,
  nearest: 6.5,
  eager: 1.7,
  surplus: 9.5,
  patience: 3,
  over: 2.4,
  haste: 2.7,
  clear: 1.5,
  longest: 1.1,
  back: 6.5,
  rejoins: 1.6,
  weight: 0.6,
} as const;

export const SNATCH = {
  slowest: 6,
  least: [1.4, 1.1],
  first: 1.75,
  aside: 0.42,
  beside: 1.6,
  gap: 1.2,
  dart: 0.27,
  catch: 0.46,
  reach: 2.1,
  start: 3,
  needs: 5,
  climb: 3,
  tires: 0.62,
  shortest: [1.4, 1.2],
  spared: [1.34, 1.15],
  desperate: [140, 270],
  tightens: 0.3,
  caught: [0.14, 0.42],
} as const;

export const SHAKE = {
  least: 0.62,
  full: 1.7,
  jerk: 0.265,
  idle: 0.55,
  steadies: 0.1,
  stalls: 0.4,
  slides: 0.07,
  slow: [4, 10],
  fast: [20, 28],
  stiff: 0.74,
  toughens: 0.045,
  hardens: 0.03,
} as const;

export const TOSS = {
  from: 0.22,
  up: 1.5,
  weight: 9.81,
  aside: 3.1,
  keeps: 0.72,
  airs: 0.45,
} as const;

export const HAUL = {
  drag: 2.1,
  tug: 4.6,
  sag: 0.62,
  bite: 0.9,
  twist: 2.4,
  push: 1.1,
  spin: 3.4,
  shake: 0.26,
  beat: [0.62, 0.42],
} as const;

export const ATTACK = {
  margin: [0.06, 0.03, 0.05],
  leeway: 0.6,
  hardest: 1.45,
  eager: 4,
  pressing: 14,
  takes: 2.6,
  throws: 0.9,
  follows: [0.55, 0.95],
  chains: 0.95,
  improvises: 0.35,
  slow: [9, 17],
  beside: -0.5,
} as const;

export const POUNCE = {
  least: [1.45, 1.22],
  grace: 0.16,
  lesson: [1, 4.5],
  spared: 0.5,
  gather: [0.85, 0.5],
  flight: [0.56, 0.72],
  near: 4,
  tight: 2.2,
  furthest: 13,
  burst: 5,
} as const;

export const THROW = {
  nearest: 9.5,
  handy: 24,
  reaches: 2,
  defers: 2,
  furthest: 48,
  lead: 0.5,
  ahead: 3.6,
  abeam: 1.35,
  fronts: 0.9,
  keeps: 1.95,
  trails: 8.5,
  search: 0.9,
  across: 2.9,
  drag: [0.5, 1.1],
  least: [1.4, 1.15],
  rest: [9, 16],
  raise: 0.45,
  fetch: 2.5,
  flight: [0.78, 0.96],
} as const;

export const ROOM = {
  usual: 18,
  least: 0.45,
  before: 26,
  beyond: 3,
  fork: 34,
  parted: 30,
  merge: 26,
  clip: 2.6,
  clumsy: 0.3,
};

export const PATH = {
  sight: 30,
  behind: 1.2,
  rear: 0.7,
  length: 1.5,
  warning: 1.4,
  berth: 1.8,
  touch: 0.62,
  fastest: 5.4,
  elbow: 0.8,
  off: 0.62,
};

export const REEL = {
  tumble: [2.6, 2.1],
  stumble: [1.15, 0.65],
  spent: 0.24,
  soft: 14,
  hard: 25,
  light: 0.4,
  staggers: 0.64,
  within: 2.4,
  carries: 7,
  checks: [0.25, 0.6],
} as const;

export const GRIP = {
  mercy: 2.4,
  waits: 11,
  reach: 15,
};
