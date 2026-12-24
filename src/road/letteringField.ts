import type { Lettering } from './lettering';

export const LETTER_FIELD = {
  columns: 352,
  rows: 704,
  texel: 0.008,
  range: 0.06,
};

export interface LetterRegion {
  left: number;
  near: number;
  width: number;
  length: number;
}

export const letterRegion = ({ width, near, far }: Lettering): LetterRegion => {
  const { columns, rows, texel } = LETTER_FIELD;
  const span = { width: columns * texel, length: rows * texel };

  return { left: width / 2 - span.width / 2, near: (near + far) / 2 - span.length / 2, ...span };
};

const settle = (field: Float32Array, step: number): Float32Array => {
  const out = field.slice();

  for (let at = step * 2; at < field.length - step * 2; at++) {
    out[at] = field[at] * 0.375 + (field[at - step] + field[at + step]) * 0.25 + (field[at - step * 2] + field[at + step * 2]) * 0.0625;
  }

  return out;
};

export const bakeLetterField = (lettering: Lettering, out: Uint8Array): void => {
  const { columns, rows, texel, range } = LETTER_FIELD;
  const { left, near } = letterRegion(lettering);
  const nearest = new Float32Array(columns * rows).fill(range);
  const crossings: number[][] = Array.from({ length: rows }, () => []);

  for (const outline of lettering.outlines) {
    outline.forEach((from, i) => {
      const to = outline[(i + 1) % outline.length];
      const ax = (from[0] - left) / texel - 0.5;
      const ay = (from[1] - near) / texel - 0.5;
      const dx = (to[0] - from[0]) / texel;
      const dy = (to[1] - from[1]) / texel;
      const pad = range / texel;
      const squared = dx * dx + dy * dy;
      if (squared === 0) return;

      const y0 = Math.max(0, Math.floor(Math.min(ay, ay + dy) - pad));
      const y1 = Math.min(rows - 1, Math.ceil(Math.max(ay, ay + dy) + pad));
      const x0 = Math.max(0, Math.floor(Math.min(ax, ax + dx) - pad));
      const x1 = Math.min(columns - 1, Math.ceil(Math.max(ax, ax + dx) + pad));

      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / squared));
          const away = Math.hypot(x - ax - dx * t, y - ay - dy * t) * texel;
          const at = y * columns + x;
          if (away < nearest[at]) nearest[at] = away;
        }

        if (ay <= y !== ay + dy <= y) crossings[y].push(ax + ((y - ay) / dy) * dx);
      }
    });
  }

  for (let y = 0; y < rows; y++) {
    const row = crossings[y].sort((a, b) => a - b);
    let passed = 0;

    for (let x = 0; x < columns; x++) {
      while (passed < row.length && row[passed] < x) {
        passed++;
      }

      if (passed % 2 === 0) nearest[y * columns + x] *= -1;
    }
  }

  const settled = settle(settle(nearest, 1), columns);

  for (let at = 0; at < settled.length; at++) {
    out[at * 2] = Math.round((0.5 + settled[at] / (2 * range)) * 255);
    out[at * 2 + 1] = Math.round(Math.min(1, Math.max(0, settled[at] / texel + 0.5)) * 255);
  }
};
