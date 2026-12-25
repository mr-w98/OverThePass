import { Euler, type PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { type ControlInput, RagdollJoint, RideMode, type RideState, type RiderPose, type Shiftable } from '../core/types';
import { clamp, damp, lerp, saturate, smoothstep, wrapAngle } from '../core/math';
import { RIDER } from '../bike/dimensions';
import type { BikeHull } from '../bike/bikeHull';
import { felt } from '../chase/feel/felt';
import { ROAD } from '../road/course';
import type { Route } from '../road/route';
import { CrashEye, type Wreck } from './CrashEye';
import { LENS, cornerReach } from './lens';

const DEGREE = Math.PI / 180;
const SIDEWAYS = new Vector3(1, 0, 0);
const HEAD_REST = new Vector3(0, 1.475, 0.245);
const LOOK_SPEED = 2.6;
const LOOK_SIDE = 60 * DEGREE;
const LOOK_UP = 26 * DEGREE;
const LOOK_DOWN = 34 * DEGREE;
const WHIRL_LIMIT = 6;
const SETTLE_WHIRL = 1.9;
const CLOSER_LOOK = 0.45;
const REST_ROLL = 0.42;
const LANE = -ROAD.laneWidth / 2;
const CROUCH_DROP = 0.082;
const CROUCH_REACH = 0.09;
const CROUCH_LIFT = 1.5 * DEGREE;
const SURGE_VIEW = 9;
const DRAG_LIFT = 0.02;
const DRAG_ROLL = 0.028;
const DRAG_DROP = 0.045;

class Spring {
  value = 0;
  velocity = 0;

  constructor(private readonly frequency: number, private readonly damping: number) {}

  update(target: number, dt: number): number {
    const omega = this.frequency * Math.PI * 2;
    const steps = Math.max(1, Math.ceil(dt / 0.008));
    const h = dt / steps;

    for (let i = 0; i < steps; i++) {
      this.velocity += (omega * omega * (target - this.value) - 2 * this.damping * omega * this.velocity) * h;
      this.value += this.velocity * h;
    }

    return this.value;
  }

  reset(value = 0): void {
    this.value = value;
    this.velocity = 0;
  }
}

export class RiderCamera implements Shiftable {
  motion = 1;
  fieldOfView = 72;
  basePitch = 13.6;

  readonly pose: RiderPose = {
    shoulderLeft: new Vector3(),
    shoulderRight: new Vector3(),
    throttle: 0,
    brake: 0,
    clutch: 0,
    grip: 0.4,
  };

  private readonly lift = new Spring(2.1, 0.72);
  private readonly surge = new Spring(1.5, 0.82);
  private readonly sway = new Spring(1.7, 0.85);
  private readonly nod = new Spring(1.35, 0.9);
  private readonly balance = new Spring(1.15, 0.78);
  private readonly brace = new Spring(2.6, 0.62);
  private headLean = 0;
  private headRise = 0;
  private lastSteer = 0;
  private gaze = 0;
  private roll = 0;
  private pitch = 0;
  private tuck = 0;
  private groundY = 0;
  private ready = false;
  private crashed = 0;
  private daze = 0;
  private rush = 0;
  private rattle = 0;
  private clock = 0;
  private readonly crashPosition = new Vector3();
  private readonly crashTurn = new Quaternion();
  private readonly crashGaze = new Quaternion();
  private readonly restTurn = new Quaternion();
  private readonly bend = new Quaternion();
  private readonly lastChest = new Vector3();
  private readonly eye = new Vector3();
  private readonly entry = new Vector3();
  private readonly focus = new Vector3();
  private readonly sight: CrashEye;
  private resting = 0;
  private restRoll = REST_ROLL;
  private glanced = false;
  private lookWait = 0;
  private whirl = 0;
  private neck = 0;
  private lookYaw = 0;
  private lookPitch = 0;
  private headYaw = 0;
  private headPitch = 0;
  private lookHeld = false;
  private lookIdle = 0;

  private readonly offset = new Vector3();
  private readonly jolted = new Vector3();
  private readonly turn = new Quaternion();
  private readonly euler = new Euler(0, 0, 0, 'YXZ');

  constructor(
    private readonly course: Route,
    wreck: Wreck,
    hull: () => BikeHull,
  ) {
    this.sight = new CrashEye(wreck, hull);
  }

  reset(): void {
    this.ready = false;
    this.lift.reset();
    this.surge.reset();
    this.sway.reset();
    this.nod.reset();
    this.balance.reset();
    this.brace.reset();
    this.headLean = 0;
    this.headRise = 0;
    this.lastSteer = 0;
    this.gaze = 0;
    this.roll = 0;
    this.tuck = 0;
    this.crashed = 0;
    this.daze = 0;
    this.rattle = 0;
    this.lookYaw = 0;
    this.lookPitch = 0;
    this.headYaw = 0;
    this.headPitch = 0;
    this.lookHeld = false;
  }

  turnHead(dx: number, dy: number): void {
    this.lookHeld = true;
    this.lookIdle = 0;
    this.lookYaw = clamp(this.lookYaw - dx * LOOK_SPEED, -LOOK_SIDE, LOOK_SIDE);
    const aside = Math.abs(this.lookYaw) / LOOK_SIDE;
    this.lookPitch = clamp(this.lookPitch - dy * LOOK_SPEED * 0.7, -LOOK_DOWN * (1 - 0.7 * aside), LOOK_UP);
  }

  releaseHead(): void {
    this.lookHeld = false;
  }

  private glanceAround(state: RideState, dt: number): void {
    if (!this.lookHeld) {
      this.lookIdle += dt;
      const patience = state.speed < 0.5 ? 1.6 : 0.25;
      const back = this.lookIdle > patience ? smoothstep(patience, patience + 0.9, this.lookIdle) * 3.4 : 0;
      this.lookYaw = damp(this.lookYaw, 0, back, dt);
      this.lookPitch = damp(this.lookPitch, 0, back, dt);
    }

    this.headYaw = damp(this.headYaw, this.lookYaw, 11, dt);
    this.headPitch = damp(this.headPitch, this.lookPitch, 11, dt);
  }

  shift(dx: number, _dy: number, dz: number): void {
    for (const point of [this.crashPosition, this.lastChest]) {
      point.x += dx;
      point.z += dz;
    }

    this.sight.shift(dx, dz);
  }

  get dazeAmount(): number {
    return this.daze;
  }

  private gazeTarget(state: RideState): number {
    const moving = smoothstep(2.5, 8, state.speed);
    const ownPath = state.yawRate * 0.8;

    const lane = this.course.laneAt?.(state.s, state.d) ?? LANE;
    const aside = lane === LANE ? state.d : state.d - lane;
    const askew = lane === LANE ? state.headingError : wrapAngle(state.yaw - this.course.yawAhead(state, 0));
    const along = this.course.open ? 0 : smoothstep(5.2, 3.7, Math.abs(aside)) * smoothstep(0.62, 0.25, Math.abs(askew));
    const lead = 0.95;
    const reach = state.speed * lead + 1.5;
    const roadAhead = wrapAngle(this.course.yawAhead(state, reach) - state.yaw);
    const further = wrapAngle(this.course.yawAhead(state, reach + state.speed * 0.6) - state.yaw);
    const exit = (roadAhead * 0.65 + further * 0.35) * 0.95;

    const intent = lerp(ownPath * 1.5, exit + ownPath * 0.55, along);

    return clamp(intent * moving, -34 * DEGREE, 34 * DEGREE);
  }

  update(camera: PerspectiveCamera, state: RideState, input: ControlInput, dt: number): void {
    if (state.mode !== RideMode.Riding) {
      this.updateCrash(camera, state, dt);

      return;
    }

    this.crashed = 0;
    this.daze = dt > 0 ? damp(this.daze, 0, 1.4, dt) : this.daze;
    this.ride(camera, state, input, dt);
    this.crashPosition.copy(camera.position);
    this.crashTurn.copy(camera.quaternion);
  }

  private updateCrash(camera: PerspectiveCamera, state: RideState, dt: number): void {
    const { crash } = state;
    const { head } = crash;
    const first = this.crashed === 0;

    if (first) {
      this.crashGaze.copy(this.crashTurn);
      this.entry.copy(RIDER.eye).sub(HEAD_REST).applyQuaternion(crash.bike.quaternion);
      this.resting = 0;
      this.whirl = 0;
      this.neck = 0;
      this.lookWait = 0;
      this.glanced = false;
      this.sight.begin(this.entry, this.crashPosition);
    }

    this.crashed += Math.max(dt, 1e-4);
    const calm = state.mode === RideMode.Down || crash.joints[RagdollJoint.Chest].distanceTo(this.lastChest) < 0.35 * Math.max(dt, 1e-4);
    this.lastChest.copy(crash.joints[RagdollJoint.Chest]);
    this.resting = calm ? this.resting + dt : Math.max(0, this.resting - dt * 2);

    camera.fov = this.fieldOfView + 6 * smoothstep(0, 0.4, this.crashed) * (1 - smoothstep(0.25, 1.5, this.resting));
    this.sight.survey(crash, cornerReach(LENS.close, camera.fov, camera.aspect));

    if (dt > 0) {
      this.turnFallen(crash, dt);
      this.daze = Math.max(damp(this.daze, 0, 1.9, dt), saturate(crash.severity * 1.3 - 0.35) * 0.5 * smoothstep(0.9, 0.05, this.crashed));
    }

    this.offset.set(0, 0.07, -0.15).applyQuaternion(this.crashGaze);
    this.eye.copy(this.entry).lerp(this.offset, smoothstep(0, 0.3, this.crashed)).add(head.position);
    this.focus.copy(head.position).sub(crash.joints[RagdollJoint.Neck]).setLength(0.05);
    this.eye.add(this.focus);
    this.sight.place(this.eye, first ? 1 : dt, this.crashPosition);

    camera.position.copy(this.crashPosition);
    camera.quaternion.copy(this.crashGaze);
  }

  private turnFallen(crash: RideState['crash'], dt: number): void {
    const { sight } = this;
    this.gazeFree(crash.head.quaternion);
    this.neck = damp(this.neck, sight.brace(this.turn) * smoothstep(0.25, 0.9, this.crashed), 5, dt);
    this.turn.multiply(this.bend.setFromAxisAngle(SIDEWAYS, this.neck));
    this.lookWait -= dt;

    if (this.resting < 0.12) {
      this.glanced = false;
      sight.lookAgain();
    } else if (this.lookWait <= 0 && sight.consider(this.crashPosition, crash.head.quaternion, lerp(0.12, 0.7, smoothstep(0.4, 1.1, this.resting)))) {
      if (!this.glanced) this.restRoll = this.sideRoll();
      this.glanced = true;
      this.lookWait = CLOSER_LOOK;
      sight.lookAgain();
    }

    const settled = this.glanced ? smoothstep(0.25, 1.5, this.resting) : 0;

    if (settled > 0) {
      this.euler.set(sight.glance.pitch, sight.glance.yaw, this.restRoll, 'YXZ');
      this.restTurn.setFromEuler(this.euler);
      this.turn.slerp(this.restTurn, settled);
    }

    const follow = lerp(4 + 12 * smoothstep(0, 0.35, this.crashed), 2.2, settled);
    const angle = this.crashGaze.angleTo(this.turn);
    this.whirl = damp(this.whirl, Math.min(angle * follow, lerp(WHIRL_LIMIT, SETTLE_WHIRL, settled)), 16, dt);
    this.crashGaze.rotateTowards(this.turn, Math.min(angle, this.whirl * dt));
  }

  private sideRoll(): number {
    this.euler.setFromQuaternion(this.crashGaze, 'YXZ');
    const tilt = Math.abs(this.euler.z) < 0.08 ? 1 : Math.sign(this.euler.z);

    return tilt * REST_ROLL * lerp(0.6, 1, this.motion);
  }

  private gazeFree(head: Quaternion): void {
    this.euler.setFromQuaternion(head, 'YXZ');
    const strength = lerp(0.45, 1, this.motion);
    this.euler.z *= strength;
    this.turn.setFromEuler(this.euler);
  }

  get fallen(): boolean {
    return this.crashed > 0;
  }

  private ride(camera: PerspectiveCamera, state: RideState, input: ControlInput, dt: number): void {
    const strength = this.motion;
    const fresh = !this.ready;

    if (fresh) {
      this.ready = true;
      this.groundY = state.position.y;
      this.headLean = state.lean;
      this.lastSteer = state.steerAngle;
      this.pitch = -this.basePitch * DEGREE + state.pitch * 0.72;
    }

    if (dt > 0) {
      const target = this.gazeTarget(state);
      const opening = Math.abs(target) > Math.abs(this.gaze) ? 3.4 : 2.3;
      this.gaze = damp(this.gaze, target, opening, dt);
      this.roll = damp(this.roll, state.lean * lerp(0.2, 0.46, strength), 7, dt);
      this.tuck = damp(this.tuck, smoothstep(14, 30, state.speed) * 0.55 + state.throttle * 0.2 * smoothstep(3, 10, state.speed) + state.tuck * 2.1, 3.2, dt);
      this.rush = damp(this.rush, smoothstep(16, 44, state.speed), 1.6, dt);
      this.rattle = damp(this.rattle, state.wobble + state.scrape.intensity * 0.6, 14, dt);
      this.clock += dt;
      this.glanceAround(state, dt);

      const heave = -(state.forkTravel * 0.42 + state.shockTravel * 0.58);
      const kick = (state.front.impact * 0.35 + state.rear.impact * 0.65) * 0.02;
      this.lift.update(heave * 0.75 - kick, dt);
      const braking = Math.max(0, -state.accel);
      this.surge.update(clamp(-state.accel * 0.0112, -0.045, 0.095), dt);
      this.sway.update(clamp(state.lateralAccel * 0.0035, -0.03, 0.03), dt);
      this.nod.update(clamp(-state.accel * 0.0042 + braking * 0.0026, -0.02, 0.052) + (state.rear.impact - state.front.impact) * 0.007, dt);
      this.settleBody(state, dt);
      this.groundY = damp(this.groundY, state.position.y, 26, dt);
    }

    const lean = lerp(state.lean, this.headLean, 0.72 * strength) * 0.9;
    const glance = smoothstep(4, 0.4, state.speed);
    const eyeZ = RIDER.eye.z - this.surge.value * strength - this.tuck * 0.05 - felt.crouch * CROUCH_REACH;
    const eyeY = RIDER.eye.y + this.lift.value * strength - this.tuck * 0.035 - Math.max(0, this.surge.value) * 0.22 * strength - felt.crouch * CROUCH_DROP - felt.squat * DRAG_DROP + felt.heave * 0.0035 * strength;

    this.offset.set((this.sway.value + this.balance.value) * strength + Math.sin(this.gaze) * -0.03, eyeY, eyeZ);
    this.euler.set(state.pitch - this.headRise * strength, state.yaw, lean);
    this.turn.setFromEuler(this.euler);
    this.offset.applyQuaternion(this.turn);

    const shake = this.rattle * strength;
    this.offset.x += (Math.sin(this.clock * 47) * 0.6 + Math.sin(this.clock * 71 + 1.3) * 0.4) * shake * 0.012;
    this.offset.y += (Math.sin(this.clock * 59 + 0.7) * 0.6 + Math.sin(this.clock * 83) * 0.4) * shake * 0.01;
    this.offset.add(this.jolted.copy(felt.shift).applyQuaternion(this.turn));

    camera.position.set(state.position.x + this.offset.x, lerp(state.position.y, this.groundY, 0.6) + this.offset.y, state.position.z + this.offset.z);

    const slopeAhead = Math.atan(this.course.gradeAhead(state, 8 + state.speed * 1.1));
    const slope = lerp(state.pitch, slopeAhead, 0.45) * 0.86;
    const cornering = Math.min(1, Math.abs(this.gaze) / (28 * DEGREE));
    const pitchTarget = -this.basePitch * DEGREE + slope - glance * 3.2 * DEGREE + cornering * 0.6 * DEGREE + this.tuck * 0.9 * DEGREE;
    if (fresh) this.pitch = pitchTarget;
    else if (dt > 0) this.pitch = damp(this.pitch, pitchTarget, 3.6, dt);

    const gazeRoll = Math.sin(this.gaze) * Math.sin(state.pitch) * 0.5;
    this.euler.set(
      this.pitch - this.nod.value * strength + this.headPitch + felt.turn.x + felt.hum.x + felt.crouch * CROUCH_LIFT + felt.squat * DRAG_LIFT * strength,
      state.yaw + this.gaze + this.headYaw + felt.turn.y + felt.hum.y + felt.glance,
      this.roll + gazeRoll + Math.sin(this.clock * 38) * shake * 0.006 + felt.turn.z + felt.hum.z + felt.climber * felt.squat * DRAG_ROLL * strength,
    );
    camera.quaternion.setFromEuler(this.euler);
    camera.fov = this.fieldOfView + this.rush * 3.5 * strength + felt.surge * SURGE_VIEW;

    this.updatePose(state, input);
  }

  private settleBody(state: RideState, dt: number): void {
    const moving = smoothstep(0.6, 5, state.speed);
    const steering = clamp((state.steerAngle - this.lastSteer) / Math.max(dt, 1 / 240), -1.5, 1.5);
    const tilt = state.lean - this.headLean;
    this.lastSteer = state.steerAngle;
    this.headLean = damp(this.headLean, state.lean, lerp(16, 7.5, moving), dt);
    this.headRise = damp(this.headRise, clamp(state.pitch - this.pitch - this.basePitch * DEGREE, -0.09, 0.09) * 0.5 * moving, 5, dt);
    this.balance.update(clamp(-tilt * 0.34 - steering * 0.006, -0.028, 0.028) * moving, dt);
    this.brace.update(clamp((state.front.load - 1) * 0.02 + state.front.impact * 0.018, -0.02, 0.034) * moving, dt);
  }

  private updatePose(state: RideState, input: ControlInput): void {
    const twist = this.gaze * 0.22 + state.steerAngle * 0.25 - this.balance.value * 1.6;
    const forward = this.surge.value * 0.66 + this.tuck * 0.045 + this.brace.value * 0.5;
    const drop = this.lift.value * 0.55 - this.tuck * 0.02 - Math.max(0, this.surge.value) * 0.24 - this.brace.value * 0.4;
    const lateral = this.sway.value * 0.5 + this.balance.value * 0.7;
    const sin = Math.sin(twist);
    const cos = Math.cos(twist);

    const place = (target: Vector3, side: number): void => {
      const x = RIDER.shoulder.x * side;
      target.set(x * cos + lateral, RIDER.shoulder.y + drop + side * (state.lean * 0.012 + this.balance.value * 0.35), RIDER.shoulder.z - forward - x * sin);
    };

    place(this.pose.shoulderLeft, -1);
    place(this.pose.shoulderRight, 1);
    this.pose.throttle = state.throttle;
    this.pose.brake = saturate(Math.max(state.brake, input.brake * 0.6));
    this.pose.clutch = state.clutch;
    this.pose.grip = 0.4 + 0.4 * saturate(Math.abs(state.accel) / 6);
  }

  get gazeAngle(): number {
    return this.gaze;
  }
}
