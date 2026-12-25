import { Vector3 } from 'three';
import { lerp, noise2 } from '../core/math';
import type { WeatherState } from '../core/types';
import { Biome, BIOMES } from '../road/coursePlan';
import { atmosphere } from './atmosphere';

type Tone = readonly [number, number, number];

interface NightTone {
  readonly horizon: Tone;
  readonly zenith: Tone;
  readonly glow: Tone;
  readonly sky: Tone;
  readonly ground: Tone;
  readonly scud: number;
  readonly lying: number;
}

const NIGHT: Record<Biome, NightTone> = {
  [Biome.Village]: { horizon: [0.119, 0.149, 0.193], zenith: [0.039, 0.054, 0.079], glow: [0.158, 0.11, 0.09], sky: [0.065, 0.082, 0.106], ground: [0.021, 0.022, 0.024], scud: 0.55, lying: 0.012 },
  [Biome.Forest]: { horizon: [0.08, 0.114, 0.119], zenith: [0.032, 0.05, 0.055], glow: [0.052, 0.066, 0.064], sky: [0.055, 0.074, 0.074], ground: [0.03, 0.022, 0.0135], scud: 0.4, lying: 0.0085 },
  [Biome.Meadow]: { horizon: [0.125, 0.158, 0.185], zenith: [0.046, 0.062, 0.079], glow: [0.13, 0.125, 0.125], sky: [0.074, 0.092, 0.107], ground: [0.024, 0.023, 0.019], scud: 0.7, lying: 0.012 },
  [Biome.Ridge]: { horizon: [0.172, 0.183, 0.187], zenith: [0.043, 0.049, 0.054], glow: [0.46, 0.455, 0.43], sky: [0.08, 0.086, 0.09], ground: [0.023, 0.023, 0.022], scud: 1, lying: 0.0085 },
  [Biome.Gorge]: { horizon: [0.1, 0.117, 0.13], zenith: [0.036, 0.044, 0.051], glow: [0.13, 0.135, 0.14], sky: [0.058, 0.068, 0.076], ground: [0.02, 0.0195, 0.0185], scud: 0.8, lying: 0.0095 },
};

const LOW_SUN = new Vector3(-0.35, 0.13, -0.84).normalize();
const SLOTS = ['horizon', 'zenith', 'glow', 'sky', 'ground'] as const;

const DEEP: Record<(typeof SLOTS)[number], number> = { horizon: 0.28, zenith: 0.28, glow: 0.2, sky: 0.42, ground: 0.46 };

const mixed = Object.fromEntries(SLOTS.map((slot) => [slot, new Vector3()])) as Record<(typeof SLOTS)[number], Vector3>;

export const depthOf = (gloom: number): number => {
  return 1 - (1 - gloom) * (1 - gloom);
};

export const darken = (weather: Readonly<WeatherState>, place: Readonly<Float32Array>, flashAim: Readonly<Vector3>, depth: number): void => {
  const { flash } = weather;
  const gloom = depthOf(weather.gloom);
  let scud = 0;
  let lying = 0;
  let total = 0;

  for (const slot of SLOTS) {
    mixed[slot].set(0, 0, 0);
  }

  for (let i = 0; i < BIOMES; i++) {
    const share = place[i];
    if (share <= 0) continue;

    const tone = NIGHT[i as Biome];
    total += share;
    scud += tone.scud * share;
    lying += tone.lying * share;

    for (const slot of SLOTS) {
      const [r, g, b] = tone[slot];
      const out = mixed[slot];
      out.set(out.x + r * share, out.y + g * share, out.z + b * share);
    }
  }

  for (const slot of SLOTS) {
    mixed[slot].multiplyScalar(lerp(1, DEEP[slot], depth));
  }

  const scale = 1 / Math.max(total, 1e-3);
  const lit = 1 + flash * 0.5;
  const passing = 1 + 0.42 * scud * scale * (noise2(weather.time * 0.085, 3.7, 919) - 0.5);
  const swell = lerp(1.08, 0.9, weather.storm) * passing;

  atmosphere.uHorizon.value.lerp(mixed.horizon.multiplyScalar(scale * swell), gloom);
  atmosphere.uZenith.value.lerp(mixed.zenith.multiplyScalar(scale * swell), gloom);
  atmosphere.uSunColor.value.lerp(mixed.glow.multiplyScalar(scale * passing * passing), gloom);
  atmosphere.uAmbientSky.value.lerp(mixed.sky.multiplyScalar(scale * lit), gloom);
  atmosphere.uAmbientGround.value.lerp(mixed.ground.multiplyScalar(scale * lit), gloom);
  atmosphere.uSunDirection.value.lerp(LOW_SUN, gloom).normalize();
  atmosphere.uScud.value = scud * scale * gloom;
  atmosphere.uLowland.value.w = lying * scale * gloom;
  atmosphere.uFlash.value.set(flashAim.x, flashAim.y, flashAim.z, flash);
};
