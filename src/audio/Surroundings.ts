import { clamp, hash2, smoothstep } from '../core/math';

export interface TerrainSource {
  sideRise(s: number, side: number): number;
  sideSlope(s: number, side: number): number;
}

const REFRESH = 0.12;
const STREAM_SPACING = 850;
const STREAM_REACH = 42;

export class Surroundings {
  echoLeft = 0;
  echoRight = 0;
  stream = 0;
  streamPan = 0;
  private wait = 0;

  constructor(private readonly terrain: TerrainSource) {}

  private hillside(s: number, side: number): number {
    const rise = this.terrain.sideRise(s, side);
    const slope = Math.abs(this.terrain.sideSlope(s, side));

    return rise > 0 ? smoothstep(3.5, 18, rise) * smoothstep(0.15, 0.5, slope) : 0;
  }

  private brook(s: number): void {
    const block = Math.floor(s / STREAM_SPACING);
    this.stream = 0;

    if (hash2(block, 3, 733) > 0.45) return;

    const center = (block + 0.2 + 0.6 * hash2(block, 5, 733)) * STREAM_SPACING;
    const away = (s - center) / STREAM_REACH;
    this.stream = 1 / (1 + away * away) ** 1.5;

    if (this.stream < 0.03) {
      this.stream = 0;

      return;
    }

    const side = this.terrain.sideRise(center, 1) < this.terrain.sideRise(center, -1) ? 1 : -1;
    this.streamPan = clamp((-side * 0.9) / (1 + Math.abs(away) * 1.4), -0.9, 0.9);
  }

  update(s: number, dt: number, dusk = 0): void {
    if (dusk > 0.5) {
      this.silence();

      return;
    }

    this.wait -= dt;

    if (this.wait > 0 || !Number.isFinite(s)) return;

    this.wait = REFRESH;
    this.echoLeft = this.hillside(s + 5, 1);
    this.echoRight = this.hillside(s + 5, -1);
    this.brook(s);
  }

  private silence(): void {
    this.echoLeft = 0;
    this.echoRight = 0;
    this.stream = 0;
    this.streamPan = 0;
    this.wait = 0;
  }

  refresh(): void {
    this.wait = 0;
  }
}
