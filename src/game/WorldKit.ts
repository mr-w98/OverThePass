import type { DataArrayTexture } from 'three';
import type { GraphicsSettings } from '../core/settings';
import type { Route } from '../road/route';
import type { WorldStream } from '../stream/WorldStream';
import { PropKit } from '../world/props';
import { loadTextureArray } from '../world/terrain/groundTextures';
import { Flora } from '../world/vegetation/Flora';
import type { Track } from './stages/Stage';

const GROUND_LAYERS = [0, 1, 2, 3, 4, 5, 6, 7];
const GROUND_SIZE = 1024;

export interface GroundTextures {
  color: DataArrayTexture;
  detail: DataArrayTexture;
}

export interface WorldKit {
  flora: Flora;
  props: PropKit;
  ground: GroundTextures;
}

export const loadWorldKit = async (route: Route, stream: WorldStream, graphics: Readonly<GraphicsSettings>, track: Track): Promise<WorldKit> => {
  const base = import.meta.env.BASE_URL;
  const [flora, props, color, detail] = await Promise.all([
    track(Flora.load(stream, graphics.vegetation, base)),
    track(PropKit.load(route, graphics.vegetation, base)),
    track(loadTextureArray(GROUND_LAYERS.map((i) => `${base}textures/ground/ground-color-${i}.webp`), GROUND_SIZE, true)),
    track(loadTextureArray(GROUND_LAYERS.map((i) => `${base}textures/ground/ground-detail-${i}.webp`), GROUND_SIZE, false)),
  ]);

  return { flora, props, ground: { color, detail } };
};
