import { Vector3 } from 'three';
import type { Route } from '../../road/route';
import type { NetLine } from './layout';

export interface WireData {
  position: Float32Array;
  next: Float32Array;
  wire: Float32Array;
  index: Uint32Array;
  spans: Float32Array;
}

export interface NetData {
  position: Float32Array;
  uv: Float32Array;
  index: Uint32Array;
}

interface WireSpan {
  from: Vector3;
  to: Vector3;
  sag: number;
  radius: number;
  sway: number;
  segments: number;
}

export const SPAN_STRIDE = 9;

export const layWire = (spans: Float32Array, span: number, position: Float32Array, next: Float32Array): void => {
  const at = span * SPAN_STRIDE;
  const [fromX, fromY, fromZ, toX, toY, toZ, sag, segments, first] = spans.subarray(at, at + SPAN_STRIDE);
  const height = (t: number): number => fromY + (toY - fromY) * t - sag * 4 * t * (1 - t);

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const ahead = t + 0.05;

    for (let side = 0; side < 2; side++) {
      const v = (first + i * 2 + side) * 3;
      position[v] = fromX + (toX - fromX) * t;
      position[v + 1] = height(t);
      position[v + 2] = fromZ + (toZ - fromZ) * t;
      next[v] = fromX + (toX - fromX) * ahead;
      next[v + 1] = height(ahead);
      next[v + 2] = fromZ + (toZ - fromZ) * ahead;
    }
  }
};

export class WireBuilder {
  private readonly spans: WireSpan[] = [];

  constructor(private readonly center: Vector3) {}

  add(from: Vector3, to: Vector3, sag: number, radius: number, sway: number, segments: number): void {
    this.spans.push({ from: from.clone().sub(this.center), to: to.clone().sub(this.center), sag, radius, sway, segments });
  }

  build(): WireData | null {
    if (this.spans.length === 0) return null;

    const count = this.spans.reduce((sum, span) => sum + (span.segments + 1) * 2, 0);
    const position = new Float32Array(count * 3);
    const next = new Float32Array(count * 3);
    const wire = new Float32Array(count * 4);
    const index = new Uint32Array(this.spans.reduce((sum, span) => sum + span.segments * 6, 0));
    const spans = new Float32Array(this.spans.length * SPAN_STRIDE);
    let v = 0;
    let q = 0;

    this.spans.forEach((span, order) => {
      const base = v;
      spans.set([span.from.x, span.from.y, span.from.z, span.to.x, span.to.y, span.to.z, span.sag, span.segments, base], order * SPAN_STRIDE);
      layWire(spans, order, position, next);

      for (let i = 0; i <= span.segments; i++) {
        for (const side of [-1, 1]) {
          wire.set([i / span.segments, side, span.radius, span.sway], v * 4);
          v++;
        }

        if (i < span.segments) {
          const a = base + i * 2;
          index.set([a, a + 1, a + 2, a + 2, a + 1, a + 3], q);
          q += 6;
        }
      }
    });

    return { position, next, wire, index, spans };
  }
}

const NET_ROWS = 5;

export const buildNets = (course: Route, nets: readonly NetLine[], from: number, to: number, center: Vector3): NetData | null => {
  const position: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const point = new Vector3();

  for (const net of nets) {
    const start = Math.max(net.from, from);
    const end = Math.min(net.to, to);

    if (end - start < 1) continue;

    const steps = Math.ceil((end - start) / 1.5);
    const base = position.length / 3;

    for (let i = 0; i <= steps; i++) {
      const s = start + ((end - start) * i) / steps;
      const bay = ((s - net.from) % 6) / 6;
      const slack = 4 * bay * (1 - bay);

      for (let row = 0; row <= NET_ROWS; row++) {
        const v = row / NET_ROWS;
        const belly = Math.sin(v * Math.PI) * 0.24 * slack;
        course.toWorld(s, net.d - Math.sign(net.d) * belly, point).sub(center);
        position.push(point.x, point.y + 0.06 + v * (3.66 - slack * 0.18), point.z);
        uv.push(s - net.from, v * 3.6);
      }
    }

    const edge = NET_ROWS + 1;

    for (let i = 0; i < steps; i++) {
      for (let row = 0; row < NET_ROWS; row++) {
        const a = base + i * edge + row;
        index.push(a, a + edge, a + edge + 1, a, a + edge + 1, a + 1);
      }
    }
  }

  if (index.length === 0) return null;

  return { position: new Float32Array(position), uv: new Float32Array(uv), index: new Uint32Array(index) };
};
