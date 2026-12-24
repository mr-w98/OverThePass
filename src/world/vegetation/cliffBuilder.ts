import { Random, clamp, fbm2, hash2, noise2, smoothstep } from '../../core/math';

export interface CliffMesh {
  position: Float32Array;
  normal: Float32Array;
  uv: Float32Array;
  index: Uint16Array;
}

const COLUMNS = 58;
const ROWS = 70;
const FACE = 0.74;
const ROOT = 5 / ROWS;
const DEPTH = 5.2;
const ROOT_DEPTH = 4.4;

export const buildCliff = (seed: number): CliffMesh => {
  const random = new Random(seed * 7717 + 11);
  const width = random.range(6.4, 8.4);
  const height = random.range(3.2, 4.8);
  const tilt = random.range(-0.16, 0.16);
  const beds: { top: number; out: number; block: number; shift: number }[] = [];
  let level = 0;

  while (level < height + 1.4) {
    level += random.next() < 0.35 ? random.range(0.14, 0.26) : random.range(0.34, 0.86);
    beds.push({ top: level, out: random.range(-0.36, 0.3), block: random.range(0.55, 1.7), shift: random.range(0, 4) });
  }

  const ledge = (x: number, y: number): number => {
    const h = y + x * tilt + (noise2(x * 0.7 + seed * 9, y * 0.4, 71) - 0.5) * 0.3;
    let k = 0;

    while (k < beds.length - 1 && beds[k].top < h) {
      k++;
    }

    const bed = beds[k];
    const cell = (x + bed.shift + (noise2(x * 1.3, k * 7 + seed, 72) - 0.5) * 0.35) / bed.block;
    const block = Math.floor(cell);
    const across = cell - block;
    const below = k > 0 ? h - beds[k - 1].top : 1;
    const seam = Math.min(across * bed.block, (1 - across) * bed.block, below, bed.top - h);
    const chip = (hash2(block, k + seed * 31, 74) - 0.5) * 0.5;
    const slant = (across - 0.5) * (hash2(block, k + seed * 17, 75) - 0.5) * 0.4;

    return bed.out + chip + slant - 0.2 * (1 - smoothstep(0, 0.1, seam));
  };

  const position = new Float32Array((COLUMNS + 1) * (ROWS + 1) * 3);
  const uv = new Float32Array((COLUMNS + 1) * (ROWS + 1) * 2);
  const index = new Uint16Array(COLUMNS * ROWS * 6);

  for (let j = 0; j <= ROWS; j++) {
    const step = j / ROWS;
    const v = clamp((step - ROOT) / (1 - ROOT * 2), 0, 1);
    const buried = 1 - Math.min(1, step / ROOT);
    const behind = Math.max(0, (step - 1 + ROOT) / ROOT);

    for (let i = 0; i <= COLUMNS; i++) {
      const u = (i / COLUMNS) * 2 - 1;
      const edge = Math.abs(u);
      const crown = height * (1 - 0.52 * edge ** 2.6) * (0.8 + 0.4 * noise2(u * 2.4 + seed * 5, 3.3, 73));
      const face = Math.min(1, v / FACE);
      const cap = clamp((v - FACE) / (1 - FACE), 0, 1);
      const pinch = 1 - smoothstep(0.78, 1, edge);
      const x = u * width * 0.5 * (1 - cap * 0.12 * pinch);
      const y = -0.6 + (crown + 0.6) * face + cap * 0.7 * pinch;
      const joints = Math.abs(noise2(x * 0.6 + seed * 3, y * 0.12, 77) - 0.5);
      const crack = -0.55 * (1 - smoothstep(0, 0.05, joints));
      const rough = (fbm2(x * 2.6 + seed, y * 2.6, 3, 79) - 0.5) * 0.2;
      const lean = face * face * 1.1;
      const z = (ledge(x, y) + crack + rough) * (1 - cap) - lean - 3.4 * smoothstep(0.62, 1, edge) - DEPTH * cap * pinch;
      const drop = buried * ROOT_DEPTH + behind * (y + ROOT_DEPTH);
      const down = y - drop;
      const ragged = (fbm2(down * 0.9 + seed * 7, u * 2.2, 3, 83) - 0.5) * 2.2;
      const wide = x + ragged * smoothstep(0.55, 1, edge) + Math.sign(u) * behind * 0.9;
      const deep = z - behind * pinch * (1.4 + ragged);
      const k = j * (COLUMNS + 1) + i;
      position[k * 3] = deep;
      position[k * 3 + 1] = down;
      position[k * 3 + 2] = wide;
      uv[k * 2] = (wide - deep * 0.4) * 0.36;
      uv[k * 2 + 1] = (down - deep * 0.3 - cap * 4.6) * 0.36;
    }
  }

  let at = 0;

  for (let j = 0; j < ROWS; j++) {
    for (let i = 0; i < COLUMNS; i++) {
      const a = j * (COLUMNS + 1) + i;
      const b = a + COLUMNS + 1;
      index.set([a, b, a + 1, a + 1, b, b + 1], at);
      at += 6;
    }
  }

  const normal = new Float32Array(position.length);

  for (let k = 0; k < index.length; k += 3) {
    const [a, b, c] = [index[k] * 3, index[k + 1] * 3, index[k + 2] * 3];
    const ux = position[b] - position[a];
    const uy = position[b + 1] - position[a + 1];
    const uz = position[b + 2] - position[a + 2];
    const vx = position[c] - position[a];
    const vy = position[c + 1] - position[a + 1];
    const vz = position[c + 2] - position[a + 2];
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];

    for (const p of [a, b, c]) {
      normal[p] += n[0];
      normal[p + 1] += n[1];
      normal[p + 2] += n[2];
    }
  }

  for (let k = 0; k < normal.length; k += 3) {
    const length = Math.hypot(normal[k], normal[k + 1], normal[k + 2]) || 1;
    normal[k] /= length;
    normal[k + 1] /= length;
    normal[k + 2] /= length;
  }

  return { position, normal, uv, index };
};
