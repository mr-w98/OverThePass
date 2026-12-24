import { Euler, Quaternion, Vector3 } from 'three';
import { clamp, damp, saturate } from '../core/math';
import { RagdollJoint, RideMode, type RideState } from '../core/types';
import { type CoursePoint, ROAD } from '../road/course';
import type { Route } from '../road/route';
import { CrashObstacles } from './CrashObstacles';
import { GroundPatch } from './GroundPatch';
import type { Obstacle, ObstacleField } from './ObstacleField';
import { Ragdoll, type SeatMotion } from './Ragdoll';
import { RigidBike } from './RigidBike';
import { hurtPart } from './damage';

export enum CrashCause {
  Impact = 0,
  Lowside = 1,
  Highside = 2,
  Fall = 3,
}

export interface CrashStart {
  cause: CrashCause;
  severity: number;
  velocity: Vector3;
  normal: Vector3;
}

const SETTLE_LIMIT = 9;

export class CrashSim {
  onBreak: (obstacle: Obstacle, velocity: Vector3) => void = () => {
    return;
  };

  readonly ground: GroundPatch;
  readonly obstacles: CrashObstacles;
  private readonly bike = new RigidBike();
  private readonly rider = new Ragdoll();
  private readonly point: CoursePoint = { s: 0, d: 0 };
  private readonly euler = new Euler(0, 0, 0, 'YXZ');
  private readonly turn = new Quaternion();
  private readonly look = new Quaternion();
  private readonly spin = new Vector3();
  private readonly tankStart = new Vector3();
  private readonly tankEnd = new Vector3();
  private readonly seat: SeatMotion = {
    origin: new Vector3(),
    quaternion: this.turn,
    velocity: new Vector3(),
    spin: this.spin,
    lift: 0,
    pitch: 0,
    aside: new Vector3(),
  };
  private stall = 0;

  constructor(
    private readonly course: Route,
    private readonly field: ObstacleField,
  ) {
    this.ground = new GroundPatch(course);
    this.obstacles = new CrashObstacles(course, field);

    const shatter = (obstacle: Obstacle, velocity: Vector3): void => {
      this.field.break(obstacle);
      this.onBreak(obstacle, velocity);
    };

    this.bike.onBreak = shatter;
    this.rider.onBreak = shatter;
  }

  get energy(): number {
    return this.bike.energy + this.rider.energy;
  }

  begin(state: RideState, start: CrashStart): void {
    const { crash } = state;
    const { seat } = this;
    this.euler.set(state.pitch, state.yaw, state.lean);
    this.turn.setFromEuler(this.euler);
    this.spin.set(0, 0, state.leanRate).applyQuaternion(this.turn);
    this.spin.y += state.yawRate;

    seat.origin.copy(state.position);
    seat.velocity.copy(start.velocity);
    seat.aside.set(0, 0, 0);
    seat.lift = 0;
    seat.pitch = 0;

    const speed = start.velocity.length();
    const headOn = saturate(-start.velocity.dot(start.normal) / Math.max(speed, 0.5));

    if (start.cause === CrashCause.Impact) {
      seat.lift = clamp(0.6 + speed * 0.13 * headOn, 0.6, 3.2);
      seat.pitch = 0.35 * headOn;
      const stray = Math.sign((this.course.open ? state.lean : state.d + ROAD.laneWidth / 2) || 1) * headOn * clamp(speed * 0.16, 0.4, 2.6);
      seat.aside.copy(start.normal).multiplyScalar(0.6 * (1 - headOn));
      seat.aside.x -= Math.cos(state.yaw) * stray;
      seat.aside.z += Math.sin(state.yaw) * stray;
    } else if (start.cause === CrashCause.Highside) {
      seat.lift = clamp(1.6 + speed * 0.07, 1.8, 3.4);
      seat.aside.set(Math.cos(state.yaw), 0, -Math.sin(state.yaw)).multiplyScalar(Math.sign(state.lean || 1) * 1.6);
    } else {
      seat.lift = 0.15;
      seat.aside.set(-Math.cos(state.yaw), 0, Math.sin(state.yaw)).multiplyScalar(Math.sign(state.lean) * 0.5);
    }

    this.ground.center(state.position, state.s);
    this.obstacles.gather(state.s, state.d);
    this.bike.begin(state.position, this.turn, start.velocity, this.spin, state.steerAngle);
    this.bike.onPart = ({ part, impulse, slide }) => {
      hurtPart(state.damage, part, impulse, slide);
    };

    this.euler.set(state.pitch - 0.2, state.yaw, state.lean * 0.45);
    this.look.setFromEuler(this.euler);
    this.rider.begin(seat, this.look);

    state.mode = RideMode.Crashing;
    crash.time = 0;
    crash.severity = saturate(start.severity);
    crash.settled = false;
    crash.impact = Math.max(0.35, crash.severity);
    this.stall = 0;
    this.publish(state, 0);
  }

  shift(dx: number, dy: number, dz: number): void {
    this.ground.shift(dx, dy, dz);
    this.obstacles.shift(dx, dy, dz);
    this.bike.shift(dx, dy, dz);
    this.rider.shift(dx, dy, dz);
  }

  step(state: RideState, dt: number): void {
    const { crash } = state;
    const { bike, rider } = this;
    crash.time += dt;

    if (bike.asleep && rider.asleep) {
      this.finish(state);
      this.fadeSignals(state, dt);

      return;
    }

    const soft = 1 + 0.35 * state.offRoad;
    bike.surfaceFriction = soft;
    rider.surfaceFriction = 1 + 0.15 * state.offRoad;
    this.tankStart.set(0, 0.7, -0.5).applyQuaternion(bike.quaternion).add(crash.bike.position);
    this.tankEnd.set(0, 0.68, 0.55).applyQuaternion(bike.quaternion).add(crash.bike.position);

    bike.step(dt, this.ground, this.obstacles);
    rider.step(dt, this.ground, this.obstacles, this.tankStart, this.tankEnd);
    this.publish(state, dt);

    if (crash.time > SETTLE_LIMIT) {
      bike.asleep = true;
      rider.asleep = true;
    }

    if (bike.asleep && rider.asleep) this.finish(state);
  }

  private finish(state: RideState): void {
    state.crash.settled = true;
    state.mode = RideMode.Down;
  }

  private fadeSignals(state: RideState, dt: number): void {
    const { crash, scrape } = state;
    crash.bikeScrape = damp(crash.bikeScrape, 0, 12, dt);
    crash.riderScrape = damp(crash.riderScrape, 0, 12, dt);
    crash.impact = damp(crash.impact, 0, 8, dt);
    scrape.intensity = damp(scrape.intensity, 0, 12, dt);
    scrape.impulse = damp(scrape.impulse, 0, 10, dt);
    crash.bikeVelocity.set(0, 0, 0);
    crash.bikeSpin.set(0, 0, 0);
    state.speed = 0;
    this.runDown(state, dt);
  }

  private runDown(state: RideState, dt: number): void {
    this.stall += dt;
    state.rpm = this.stall < 0.18 ? state.rpm : damp(state.rpm, 0, this.stall < 0.8 ? 2.6 : 6, dt);
    if (state.rpm < 60) state.rpm = 0;
    state.engineLoad = damp(state.engineLoad, 0, 8, dt);
    state.clutch = 0;
    state.shifting = 0;
    state.gear = 0;
  }

  private publish(state: RideState, dt: number): void {
    const { crash, scrape } = state;
    const { bike, rider } = this;

    bike.originInto(crash.bike.position);
    crash.bike.quaternion.copy(bike.quaternion);
    crash.bikeVelocity.copy(bike.velocity);
    crash.bikeSpin.copy(bike.spin);
    crash.bikeScrape = bike.scrape;
    crash.riderScrape = rider.scrape;
    crash.impact = Math.max(crash.impact * Math.exp(-7 * dt), bike.impact, rider.impact * 0.8);
    rider.write(crash.joints);
    crash.head.position.copy(crash.joints[RagdollJoint.Head]);
    crash.head.quaternion.copy(rider.headTurn);

    scrape.intensity = bike.scrape;
    scrape.impulse = bike.impact;
    scrape.side = bike.scrapeSide;
    scrape.point.copy(bike.scrapePoint);
    scrape.normal.copy(bike.scrapeNormal);
    scrape.velocity.copy(bike.scrapeVelocity);
    scrape.hardness = 1 - 0.8 * state.offRoad;

    const pelvis = crash.joints[RagdollJoint.Pelvis];
    this.course.project(pelvis.x, pelvis.z, state.s, this.point);
    state.s = this.point.s;
    state.d = this.point.d;
    this.ground.follow(state.s);
    this.obstacles.follow(state.s, state.d);

    state.position.copy(crash.bike.position);
    state.steerAngle = bike.steer;
    state.distance += rider.groundSpeed * dt;
    state.speed = rider.groundSpeed;
    state.slide = 0;
    state.accel = 0;
    state.lateralAccel = 0;
    state.yawRate = 0;
    state.leanRate = 0;
    state.gripUse = 0;
    state.throttle = 0;
    state.brake = 0;
    state.brakeFront = 0;
    state.brakeRear = 0;
    state.abs = 0;
    state.traction = 0;
    state.tuck = 0;
    state.wobble = 0;
    state.front.impact = 0;
    state.rear.impact = 0;
    state.front.slip = 0;
    state.rear.slip = 0;

    state.offRoad = this.course.offRoad(state.s, state.d);

    const wheels = Math.hypot(bike.velocity.x, bike.velocity.z) * Math.exp(-crash.time * 0.9);
    state.frontWheelAngle += (wheels / 0.33) * dt;
    state.rearWheelAngle += (wheels / 0.32) * dt;
    this.runDown(state, dt);
  }
}
