import { Vector3 } from 'three';
import { clamp, smoothstep } from '../../core/math';
import type { Route } from '../../road/route';
import type { Placement } from './layout';
import { ShadeKind, traitsOf } from './models';
import type { Pose } from './pose';

export interface ShadeData {
  position: Float32Array;
  shade: Float32Array;
  index: Uint32Array;
}

export class ShadeBuilder {
  private readonly position: number[] = [];
  private readonly shade: number[] = [];
  private readonly index: number[] = [];
  private readonly point = new Vector3();

  constructor(private readonly course: Route, private readonly center: Vector3) {}

  private atWorld(x: number, z: number, hint: number, shade: number, lift: number): number {
    const { center } = this;
    this.position.push(x - center.x, this.course.groundHeight(x, z, hint) + lift - center.y, z - center.z);
    this.shade.push(shade);

    return this.shade.length - 1;
  }

  private atRoad(s: number, d: number, shade: number, lift: number): number {
    this.course.toWorld(s, d, this.point).sub(this.center);
    this.position.push(this.point.x, this.point.y + lift, this.point.z);
    this.shade.push(shade);

    return this.shade.length - 1;
  }

  private quad(a: number, b: number, c: number, d: number): void {
    this.index.push(a, b, c, a, c, d);
  }

  add(placement: Placement, pose: Pose): void {
    const { shade, half, center = [0, 0], spread = 0.3 } = traitsOf(placement.model);

    if (shade === ShadeKind.Post) this.post(placement, pose, spread);
    if (shade === ShadeKind.Block && half) this.block(placement, pose, half, center);
    if (shade === ShadeKind.Strip) this.strip(placement, spread);
  }

  private post(placement: Placement, pose: Pose, radius: number): void {
    const x = pose[9];
    const z = pose[11];
    const middle = this.atWorld(x, z, placement.s, 0.78, 0.03);
    const ring: number[] = [];

    for (let i = 0; i < 8; i++) {
      const angle = (i / 8) * Math.PI * 2;
      ring.push(this.atWorld(x + Math.cos(angle) * radius, z + Math.sin(angle) * radius, placement.s, 0, 0.03));
    }

    for (let i = 0; i < 8; i++) {
      this.index.push(middle, ring[(i + 1) % 8], ring[i]);
    }
  }

  private block(placement: Placement, pose: Pose, [hx, hz]: [number, number], [cx, cz]: [number, number]): void {
    const middleX = pose[9] + pose[0] * cx + pose[6] * cz;
    const middleZ = pose[11] + pose[2] * cx + pose[8] * cz;
    const spread = clamp(Math.max(hx, hz) * 0.32, 0.4, 1.5);
    const outline: [number, number][] = [];
    const steps = Math.max(2, Math.round(hx));
    const depthSteps = Math.max(2, Math.round(hz));
    const lift = 0.035 + 0.12 * smoothstep(14, 40, Math.abs(placement.d));
    const ix = hx * 0.94;
    const iz = hz * 0.9;

    for (let i = 0; i < steps; i++) {
      outline.push([-ix + (2 * ix * i) / steps, iz]);
    }

    for (let i = 0; i < depthSteps; i++) {
      outline.push([ix, iz - (2 * iz * i) / depthSteps]);
    }

    for (let i = 0; i < steps; i++) {
      outline.push([ix - (2 * ix * i) / steps, -iz]);
    }

    for (let i = 0; i < depthSteps; i++) {
      outline.push([-ix, -iz + (2 * iz * i) / depthSteps]);
    }

    const layers = [-Math.min(ix, iz) * 0.7, 0, spread].map((grow, layer) =>
      outline.map(([x, z]) => {
        const px = x + Math.sign(x) * (Math.abs(x) >= ix - 1e-3 ? grow : 0);
        const pz = z + Math.sign(z) * (Math.abs(z) >= iz - 1e-3 ? grow : 0);

        return this.atWorld(middleX + pose[0] * px + pose[6] * pz, middleZ + pose[2] * px + pose[8] * pz, placement.s, layer === 2 ? 0 : 0.8, lift);
      }),
    );

    const middle = this.atWorld(middleX, middleZ, placement.s, 0.8, lift);

    for (let i = 0; i < outline.length; i++) {
      this.index.push(middle, layers[0][i], layers[0][(i + 1) % outline.length]);
    }

    for (let layer = 0; layer < 2; layer++) {
      for (let i = 0; i < outline.length; i++) {
        const j = (i + 1) % outline.length;
        this.quad(layers[layer][i], layers[layer][j], layers[layer + 1][j], layers[layer + 1][i]);
      }
    }
  }

  private strip(placement: Placement, half: number): void {
    const steps = Math.max(1, Math.round(placement.span / 1.4));
    const offsets = [-half - 0.42, -half * 0.8, half * 0.8, half + 0.42];
    const rows: number[][] = [];

    for (let i = 0; i <= steps; i++) {
      const s = placement.s + (placement.span * i) / steps;
      rows.push(offsets.map((offset, k) => this.atRoad(s, placement.d + offset, k === 0 || k === 3 ? 0 : 0.76, 0.032)));
    }

    for (let i = 0; i < steps; i++) {
      for (let k = 0; k < 3; k++) {
        this.quad(rows[i][k], rows[i + 1][k], rows[i + 1][k + 1], rows[i][k + 1]);
      }
    }
  }

  roof(start: number, end: number): void {
    const alongs = [start - 3, start + 1.5, start + 6, (start + end) / 2, end - 6, end - 1.5, end + 3];
    const across: [number, number][] = [
      [-3.2, 0],
      [-5, 0.42],
      [-6.6, 0.56],
      [-8.9, 0.66],
    ];
    const rows = alongs.map((s, i) => across.map(([d, shade]) => this.atRoad(s, d, i === 0 || i === alongs.length - 1 ? 0 : shade, 0.012)));

    for (let i = 0; i < rows.length - 1; i++) {
      for (let k = 0; k < across.length - 1; k++) {
        this.quad(rows[i][k], rows[i][k + 1], rows[i + 1][k + 1], rows[i + 1][k]);
      }
    }
  }

  build(): ShadeData | null {
    if (this.index.length === 0) return null;

    return { position: new Float32Array(this.position), shade: new Float32Array(this.shade), index: new Uint32Array(this.index) };
  }
}
