import { clamp, saturate } from '../../core/math';

export interface Relief {
  height: Float32Array;
  soft: Float32Array;
  columns: number;
  rows: number;
  cell: number;
}

export interface Weathering {
  passes: number;
  cut: number;
  creep: number;
}

const STEPS: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [-1, 1],
  [1, -1],
  [-1, -1],
];
const TILT = 0.004;
const REACH = 50000;

class Frontier {
  size = 0;

  private readonly cells: Int32Array;
  private readonly levels: Float32Array;

  constructor(room: number) {
    this.cells = new Int32Array(room);
    this.levels = new Float32Array(room);
  }

  push(cell: number, level: number): void {
    const { cells, levels } = this;
    let at = this.size++;

    while (at > 0) {
      const above = (at - 1) >> 1;
      if (levels[above] <= level) break;

      cells[at] = cells[above];
      levels[at] = levels[above];
      at = above;
    }

    cells[at] = cell;
    levels[at] = level;
  }

  pop(): number {
    const { cells, levels } = this;
    const lowest = cells[0];
    const cell = cells[--this.size];
    const level = levels[this.size];
    let at = 0;

    for (;;) {
      let below = at * 2 + 1;
      if (below >= this.size) break;
      if (below + 1 < this.size && levels[below + 1] < levels[below]) below++;
      if (levels[below] >= level) break;

      cells[at] = cells[below];
      levels[at] = levels[below];
      at = below;
    }

    cells[at] = cell;
    levels[at] = level;

    return lowest;
  }
}

export const weather = ({ height, soft, columns, rows, cell }: Relief, { passes, cut, creep }: Weathering): Float32Array => {
  const count = columns * rows;
  const level = new Float32Array(count);
  const order = new Int32Array(count);
  const area = new Float32Array(count);
  const next = new Float32Array(count);
  const seen = new Uint8Array(count);
  const share = new Float32Array(count * 8);
  const falls = new Uint8Array(count);
  const frontier = new Frontier(count);
  const reach = Int32Array.from(STEPS, ([x, y]) => x + y * columns);
  const inside = new Uint8Array(count);

  for (let row = 1; row < rows - 1; row++) {
    inside.fill(1, row * columns + 1, (row + 1) * columns - 1);
  }

  const flood = (): void => {
    seen.fill(0);
    let filled = 0;

    for (let k = 0; k < count; k++) {
      if (inside[k]) continue;

      level[k] = height[k];
      seen[k] = 1;
      frontier.push(k, level[k]);
    }

    while (frontier.size > 0) {
      const k = frontier.pop();
      order[filled++] = k;
      const rim = !inside[k];

      for (let s = 0; s < 8; s++) {
        const n = k + reach[s];
        if (rim && (n < 0 || n >= count || !inside[n])) continue;
        if (seen[n]) continue;

        seen[n] = 1;
        level[n] = Math.max(height[n], level[k] + TILT);
        frontier.push(n, level[n]);
      }
    }
  };

  const divide = (k: number): boolean => {
    const from = k * 8;
    let total = 0;

    for (let s = 0; s < 8; s++) {
      const fall = (level[k] - level[k + reach[s]]) * (s < 4 ? 1 : Math.SQRT1_2);
      share[from + s] = fall > 0 ? fall * Math.sqrt(fall) * (s < 4 ? 1 : 0.7) : 0;
      total += share[from + s];
    }

    if (total <= 0) return false;

    for (let s = 0; s < 8; s++) {
      share[from + s] /= total;
    }

    return true;
  };

  const drain = (): void => {
    area.fill(cell * cell);

    for (let at = count - 1; at >= 0; at--) {
      const k = order[at];
      falls[k] = inside[k] && divide(k) ? 1 : 0;
      if (!falls[k]) continue;

      for (let s = 0; s < 8; s++) {
        area[k + reach[s]] += area[k] * share[k * 8 + s];
      }
    }
  };

  const incise = (): void => {
    for (let at = 0; at < count; at++) {
      const k = order[at];
      if (soft[k] <= 0 || !falls[k]) continue;

      const pull = (cut * soft[k] * Math.min(area[k], REACH) ** 0.45) / cell;
      let sum = height[k];
      let weight = 1;

      for (let s = 0; s < 8; s++) {
        const n = k + reach[s];
        if (share[k * 8 + s] <= 0 || height[n] >= height[k]) continue;

        const part = pull * share[k * 8 + s] * (s < 4 ? 1 : Math.SQRT1_2);
        sum += height[n] * part;
        weight += part;
      }

      height[k] = sum / weight;
    }
  };

  const soften = (): void => {
    next.set(height);

    for (let k = columns; k < count - columns; k++) {
      if (!inside[k]) continue;

      const near = height[k - 1] + height[k + 1] + height[k - columns] + height[k + columns];
      const corner = height[k - columns - 1] + height[k - columns + 1] + height[k + columns - 1] + height[k + columns + 1];
      next[k] += (near * 0.2 + corner * 0.05 - height[k]) * creep * saturate(soft[k] * 1.4);
    }

    height.set(next);
  };

  for (let pass = 0; pass < passes; pass++) {
    flood();
    drain();
    incise();
    soften();
  }

  flood();
  drain();

  return area;
};

const bend = (a: number, b: number, c: number, d: number, t: number): number => b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));

export const cubicAt = (data: Float32Array, columns: number, rows: number, u: number, v: number): number => {
  const i = clamp(Math.floor(u), 0, columns - 2);
  const j = clamp(Math.floor(v), 0, rows - 2);
  const x = u - i;
  const y = v - j;
  const before = i > 0 ? i - 1 : 0;
  const after = i + 2 < columns ? i + 2 : columns - 1;
  const low = (j > 0 ? j - 1 : 0) * columns;
  const from = j * columns;
  const to = from + columns;
  const high = (j + 2 < rows ? j + 2 : rows - 1) * columns;

  return bend(
    bend(data[low + before], data[low + i], data[low + i + 1], data[low + after], x),
    bend(data[from + before], data[from + i], data[from + i + 1], data[from + after], x),
    bend(data[to + before], data[to + i], data[to + i + 1], data[to + after], x),
    bend(data[high + before], data[high + i], data[high + i + 1], data[high + after], x),
    y,
  );
};
