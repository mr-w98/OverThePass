import { Euler, Quaternion, Vector3 } from 'three';
import { clamp, smoothstep, wrapAngle } from '../../../core/math';
import { RideMode, type RideState, type WeatherState } from '../../../core/types';
import type { Vehicle } from '../../../game/Vehicle';
import { copyRideState, createRideState } from '../../../physics/rideState';
import { lampUniforms } from '../../../render/lamps';
import { NightLamps } from '../../../render/NightLamps';
import { defaultRiderPose } from '../../../rider/RiderRig';
import { ACT as FALL } from './beats';
import type { Haunt } from './Haunt';
import type { Stage } from './Stage';

const UP = new Vector3(0, 1, 0);
const LAMP = new Vector3(0, 0.93, -0.62);
const DYING = 0.12;
const GLOWS = [[FALL.shove, 0.79], [0.93, 1.15], [1.33, 1.39], [1.6, 1.72], [1.96, Infinity]] as const;

const spot = new Vector3();
const lamp = new Vector3();
const turn = new Quaternion();
const spare = new Quaternion();
const euler = new Euler();

export class Wreck {
  readonly ghost: RideState = createRideState();
  chased = false;

  private readonly lamps = new NightLamps();
  private readonly pose = defaultRiderPose();
  private readonly from = new Vector3();
  private readonly held = new Quaternion();
  private readonly fallen = new Quaternion();
  private readonly offset = new Vector3();
  private rest = 0;
  private swing = 0;
  private startAlong = 0;
  private startAside = 0;

  begin(stage: Stage, vehicle: Vehicle, state: RideState): void {
    const { ghost, held, fallen } = this;
    copyRideState(state, ghost);
    ghost.mode = RideMode.Down;
    ghost.damage.headlight = Math.min(ghost.damage.headlight, 0.16);
    this.chased = false;
    const { bike } = ghost.crash;
    fallen.copy(bike.quaternion);
    this.rest = clamp(bike.position.y - stage.height(bike.position.x, bike.position.z), -0.1, 0.5);
    this.startAlong = stage.wreckAlong + 0.3;
    this.startAside = stage.wreckAside - 0.62 * stage.kicked;
    lamp.set(0, 0, -1).applyQuaternion(fallen).setY(0);
    const wanted = stage.yaw + Math.PI + 0.1;
    const now = Math.atan2(-lamp.x, -lamp.z);
    const off = wrapAngle(wanted - now);
    this.swing = Math.sign(off || 1) * clamp(Math.abs(off), 0.9, 2.1);
    held.copy(fallen).premultiply(turn.setFromAxisAngle(UP, off - this.swing));
    this.from.copy(bike.position);
    this.offset.copy(LAMP).applyQuaternion(spare.copy(held).premultiply(turn.setFromAxisAngle(UP, this.swing))).setY(0);
    vehicle.lend(ghost);
  }

  lie(stage: Stage, time: number): void {
    const { ghost, held } = this;
    const { bike } = ghost.crash;
    const pushed = smoothstep(FALL.shove, FALL.shove + 0.12, time) * 0.62 + smoothstep(FALL.shove + 0.08, FALL.lit, time) * 0.38;
    const slid = 1 - (1 - pushed) ** 1.4;
    const shake = Math.sin(time * 61) * 0.02 * smoothstep(FALL.shove, FALL.shove + 0.02, time) * (1 - smoothstep(FALL.shove + 0.1, FALL.lit, time));
    const along = this.startAlong + (stage.wreckAlong - this.startAlong) * slid;
    const aside = this.startAside + (stage.wreckAside - this.startAside) * slid;
    stage.at(along, aside, 0, bike.position).addScaledVector(this.offset, -slid);
    bike.position.y = stage.height(bike.position.x, bike.position.z) + this.rest;
    bike.quaternion.copy(held).premultiply(turn.setFromAxisAngle(UP, this.swing * slid));
    bike.quaternion.multiply(spare.setFromEuler(euler.set(shake, 0, shake * 1.4)));
    ghost.damage.headlight = GLOWS.some(([from, to]) => time >= from && time < to) ? 0.16 : 1;
  }

  pass(stage: Stage, haunt: Haunt, time: number): void {
    const { ghost } = this;
    const along = haunt.preyAt(time);
    const speed = (haunt.preyAt(time + 0.05) - along) / 0.05;
    const startled = smoothstep(FALL.strike - 0.12, FALL.strike + 0.05, time);
    this.chased = true;
    ghost.mode = RideMode.Riding;
    ghost.damage.headlight = 0;
    const lane = stage.laneAt(along) - stage.d;
    stage.at(along, lane, 0, ghost.position);
    ghost.s = stage.s + along;
    ghost.d = lane + stage.d;
    ghost.yaw = stage.yawAt(along);
    ghost.pitch = Math.asin(clamp(stage.slopeAt(along, spot).y, -0.2, 0.2)) - 0.03 * startled;
    ghost.lean = 0;
    ghost.speed = speed;
    ghost.accel = -4 * startled;
    ghost.brake = 0.8 * startled;
    ghost.brakeFront = ghost.brake;
    ghost.throttle = 0.35 * (1 - startled);
    ghost.rpm = 4300;
    ghost.forkTravel = 0.02 + 0.05 * startled;
    ghost.frontWheelAngle = -along / 0.329;
    ghost.rearWheelAngle = -along / 0.321;
    ghost.steerAngle = 0;
    ghost.scrape.intensity = 0;
    ghost.wobble = 0;
  }

  show(vehicle: Vehicle, weather: WeatherState, dt: number): void {
    const { ghost, lamps } = this;
    vehicle.rider.showHead = this.chased;
    vehicle.update(ghost, weather, this.pose, 0);
    vehicle.rider.root.visible = this.chased;
    vehicle.bike.root.updateMatrixWorld(true);
    lamps.aim(ghost, vehicle, dt);
    if (!this.chased) lampUniforms.uTail.value.w *= DYING;
  }

  lampAt(vehicle: Vehicle, out: Vector3): Vector3 {
    return out.copy(vehicle.bike.headlight.position);
  }

  shift(by: Vector3): void {
    this.from.add(by);
    this.ghost.crash.bike.position.add(by);
    this.ghost.position.add(by);
  }
}
