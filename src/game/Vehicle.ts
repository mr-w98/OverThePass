import type { Group, Object3D, Scene } from 'three';
import { BikeModel } from '../bike/BikeModel';
import type { MapId, Quality } from '../core/types';
import { RideMode, type RideState, type RiderPose, type WeatherState } from '../core/types';
import { RiderRig } from '../rider/RiderRig';

export class Vehicle {
  private thrown = false;
  private wear = 0;
  private cockpit: Scene | null = null;
  private world: Scene | null = null;
  private readonly held: { pose: RiderPose | null; film: number } = { pose: null, film: 1 };
  private acted: RideState | null = null;
  private abroad = false;

  static async load(track: <T>(task: Promise<T>) => Promise<T>, quality: Quality): Promise<Vehicle> {
    const [bike, rider] = await Promise.all([track(BikeModel.load(quality)), track(RiderRig.load())]);

    return new Vehicle(bike, rider);
  }

  private constructor(readonly bike: BikeModel, readonly rider: RiderRig) {
    bike.root.updateMatrixWorld(true);
    rider.attachLevers(bike.leverLeft, bike.leverRight, bike.gripLeft, bike.gripRight);
  }

  get cabin(): Scene | null {
    return this.cockpit;
  }

  get chassis(): Group {
    return this.bike.chassis;
  }

  get steering(): Group {
    return this.bike.steering;
  }

  get bodies(): Object3D[] {
    return [this.bike.root, this.rider.root];
  }

  mount(cockpit: Scene, world: Scene): void {
    this.cockpit = cockpit;
    this.world = world;
    cockpit.add(this.bike.root);
    this.bike.chassis.add(this.rider.root);
  }

  clean(): void {
    this.wear = 0;
    this.rider.setWear(0, 0);
  }

  dress(map: MapId): void {
    this.rider.dress(map);
    this.bike.dress(map);
  }

  setQuality(quality: Quality): void {
    this.bike.setQuality(quality);
    this.rider.setQuality(quality);
  }

  private throwRider(): void {
    this.thrown = true;
    this.world?.add(this.bike.root, this.rider.root);
    this.rider.root.position.set(0, 0, 0);
    this.rider.root.quaternion.identity();
    this.rider.setRagdoll(true);
  }

  private remount(): void {
    this.thrown = false;
    this.rider.setRagdoll(false);
    (this.abroad ? this.world : this.cockpit)?.add(this.bike.root);
    this.bike.chassis.add(this.rider.root);
    this.rider.root.position.set(0, 0, 0);
    this.rider.root.quaternion.identity();
  }

  shift(dx: number, dy: number, dz: number): void {
    this.rider.shift(dx, dy, dz);
  }

  get outside(): Scene | null {
    return this.world;
  }

  lend(state: RideState): void {
    this.acted = state;
    this.abroad = true;
  }

  recall(): void {
    if (!this.abroad) return;

    this.acted = null;
    this.abroad = false;
    this.rider.showHead = false;
    if (!this.thrown) this.cockpit?.add(this.bike.root);
  }

  update(actual: RideState, weather: WeatherState, pose: RiderPose, dt: number): void {
    const state = this.acted ?? actual;
    const down = state.mode !== RideMode.Riding;

    if (down && !this.thrown) this.throwRider();
    if (!down && this.thrown) this.remount();

    if (!down) this.rider.reach.update(pose.brake, state, dt);
    this.bike.update(state, weather, dt, down ? 0 : this.rider.reach.pull, down ? 0 : this.rider.reach.clutch);
    this.bike.hold(down ? 0 : 1, down ? 0 : this.rider.reach.touch, down ? 0 : 1);

    if (down) {
      this.wear = Math.min(1, this.wear + state.crash.riderScrape * dt * 0.6);
      this.rider.setWear(this.wear, this.wear * 0.8);
      this.rider.updateRagdoll(state.crash.joints, state.crash.head, dt);

      return;
    }

    this.held.pose = pose;
    this.held.film = weather.film;
    const { x, y } = this.bike.leverBend;
    this.rider.bendLevers(x, y);
    this.rider.update(pose, this.bike.gripLeft, this.bike.gripRight, dt, 0.3 + 0.7 * weather.film, state);
  }

  regrip(state: RideState): void {
    const { pose, film } = this.held;
    if (!pose) return;

    this.bike.chassis.updateMatrixWorld(true);
    this.rider.update(pose, this.bike.gripLeft, this.bike.gripRight, 0, 0.3 + 0.7 * film, state);
  }
}
