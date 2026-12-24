import { type Mesh, type PerspectiveCamera, Vector3, Vector4 } from 'three';
import { Quality, type RideState, type Shiftable, type WeatherState } from '../../core/types';
import type { Bay, Course } from '../../road/course';
import { ChunkStream } from '../../stream/ChunkStream';
import type { WorldStream } from '../../stream/WorldStream';
import { type PropChunk, PropChunks } from './PropChunks';
import type { PropKit } from './PropKit';
import { ShelterLife } from './ShelterLife';
import { SHELTER_LAMPS } from './models';
import { applyPose, createPose, poseOf } from './pose';
import { PROP_CHUNK, type PropChunkData } from './propJobs';

const AHEAD = 860;
const BEHIND = 130;
const TOLERANCE = {
  [Quality.Low]: 1.3,
  [Quality.Medium]: 0.85,
  [Quality.High]: 0.55,
  [Quality.Ultra]: 0.3,
};
const LAMP_POWER = 0.55;

export class RoadsideProps extends PropChunks implements Shiftable {
  readonly lamps: Vector4[] = SHELTER_LAMPS.map(() => new Vector4());

  private readonly life = new ShelterLife();
  private readonly stream: ChunkStream<PropChunkData>;
  private litBay: Bay | null = null;

  constructor(
    protected override readonly course: Course,
    stream: WorldStream,
    kit: PropKit,
  ) {
    super(course, kit);
    this.stream = new ChunkStream<PropChunkData>({
      size: PROP_CHUNK,
      behind: BEHIND,
      ahead: AHEAD,
      attachPerFrame: 1,
      load: (index, priority) => stream.run<PropChunkData>('props', { from: index * PROP_CHUNK, to: (index + 1) * PROP_CHUNK }, priority),
      attach: (index, data) => this.attach(index, data),
      detach: (index) => this.detach(index),
    });
  }

  override samples(): Mesh[] {
    return [...super.samples(), ...this.life.create({ glows: new Float32Array(5), eave: new Float32Array(7) })];
  }

  setQuality(quality: Quality, viewDistance: number, anisotropy: number): void {
    this.stream.ahead = AHEAD * viewDistance;
    this.field.configure(TOLERANCE[quality], 1500 * viewDistance, anisotropy);
    this.life.drips = quality === Quality.Low ? 260 : quality === Quality.Ultra ? 900 : 520;
  }

  protected override furnish(chunk: PropChunk, data: PropChunkData): void {
    if (!data.shelter) return;

    for (const mesh of this.life.create(data.shelter)) {
      this.show(chunk, mesh, mesh.renderOrder);
    }
  }

  private light(s: number): void {
    const bay = this.course.nearestBay(s);

    if (bay === this.litBay) return;

    this.litBay = bay;
    const pose = poseOf(
      this.course,
      { model: 'shelter', s: (bay.shelterStart + bay.shelterEnd) / 2, d: -8.95, turn: -Math.PI / 2, span: 0, endD: -8.95, reverse: false, aim: NaN, lift: 0, tiltForward: 0, tiltSide: 0, shade: 1, paint: null, code: 0, level: false, kind: null, strength: 0, linkS: NaN, linkD: NaN },
      createPose(),
    );
    const point = new Vector3();

    SHELTER_LAMPS.forEach((lamp, i) => {
      applyPose(pose, ...lamp, point);
      this.lamps[i].set(point.x, point.y, point.z, LAMP_POWER);
    });
  }

  update(camera: PerspectiveCamera, state: RideState, _weather: WeatherState, dt: number): void {
    this.stream.update(state.s);
    this.field.update(camera, this.kit.height, dt);
    this.breakage.update(Math.min(dt, 0.05));
    this.breakage.sweep(state.s);
    this.lowerWires(Math.min(dt, 0.05));
    this.light(state.s);
    this.kit.surface.beam.set(-Math.sin(state.yaw), -0.03, -Math.cos(state.yaw), 1);

    if (!this.ready()) return;

    this.settled = true;
    this.kit.sharpen();
  }

  ready(): boolean {
    return this.stream.ready(420);
  }

  override shift(dx: number, dy: number, dz: number): void {
    super.shift(dx, dy, dz);

    for (const lamp of this.lamps) {
      lamp.x += dx;
      lamp.y += dy;
      lamp.z += dz;
    }
  }

  clear(): void {
    this.settleBreakage();
    this.stream.clear();
    this.settled = false;
    this.litBay = null;
  }
}
