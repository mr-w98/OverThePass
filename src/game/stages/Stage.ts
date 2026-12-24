import type { Mesh, Object3D, PerspectiveCamera, Texture, Vector3 } from 'three';
import type { GraphicsSettings } from '../../core/settings';
import type { MapId, Obstacle, RideState, Shiftable } from '../../core/types';
import type { MirrorStage, SceneLook } from '../../render/Pipeline';
import type { RideRules, Route, SurfaceMap } from '../../road/route';
import type { Climate } from '../../weather/Climate';
import type { Vehicle } from '../Vehicle';
import type { WorldKit } from '../WorldKit';

export type Track = <T>(task: Promise<T>) => Promise<T>;

export type ObstacleSink = (key: string, list: readonly Obstacle[] | null) => void;

export interface Stage extends Shiftable {
  readonly id: MapId;
  readonly route: Route;
  readonly surface: SurfaceMap;
  readonly rules: RideRules;
  readonly climate: Climate;
  readonly mirror: MirrorStage;
  readonly look: SceneLook;
  readonly scenery: readonly Object3D[];
  readonly textures: readonly Texture[];
  readonly loaded: boolean;
  load(kit: Promise<WorldKit>, track: Track): Promise<void>;
  enter(sink: ObstacleSink): void;
  leave(): void;
  renew(fresh: boolean): void;
  configure(graphics: Readonly<GraphicsSettings>, before: Readonly<GraphicsSettings> | null): void;
  setViewport(width: number, height: number): void;
  ready(): boolean;
  samples(): Mesh[];
  follow(state: RideState): void;
  update(camera: PerspectiveCamera, state: RideState, dt: number, unlimited: boolean): void;
  light(state: RideState, vehicle: Vehicle, dt: number): void;
  breakProp(id: number, velocity: Vector3, time: number): void;
}
