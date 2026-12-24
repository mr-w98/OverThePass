import type { Group, PerspectiveCamera, Texture } from 'three';
import { type Obstacle, Quality, type RideState, type Shiftable, type WeatherState } from '../../core/types';
import type { Course, CoursePoint } from '../../road/course';
import { ChunkStream } from '../../stream/ChunkStream';
import type { WorldStream } from '../../stream/WorldStream';
import type { Flora } from './Flora';
import { PLANT_CHUNK, type PlantData, type PlantParams, WOOD_CHUNK, type WoodData } from './vegetationJobs';

const AHEAD: Record<Quality, number> = {
  [Quality.Low]: 420,
  [Quality.Medium]: 600,
  [Quality.High]: 760,
  [Quality.Ultra]: 900,
};
const LEAD_SECONDS = 13;

export class Vegetation implements Shiftable {
  readonly group: Group;
  readonly textures: readonly Texture[];
  onObstacles?: (key: string, list: readonly Obstacle[] | null) => void;

  private readonly standStream: ChunkStream<PlantData>;
  private readonly woodStream: ChunkStream<WoodData>;
  private density = 0;
  private reach = 760;
  private filling = true;
  private near = 0;
  private readonly spot: CoursePoint = { s: 0, d: 0 };

  constructor(
    private readonly course: Course,
    stream: WorldStream,
    private readonly flora: Flora,
  ) {
    this.group = flora.group;
    this.textures = flora.textures;

    const load = <T>(kind: string, size: number) => {
      return (index: number, priority: number): Promise<T> => {
        const params: PlantParams = { index, density: flora.density, from: Math.max(0, index * size - 800), to: index * size + size + 800 };

        return stream.run<T>(kind, params, priority);
      };
    };

    this.standStream = new ChunkStream<PlantData>({
      size: PLANT_CHUNK,
      behind: 180,
      ahead: 760,
      attachPerFrame: 1,
      load: load<PlantData>('plantChunk', PLANT_CHUNK),
      attach: (index, { originX, originZ, plants, rocks, obstacles }) => {
        flora.addStand('stand:' + index, originX, originZ, plants, rocks, this.filling);
        this.onObstacles?.('vegetation:' + index, obstacles);
      },
      detach: (index) => {
        flora.removeStand('stand:' + index);
        this.onObstacles?.('vegetation:' + index, null);
      },
    });
    this.woodStream = new ChunkStream<WoodData>({
      size: WOOD_CHUNK,
      behind: 260,
      ahead: 900,
      attachPerFrame: 1,
      load: load<WoodData>('woodChunk', WOOD_CHUNK),
      attach: (index, { originX, originZ, trees, obstacles }) => {
        flora.addWood('wood:' + index, originX, originZ, trees, this.filling);
        this.onObstacles?.('wood:' + index, obstacles);
      },
      detach: (index) => {
        flora.removeWood('wood:' + index);
        this.onObstacles?.('wood:' + index, null);
      },
    });
  }

  setQuality(quality: Quality, viewDistance: number, anisotropy: number): void {
    this.reach = AHEAD[quality] * viewDistance;
    this.flora.setQuality(quality, viewDistance, anisotropy, this.reach + 260);

    if (this.density !== this.flora.density && this.density > 0) this.clear();
    this.density = this.flora.density;
  }

  setViewport(width: number, height: number): void {
    this.flora.setViewport(width, height);
  }

  shift(dx: number, _dy: number, dz: number): void {
    this.flora.shift(dx, dz);
  }

  ready(): boolean {
    const { sight } = this.flora;
    const full = this.standStream.ready(Math.min(sight, this.reach)) && this.woodStream.ready(Math.min(sight, this.reach + 160));
    if (full) this.filling = false;

    return full;
  }

  private readonly paved = (x: number, z: number, reach: number): boolean => {
    const { s, d } = this.course.project(x, z, this.near, this.spot);

    return d + reach < this.course.pavedLeft() && d - reach > -this.course.pavedRight(s);
  };

  clear(): void {
    this.flora.grass.bare = null;
    this.standStream.clear();
    this.woodStream.clear();
    this.filling = true;
  }

  update(camera: PerspectiveCamera, state: RideState, weather: WeatherState, dt: number): void {
    const ahead = Math.max(this.reach, Math.min(this.reach * 1.35, state.speed * LEAD_SECONDS + 320));
    this.standStream.ahead = ahead;
    this.woodStream.ahead = ahead + 160;
    this.flora.sight = Math.min(1100, 4.6 / Math.max(0.0036, weather.fogDensity) + 40);
    this.standStream.update(state.s);
    this.woodStream.update(state.s);
    const wooded = [-60, 0, 60].some((way) => this.course.canopyAt(Math.max(0, state.s + way)) > 0.02);
    this.near = state.s;
    this.flora.grass.bare = this.paved;
    this.flora.update(camera, state, wooded, dt);
  }
}
