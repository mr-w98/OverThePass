import { lerp, saturate, smoothstep } from '../../core/math';
import { type SurfaceSample, SurfaceKind } from '../../core/types';
import { noiseTexel } from '../../render/atmosphere';
import type { WorldStream } from '../../stream/WorldStream';
import type { RidgeBand, RidgeBandParams, RidgeCrust, RidgeFarData, RidgeSkin, RidgeSkinParams, RidgeWear, RidgeWearParams } from './ridgeJobs';
import { FAR, NEAR } from './ridgePlan';
import { CRUST, hermiteAt, insideNear, nearHeight, softAt } from './ridgeSample';
import { TRAIL_REACH, rutAt } from './ridgeShape';

const BANDS = 4;

export const MICRO = {
  broad: 88 / 1024,
  fine: 239 / 1024,
  broadLift: 0.09,
  fineLift: 0.02,
  rut: 0.055,
};

export class RidgeField {
  private constructor(
    readonly skin: RidgeSkin,
    readonly far: RidgeFarData,
  ) {}

  static async build(stream: WorldStream): Promise<RidgeField> {
    const { rows, columns } = NEAR;
    const share = Math.ceil(rows / BANDS);
    const ground = RidgeField.crust(stream);
    const distance = stream.run<RidgeFarData>('ridgeFar', { from: 0, to: 0 });
    const weathered = ground.then((crust) => stream.run<RidgeWear>('ridgeWear', { from: 0, to: 0, crust } as RidgeWearParams, -1));
    const [far, crust, wear] = await Promise.all([distance, ground, weathered]);
    const bands = await Promise.all(
      Array.from({ length: BANDS }, (_, i) => {
        const span: RidgeBandParams = { from: i * share, to: Math.min(rows, (i + 1) * share), far: far.height, crust, wear };

        return stream.run<RidgeBand>('ridgeBand', span);
      }),
    );
    const heights = new Float32Array(rows * columns);
    const raised = new Uint8Array(rows * columns);
    const flow = new Uint8Array(rows * columns);

    bands.forEach((band, i) => {
      heights.set(band.heights, i * share * columns);
      raised.set(band.raised, i * share * columns);
      flow.set(band.flow, i * share * columns);
    });

    const params: RidgeSkinParams = { from: 0, to: 0, heights, raised, flow };

    return new RidgeField(await stream.run<RidgeSkin>('ridgeSkin', params), far);
  }

  private static async crust(stream: WorldStream): Promise<RidgeCrust> {
    const { rows, columns } = CRUST;
    const share = Math.ceil(rows / BANDS);
    const parts = await Promise.all(Array.from({ length: BANDS }, (_, i) => stream.run<RidgeCrust>('ridgeCrust', { from: i * share, to: Math.min(rows, (i + 1) * share) })));
    const whole = (pick: (part: RidgeCrust) => Float32Array): Float32Array => {
      const out = new Float32Array(rows * columns);
      parts.forEach((part, i) => {
        out.set(pick(part), i * share * columns);
      });

      return out;
    };

    return { height: whole((part) => part.height), raised: whole((part) => part.raised), away: whole((part) => part.away) };
  }

  height(east: number, north: number): number {
    if (!insideNear(east, north)) return hermiteAt(this.far.height, FAR.size, FAR.size, (east - FAR.west) / FAR.cell, (north - FAR.south) / FAR.cell);

    const { skin } = this;
    const smooth = nearHeight(skin.height, east, north);
    const rut = this.rut(east, north);
    const rough = (0.5 + 0.5 * softAt(skin.cover, east, north, 1)) * (1 - 0.75 * rut);
    const broad = noiseTexel(east * MICRO.broad, north * MICRO.broad, 1) - 0.5;
    const fine = noiseTexel(east * MICRO.fine, north * MICRO.fine, 1) - 0.5;

    return smooth + (broad * MICRO.broadLift + fine * MICRO.fineLift) * rough - rut * MICRO.rut;
  }

  rut(east: number, north: number): number {
    const { trail } = this.skin;
    const offset = (softAt(trail, east, north, 0) - 0.5) * TRAIL_REACH * 2;
    const strength = (softAt(trail, east, north, 1) * 255 - 128) / 127;
    if (Math.abs(offset) >= TRAIL_REACH * 0.96 || Math.abs(strength) <= 0.02) return 0;

    return rutAt(offset, strength, (softAt(trail, east, north, 2) * 255 - 128) / 127, softAt(trail, east, north, 3));
  }

  sample(east: number, north: number, out: SurfaceSample): SurfaceSample {
    const known = insideNear(east, north);
    const growth = known ? softAt(this.skin.cover, east, north, 0) : 0.8;
    const stone = known ? softAt(this.skin.cover, east, north, 1) : 0;
    const bare = known ? softAt(this.skin.cover, east, north, 2) : 0;
    const rut = known ? this.rut(east, north) : 0;
    const local = noiseTexel(east * 0.171875, north * 0.171875, 1);
    const gravel = saturate(smoothstep(0.42, 0.86, stone + (local - 0.5) * 0.7));
    const soil = saturate(Math.max(rut * 1.1, smoothstep(0.35, 0.8, bare + (local - 0.5) * 0.5)));
    const grass = saturate(growth * 1.35) * (1 - soil * 0.85) * (1 - gravel * 0.7);
    out.kind = gravel > 0.72 && stone > 0.8 ? SurfaceKind.Stone : gravel > 0.45 ? SurfaceKind.Gravel : soil > 0.45 ? SurfaceKind.Dirt : SurfaceKind.Grass;
    out.gravel = gravel;
    out.water = 0;
    out.grass = grass;
    out.dust = saturate(soil * 0.8 + gravel * 0.45) * (1 - grass * 0.6);
    out.roughness = 0.35 + 0.4 * gravel + 0.15 * grass;
    out.drag = 0.16 + grass * 0.34 + gravel * 0.42 - rut * 0.12;
    out.packed = rut;
    out.grip = lerp(lerp(0.66, 0.74, soil), 0.52, gravel) - grass * 0.03;
    out.bump = (noiseTexel(east * 0.40625, north * 0.40625, 2) - 0.5) * lerp(0.003, 0.01, gravel) + (noiseTexel(east * 0.2109375, north * 0.2109375, 2) - 0.5) * lerp(0.004, 0.007, grass);

    return out;
  }
}
