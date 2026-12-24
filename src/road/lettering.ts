import { ROAD } from './course';

export type Point = readonly [lateral: number, ahead: number];
export type Outline = readonly Point[];

interface Glyph {
  width: number;
  outlines: readonly Outline[];
}

export interface Lettering {
  width: number;
  near: number;
  far: number;
  outlines: readonly Outline[];
}

export interface LetteringFrame {
  left: number;
  far: number;
  across: number;
  along: number;
}

export const LANE_CENTER = -ROAD.laneWidth / 2;

const WORD_WIDTH = 2;
const WORD_LENGTH = 2.2;
const ROW_GAP = 0.7;
const TITLE_NEAR = 4.2;
const DIGIT_GAP = 0.13;
const UNIT_GAP = 0.25;
const WIDEST = 2.5;
const CURVE_STEPS = 14;

const curve = (from: Point, bend: Point, pull: Point, to: Point): Point[] => {
  return Array.from({ length: CURVE_STEPS }, (_, i) => {
    const t = (i + 1) / CURVE_STEPS;
    const u = 1 - t;
    const at = (axis: 0 | 1): number => u * u * u * from[axis] + 3 * u * u * t * bend[axis] + 3 * u * t * t * pull[axis] + t * t * t * to[axis];

    return [at(0), at(1)] as const;
  });
};

const arc = (x: number, y: number, rx: number, ry: number, from: number, to: number): Point[] => {
  const steps = Math.max(8, Math.round(Math.abs(to - from) / 9));

  return Array.from({ length: steps + 1 }, (_, i) => {
    const angle = ((from + ((to - from) * i) / steps) * Math.PI) / 180;

    return [x + Math.cos(angle) * rx, y + Math.sin(angle) * ry] as const;
  });
};

const box = (x0: number, y0: number, x1: number, y1: number): Outline => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];

const pill = (x: number, rx: number, low: number, high: number, cap: number): Outline => [...arc(x, high, rx, cap, 0, 180), ...arc(x, low, rx, cap, 180, 360)];

const half = (outline: Outline, x: number, y: number): Outline => outline.map(([px, py]) => [2 * x - px, 2 * y - py] as const);

const GOGAE: readonly Outline[] = [
  [
    [0.09, 2.03],
    [0.8, 2.03],
    [0.72, 0.66],
    [0.582, 0.66],
    [0.645, 1.74],
    [0.09, 1.74],
  ],
  [
    [0, 0.12],
    [0.92, 0.12],
    [0.92, 0.42],
    [0.455, 0.42],
    [0.455, 1.22],
    [0.315, 1.22],
    [0.315, 0.42],
    [0, 0.42],
  ],
  [
    [1.07, 1.95],
    [1.575, 1.95],
    ...curve([1.575, 1.95], [1.56, 1.26], [1.43, 0.67], [1.165, 0.27]),
    [1.045, 0.49],
    ...curve([1.045, 0.49], [1.27, 0.82], [1.395, 1.22], [1.428, 1.67]),
    [1.07, 1.67],
  ],
  [
    [1.655, 0.07],
    [1.785, 0.07],
    [1.785, 0.96],
    [1.862, 0.96],
    [1.862, 0],
    [2, 0],
    [2, 2.2],
    [1.862, 2.2],
    [1.862, 1.24],
    [1.785, 1.24],
    [1.785, 2.11],
    [1.655, 2.11],
  ],
];

const NEOMEO: readonly Outline[] = [
  [
    [0, 1.92],
    [0.14, 1.92],
    [0.14, 0.68],
    ...curve([0.14, 0.68], [0.32, 0.68], [0.48, 0.705], [0.61, 0.76]),
    [0.61, 0.47],
    ...curve([0.61, 0.47], [0.46, 0.415], [0.26, 0.385], [0, 0.385]),
  ],
  [
    [0.43, 1.08],
    [0.79, 1.08],
    [0.79, 0],
    [0.93, 0],
    [0.93, 2.2],
    [0.79, 2.2],
    [0.79, 1.36],
    [0.43, 1.36],
  ],
  box(1.06, 0.48, 1.605, 1.76),
  box(1.2, 0.76, 1.465, 1.48),
  [
    [1.66, 1.02],
    [1.86, 1.02],
    [1.86, 0],
    [2, 0],
    [2, 2.2],
    [1.86, 2.2],
    [1.86, 1.3],
    [1.66, 1.3],
  ],
];

const SIX: readonly Outline[] = [
  [
    [0.64, 1.6],
    ...arc(0.32, 1.72, 0.32, 0.48, 0, 180),
    ...arc(0.32, 0.5, 0.32, 0.5, 180, 360),
    [0.64, 0.92],
    ...curve([0.64, 0.92], [0.64, 1.25], [0.52, 1.43], [0.36, 1.43]),
    ...curve([0.36, 1.43], [0.3, 1.43], [0.25, 1.415], [0.215, 1.385]),
    ...arc(0.32, 1.68, 0.105, 0.16, 180, 0),
    [0.425, 1.6],
  ],
  pill(0.32, 0.105, 0.5, 0.9, 0.16),
];

const DIGITS: readonly Glyph[] = [
  { width: 0.66, outlines: [arc(0.33, 1.1, 0.33, 1.1, 0, 351), arc(0.33, 1.1, 0.112, 0.76, 0, 351)] },
  {
    width: 0.455,
    outlines: [
      [
        [0.455, 0],
        [0.455, 2.18],
        [0.275, 2.18],
        ...curve([0.275, 2.18], [0.265, 1.92], [0.2, 1.83], [0, 1.8]),
        [0, 1.49],
        [0.225, 1.49],
        [0.225, 0],
      ],
    ],
  },
  {
    width: 0.65,
    outlines: [
      [
        [0.02, 1.41],
        ...arc(0.33, 1.72, 0.31, 0.48, 180, 0),
        ...curve([0.64, 1.72], [0.64, 1.22], [0.36, 0.86], [0.285, 0.39]),
        [0.65, 0.39],
        [0.65, 0],
        [0, 0],
        ...curve([0, 0], [0.02, 0.8], [0.415, 1.12], [0.415, 1.68]),
        ...arc(0.33, 1.68, 0.085, 0.165, 0, 180),
        [0.245, 1.41],
      ],
    ],
  },
  {
    width: 0.64,
    outlines: [
      [
        [0, 1.49],
        ...arc(0.32, 1.72, 0.32, 0.48, 180, 0),
        [0.64, 1.52],
        ...curve([0.64, 1.52], [0.64, 1.34], [0.59, 1.24], [0.5, 1.18]),
        ...curve([0.5, 1.18], [0.59, 1.12], [0.64, 0.98], [0.64, 0.8]),
        ...arc(0.32, 0.5, 0.32, 0.5, 0, -180),
        [0, 0.7],
        [0.215, 0.7],
        ...arc(0.32, 0.5, 0.105, 0.16, 180, 360),
        [0.425, 0.74],
        ...curve([0.425, 0.74], [0.425, 0.91], [0.35, 1], [0.22, 1]),
        [0.22, 1.31],
        ...curve([0.22, 1.31], [0.35, 1.31], [0.425, 1.39], [0.425, 1.56]),
        ...arc(0.32, 1.68, 0.105, 0.16, 0, 180),
        [0.215, 1.49],
      ],
    ],
  },
  {
    width: 0.71,
    outlines: [
      [
        [0.39, 0],
        [0.615, 0],
        [0.615, 0.47],
        [0.71, 0.47],
        [0.71, 0.8],
        [0.615, 0.8],
        [0.615, 2.18],
        [0.39, 2.18],
        [0, 0.8],
        [0, 0.47],
        [0.39, 0.47],
      ],
      [
        [0.215, 0.8],
        [0.39, 0.8],
        [0.39, 1.5],
      ],
    ],
  },
  {
    width: 0.64,
    outlines: [
      [
        [0.62, 2.18],
        [0.06, 2.18],
        [0.06, 1],
        [0.24, 1],
        ...curve([0.24, 1], [0.27, 1.09], [0.295, 1.11], [0.33, 1.11]),
        ...curve([0.33, 1.11], [0.395, 1.11], [0.425, 1.04], [0.425, 0.92]),
        ...arc(0.32, 0.5, 0.105, 0.16, 0, -180),
        [0.215, 0.66],
        [0, 0.66],
        ...arc(0.32, 0.5, 0.32, 0.5, 180, 360),
        [0.64, 0.98],
        ...curve([0.64, 0.98], [0.64, 1.31], [0.5, 1.5], [0.275, 1.5]),
        [0.275, 1.83],
        [0.62, 1.83],
      ],
    ],
  },
  { width: 0.64, outlines: SIX },
  {
    width: 0.68,
    outlines: [
      [
        [0, 2.18],
        [0.68, 2.18],
        [0.68, 1.79],
        ...curve([0.68, 1.79], [0.5, 1.24], [0.42, 0.62], [0.385, 0]),
        [0.155, 0],
        ...curve([0.155, 0], [0.18, 0.62], [0.27, 1.22], [0.455, 1.79]),
        [0, 1.79],
      ],
    ],
  },
  {
    width: 0.64,
    outlines: [
      [
        [0.54, 1.16],
        ...curve([0.54, 1.16], [0.61, 1.25], [0.64, 1.36], [0.64, 1.5]),
        ...arc(0.32, 1.72, 0.32, 0.48, 0, 180),
        [0, 1.5],
        ...curve([0, 1.5], [0, 1.36], [0.03, 1.25], [0.1, 1.16]),
        ...curve([0.1, 1.16], [0.03, 1.07], [0, 0.95], [0, 0.8]),
        ...arc(0.32, 0.5, 0.32, 0.5, 180, 360),
        [0.64, 0.8],
        ...curve([0.64, 0.8], [0.64, 0.95], [0.61, 1.07], [0.54, 1.16]),
      ],
      pill(0.32, 0.105, 1.48, 1.7, 0.16),
      pill(0.32, 0.105, 0.5, 0.82, 0.16),
    ],
  },
  { width: 0.64, outlines: SIX.map((outline) => half(outline, 0.32, 1.1)) },
];

const KILO: Glyph = {
  width: 0.5,
  outlines: [
    [
      [0, 0],
      [0.155, 0],
      [0.155, 0.4],
      [0.225, 0.52],
      [0.335, 0],
      [0.5, 0],
      [0.335, 0.7],
      [0.485, 0.95],
      [0.31, 0.95],
      [0.155, 0.67],
      [0.155, 1.3],
      [0, 1.3],
    ],
  ],
};

const METRE: Glyph = {
  width: 0.72,
  outlines: [
    [
      [0, 0],
      [0.155, 0],
      ...arc(0.219, 0.66, 0.064, 0.1, 180, 0),
      [0.283, 0],
      [0.437, 0],
      ...arc(0.501, 0.66, 0.064, 0.1, 180, 0),
      [0.565, 0],
      [0.72, 0],
      [0.72, 0.68],
      ...curve([0.72, 0.68], [0.72, 0.88], [0.65, 0.96], [0.555, 0.96]),
      ...curve([0.555, 0.96], [0.48, 0.96], [0.42, 0.93], [0.375, 0.87]),
      ...curve([0.375, 0.87], [0.345, 0.93], [0.3, 0.96], [0.24, 0.96]),
      ...curve([0.24, 0.96], [0.2, 0.96], [0.17, 0.94], [0.145, 0.91]),
      [0.145, 0.94],
      [0, 0.94],
    ],
  ],
};

const place = (outlines: readonly Outline[], left: number, near: number, scale = 1): Outline[] => {
  return outlines.map((outline) => outline.map(([x, y]) => [left + x * scale, near + y * scale] as const));
};

export const TITLE: Lettering = {
  width: WORD_WIDTH,
  near: TITLE_NEAR,
  far: TITLE_NEAR + WORD_LENGTH * 2 + ROW_GAP,
  outlines: [...place(NEOMEO, 0, TITLE_NEAR), ...place(GOGAE, 0, TITLE_NEAR + WORD_LENGTH + ROW_GAP)],
};

const kilometre = (count: number): Lettering => {
  const glyphs = [...String(count)].map((digit) => DIGITS[Number(digit)]);
  const digits = glyphs.reduce((sum, { width }) => sum + width, 0) + DIGIT_GAP * (glyphs.length - 1);
  const natural = digits + UNIT_GAP + KILO.width + DIGIT_GAP * 0.7 + METRE.width;
  const scale = Math.min(1, WIDEST / natural);
  const outlines: Outline[] = [];
  let pen = 0;

  for (const glyph of glyphs) {
    outlines.push(...place(glyph.outlines, pen * scale, 0, scale));
    pen += glyph.width + DIGIT_GAP;
  }

  pen += UNIT_GAP - DIGIT_GAP;
  outlines.push(...place(KILO.outlines, pen * scale, 0, scale));
  pen += KILO.width + DIGIT_GAP * 0.7;
  outlines.push(...place(METRE.outlines, pen * scale, 0, scale));

  return { width: natural * scale, near: 0, far: WORD_LENGTH * scale, outlines };
};

export const letteringOf = (mark: number): Lettering => (mark === 0 ? TITLE : kilometre(mark));

export const traceLettering = (context: CanvasRenderingContext2D, { outlines }: Lettering, { left, far, across, along }: LetteringFrame): void => {
  context.beginPath();

  for (const outline of outlines) {
    outline.forEach(([x, y], i) => {
      const px = (x - left) * across;
      const py = (far - y) * along;

      if (i === 0) context.moveTo(px, py);
      else context.lineTo(px, py);
    });
    context.closePath();
  }
};
