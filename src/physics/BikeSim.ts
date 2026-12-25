import { Vector3 } from 'three';
import { BIKE } from '../bike/dimensions';
import { clamp, damp, lerp, saturate, smoothstep, wrapAngle } from '../core/math';
import { Handling } from '../core/settings';
import { RideMode, SurfaceKind, type ControlInput, type RideState, type WeatherState, type WheelContact } from '../core/types';
import { type CoursePoint, ROAD } from '../road/course';
import type { RidePose, Route, SurfaceMap } from '../road/route';
import { CrashCause, CrashSim } from './CrashSim';
import { Drivetrain } from './Drivetrain';
import { type Obstacle, ObstacleField } from './ObstacleField';
import { RidingContacts } from './RidingContacts';
import { SuspensionStrut } from './Suspension';
import { hurtFront } from './damage';
import { HANDLING, type HandlingProfile } from './handling';
import { copyDamage, createDamage, createRideState } from './rideState';

const GRAVITY = 9.81;
const DEGREE = Math.PI / 180;
const FRONT_SHARE = 0.48;
const REAR_SHARE = 1 - FRONT_SHARE;
const TRANSFER = BIKE.comHeight / BIKE.wheelbase;
const HALF_BASE = BIKE.wheelbase / 2;
const BRAKE_DECEL = 11.2;
const REAR_BRAKE_DECEL = 6.6;
const AIR_DRAG = 0.34;
const ROLL_ARM = 0.85;
const ROLL_AXIS_HEIGHT = 0.24;
const ROLL_INERTIA = 150;
const JOLT_FADE = 11;
const STEADY_AFTER_HIT = 0.9;
const PADDLE_SPEED = 1.1;
const LATERAL_FOLLOWS_LOAD = 0.65;
const ROLL_BACK_LIMIT = 2.6;
const REHEARSAL_STEPS = 240;
const FOOTPRINT = 0.17;
const LANE = -1.6;
const WASH = 0.028;
const SHOCK_FADE = 11;
const SAG_LOAD = 2600;
const SAG_LIFT = 1500;
const SAG_FADE = 9;
const SPIN_HOLD = 11;

export interface Knock {
  slow: number;
  push: number;
  twist: number;
  wobble: number;
  sag?: number;
  spin?: number;
}

const settleSlip = (use: number): number => {
  if (use <= 1) return 1;

  return (0.92 + 0.08 * Math.exp(-(use - 1) * 5)) / use;
};

const remaining = (margin: number, grip: number, lateral: number): number => {
  const total = margin * grip;

  return Math.sqrt(Math.max((total * 0.12) ** 2, total * total - lateral * lateral));
};

const finite = (value: number): number => (Number.isFinite(value) ? value : 0);

class WheelRise {
  press = 1;

  private last = 0;
  private rate = 0;
  private heave = 0;
  private fresh = true;

  reset(): void {
    this.press = 1;
    this.rate = 0;
    this.heave = 0;
    this.fresh = true;
  }

  shift(dy: number): void {
    this.last += dy;
  }

  follow(height: number, dt: number): void {
    if (this.fresh) {
      this.last = height;
      this.fresh = false;
    }

    const before = this.rate;
    this.rate = damp(this.rate, clamp((height - this.last) / dt, -16, 16), 24, dt);
    this.heave = damp(this.heave, clamp((this.rate - before) / dt, -40, 40), 11, dt);
    this.press = clamp(1 + this.heave / GRAVITY, 0, 2.4);
    this.last = height;
  }
}

export class BikeSim {
  readonly state: RideState = createRideState();
  readonly obstacles = new ObstacleField();
  readonly crash: CrashSim;
  handling = Handling.Standard;
  immune = false;

  private readonly contacts: RidingContacts;
  private readonly drivetrain = new Drivetrain();
  private readonly fork = new SuspensionStrut(122, 17500, 840, 1350, 0.1, 0.05);
  private readonly shock = new SuspensionStrut(150, 25500, 1120, 1850, 0.085, 0.045);
  private readonly point: CoursePoint = { s: 0, d: 0 };
  private readonly frontPoint: CoursePoint = { s: 0, d: 0 };
  private readonly rearPoint: CoursePoint = { s: 0, d: 0 };
  private readonly before = new Vector3();
  private readonly away = new Vector3();

  private bar = 0;
  private wheelSpin = 0;
  private frontLock = 0;
  private rearLock = 0;
  private surge = 0;
  private feltGrip = 0.8;
  private steadyWind = 0;
  private oversteer = 0;
  private camber = 0;
  private leanAccel = 0;
  private trail = 0;
  private wobblePhase = 0;
  private groundRate = 0;
  private lastGround = 0;
  private verticalSpeed = 0;
  private gap = 0;
  private frontGap = 0;
  private rearGap = 0;
  private pitchRate = 0;
  private lastSlope = 0;
  private readonly frontRise = new WheelRise();
  private readonly rearRise = new WheelRise();
  private landing = 0;
  private frontThud = 0;
  private rearThud = 0;
  private secondPress = 0;
  private pressed = true;
  private paddling = false;
  private jolt = 0;
  private sinceHit = 9;
  private brunt = 0;
  private sag = 0;

  constructor(
    private readonly course: Route,
    private readonly roadMap: SurfaceMap,
  ) {
    this.contacts = new RidingContacts(course, this.obstacles);
    this.crash = new CrashSim(course, this.obstacles);
    this.reset(this.home());
  }

  private home(): RidePose {
    return { s: ROAD.start, d: -ROAD.laneWidth / 2, yaw: this.course.frameAt(ROAD.start).yaw };
  }

  set onBreak(listener: (obstacle: Obstacle, velocity: Vector3) => void) {
    this.contacts.onBreak = listener;
    this.crash.onBreak = listener;
  }

  repair(): void {
    copyDamage(createDamage(), this.state.damage);
  }

  shift(dx: number, dy: number, dz: number): void {
    this.lastGround += dy;
    this.frontRise.shift(dy);
    this.rearRise.shift(dy);
    this.contacts.shift(dx, dy, dz);
    this.crash.shift(dx, dy, dz);
  }

  reset({ s, d, yaw }: Readonly<RidePose>): void {
    const state = this.state;
    const { time, distance, position, front, rear, scrape, damage, crash } = state;
    Object.assign(state, { ...createRideState(), position, front, rear, scrape, damage, crash });
    state.time = time;
    state.distance = distance;
    scrape.intensity = 0;
    scrape.impulse = 0;

    this.course.toWorld(s, d, position);
    state.yaw = yaw;
    state.s = s;
    state.d = d;

    this.drivetrain.reset();
    this.fork.reset();
    this.shock.reset();
    this.contacts.reset();
    this.bar = 0;
    this.wheelSpin = 0;
    this.frontLock = 0;
    this.rearLock = 0;
    this.surge = 0;
    this.feltGrip = 0.8;
    this.steadyWind = 0;
    this.oversteer = 0;
    this.leanAccel = 0;
    this.trail = 0;
    this.gap = 0;
    this.frontGap = 0;
    this.rearGap = 0;
    this.pitchRate = 0;
    this.lastSlope = 0;
    this.frontRise.reset();
    this.rearRise.reset();
    this.landing = 0;
    this.frontThud = 0;
    this.rearThud = 0;
    this.groundRate = 0;
    this.verticalSpeed = 0;
    this.secondPress = 0;
    this.pressed = true;
    this.paddling = false;
    this.jolt = 0;
    this.sinceHit = 9;
    this.brunt = 0;
    this.sag = 0;

    this.locate();
    this.sampleSurface(0.5);
    this.lastGround = position.y;
    this.settleOnGround(1 / 240);
    this.groundRate = 0;
    this.verticalSpeed = 0;
    front.impact = 0;
    rear.impact = 0;
  }

  rehearse(): void {
    this.reset(this.home());
    this.state.speed = 14;
    this.worldVelocity(this.before);
    this.away.set(0, 0, 0).addScaledVector(this.before, -1).normalize();
    this.fall(CrashCause.Impact, 0.5);

    for (let i = 0; i < REHEARSAL_STEPS; i++) {
      this.crash.step(this.state, 1 / 240);
    }

    this.repair();
    this.reset(this.home());
  }

  startEngine(): void {
    this.drivetrain.crank();
    this.state.rpm = this.drivetrain.rpm;
  }

  knock({ slow, push, twist, wobble, sag = 0, spin = 0 }: Readonly<Knock>): void {
    const { state } = this;
    if (state.mode !== RideMode.Riding || this.immune) return;

    this.brunt -= Math.log(1 - clamp(slow, 0, 0.9));
    state.slide += push;
    state.leanRate += twist;
    state.wobble = Math.max(state.wobble, saturate(wobble));
    if (sag > this.sag) this.sag = sag;
    if (spin > 0) this.wheelSpin += spin * SPIN_HOLD;
  }

  private absorb(dt: number): void {
    const felt = this.brunt * (1 - Math.exp(-SHOCK_FADE * dt));
    this.brunt = this.brunt > 1e-4 ? this.brunt - felt : 0;
    this.state.speed *= Math.exp(-felt);
  }

  step(dt: number, input: ControlInput, weather: WeatherState): void {
    const state = this.state;
    state.time += dt;

    if (state.mode !== RideMode.Riding) {
      this.crash.step(state, dt);

      return;
    }

    const profile = HANDLING[this.handling];
    const throttle = saturate(finite(input.throttle));
    const brake = saturate(finite(input.brake));
    const rearBrake = saturate(finite(input.rearBrake));
    const steer = clamp(finite(input.steer), -1, 1);
    const anyBrake = Math.max(brake, rearBrake * 0.8);

    state.throttle = damp(state.throttle, throttle * (1 - 0.92 * smoothstep(0.02, 0.2, anyBrake)), 18, dt);
    state.brake = damp(state.brake, brake, 22, dt);
    state.tuck = damp(state.tuck, saturate(finite(input.tuck)) * smoothstep(3, 9, state.speed), 5, dt);

    this.fadeSignals(dt, profile);
    const airflow = this.stepLean(dt, steer, weather, profile);
    this.stepTyres(dt, airflow, rearBrake, profile);
    this.paddle(dt, brake, throttle);
    if (this.brunt > 0) this.absorb(dt);
    if (this.sag > 0) this.sag = this.sag > 1e-3 ? this.sag * Math.exp(-SAG_FADE * dt) : 0;
    this.move(dt);
    this.locate();
    this.sampleSurface(weather.film);
    this.settleOnGround(dt);

    if (!this.immune && (this.collide(dt, profile) || this.loseBalance(profile))) return;

    state.gear = this.drivetrain.gear;
    state.rpm = this.drivetrain.rpm;
    state.clutch = this.drivetrain.clutch;
    state.shifting = this.drivetrain.shifting;
    state.engineLoad = this.drivetrain.load;
  }

  private fadeSignals(dt: number, profile: HandlingProfile): void {
    const { scrape, damage } = this.state;
    scrape.intensity = damp(scrape.intensity, 0, 16, dt);
    scrape.impulse = damp(scrape.impulse, 0, 9, dt);

    const loose = damage.fork * 0.13 * smoothstep(20, 34, this.state.speed);
    this.state.wobble = Math.max(loose, damp(this.state.wobble, 0, 1.9 * profile.settle, dt));
    this.wobblePhase += Math.PI * 2 * 6.6 * dt;
    if (this.wobblePhase > 1e4) this.wobblePhase -= 1e4;

    this.contacts.yawKick = damp(this.contacts.yawKick, 0, this.contacts.outcome.touching ? 8 : 26, dt);
  }

  private leanBlend(): number {
    return smoothstep(1.8, 6, this.state.speed);
  }

  private tyreGrip(contact: WheelContact, profile: HandlingProfile): number {
    const { surface } = contact;
    const paved = surface.kind === SurfaceKind.Asphalt ? 1 - surface.gravel * 0.6 : 0.35;

    return surface.grip * (1 + (profile.tyre - 1) * paved);
  }

  private neededLean(speed: number): number {
    const { s, d, headingError } = this.state;
    const near = this.bendAt(s + speed * 0.28 + 2);
    const far = this.bendAt(s + speed * 0.75 + 4);
    const kappa = near * 0.6 + far * 0.4;
    const stray = clamp(-(d - (this.course.laneAt?.(s, d) ?? LANE)) * 0.0012 - headingError * 0.012, -0.004, 0.004);

    return Math.atan((speed * speed * (kappa + stray)) / GRAVITY);
  }

  private bendAt(at: number): number {
    const { s, d } = this.state;

    return this.course.bendAt?.(s, d, at) ?? this.course.frameAt(at).kappa;
  }

  private stepLean(dt: number, steer: number, weather: WeatherState, profile: HandlingProfile): number {
    const state = this.state;
    const speed = Math.max(0, state.speed);
    const blend = this.leanBlend();

    const barLimit = lerp(34, 4, smoothstep(0.5, 10, speed)) * DEGREE;
    this.bar = damp(this.bar, steer * barLimit, 8, dt);

    const grip = Math.min(this.tyreGrip(state.front, profile), this.tyreGrip(state.rear, profile));
    const braking = Math.min(0.92, (Math.abs(this.surge) / (GRAVITY * grip)) * profile.brakeShare);
    const spare = grip * Math.sqrt(1 - braking * braking);
    this.feltGrip = damp(this.feltGrip, spare, spare < this.feltGrip ? 4 : 3, dt);
    const gripLean = Math.atan(this.feltGrip * 0.94 + Math.abs(this.camber) * 0.5);
    const turnLean = Math.atan((speed * speed) / (GRAVITY * 3.6));
    const limit = Math.min(profile.maxLean, gripLean, turnLean);

    const lowRate = (speed * Math.tan(this.bar)) / BIKE.wheelbase;
    const lowLean = Math.atan((speed * lowRate) / GRAVITY);
    const shaped = steer * (1 - profile.fine * (1 - Math.abs(steer)));
    let target = lerp(lowLean, shaped * limit, blend);

    if (profile.assist > 0 && speed > 6 && Math.abs(steer) > 0.05 && state.offRoad < 0.5) {
      const needed = this.neededLean(speed);

      if (needed * steer > 0) {
        const help = needed * profile.assist * smoothstep(0.05, 0.35, Math.abs(steer));
        target = clamp(target + help, -limit, limit);
      }
    }

    const pull = state.damage.barBend * 0.55 * smoothstep(4, 12, speed);
    target = clamp(target + pull, -limit - 0.06, limit + 0.06);

    const opposing = saturate((-steer * Math.sign(state.lean) * Math.abs(state.lean)) / (8 * DEGREE));
    const holding = saturate(Math.abs(steer) * 2.6);
    const calm = lerp(4.1, 8.1, holding);
    const pace = lerp(1.12, 1, smoothstep(4, 12, speed)) * lerp(1, 0.8, smoothstep(20, 42, speed));
    const frequency = lerp(calm, 8.6, opposing) * pace * profile.response * (1 + 0.06 * state.tuck);

    const sin = Math.sin(state.yaw);
    const cos = Math.cos(state.yaw);
    const windLeft = -weather.wind.x * cos + weather.wind.z * sin;
    const windAhead = -weather.wind.x * sin - weather.wind.z * cos;
    this.steadyWind = damp(this.steadyWind, windLeft, 0.7, dt);
    const headwind = speed - windAhead;
    const airspeed = Math.min(26, Math.hypot(headwind, windLeft));
    const shove = 0.5 * 1.2 * 0.72 * (windLeft - this.steadyWind * 0.85) * airspeed * smoothstep(1, 5, speed);
    const windRoll = (shove * 0.92 * profile.wind * (1 - 0.4 * state.tuck)) / ROLL_INERTIA;

    const demand = frequency * frequency * (target - state.lean) - 1.86 * frequency * state.leanRate;
    const limitAccel = lerp(12.5, 17, opposing) * profile.response;
    const shake = Math.sin(this.wobblePhase * 0.5) * state.wobble * 5.5 * blend;
    this.leanAccel = clamp(demand, -limitAccel, limitAccel) + windRoll + shake;

    const unsupported = Math.tan(clamp(state.lean, -1.2, 1.2)) * GRAVITY - (state.lateralAccel - this.camber * GRAVITY);
    if (state.gripUse > 1 && speed > 5) this.leanAccel += clamp(unsupported, -6, 6) * profile.fall;

    const airborne = smoothstep(0.02, 0.1, this.gap);
    this.leanAccel *= 1 - airborne;

    const fastest = profile.leanSpeed;
    state.leanRate = clamp(state.leanRate + this.leanAccel * dt, -fastest, fastest);
    state.lean = clamp(state.lean + state.leanRate * dt, -1.2, 1.2);

    return headwind * Math.abs(headwind) * (1 - 0.27 * state.tuck);
  }

  private stepTyres(dt: number, airflow: number, rearBrake: number, profile: HandlingProfile): void {
    const state = this.state;
    const speed = Math.max(0, state.speed);
    const mass = BIKE.mass;
    const blend = this.leanBlend();
    const { damage } = state;

    const lowRate = (state.speed * Math.tan(this.bar)) / BIKE.wheelbase;
    const leanRate = (GRAVITY * Math.tan(state.lean) - 0.1 * ROLL_ARM * this.leanAccel) / Math.max(speed, 1.6);
    const leaning = smoothstep(6 * DEGREE, 24 * DEGREE, Math.abs(state.lean));
    this.trail = damp(this.trail, saturate(state.brakeFront * 1.4) * leaning, 9, dt);
    const wantedRate = lerp(lowRate, leanRate * (1 + 0.17 * this.trail), blend);
    const wantedAccel = wantedRate * speed;
    const heldAccel = wantedAccel - GRAVITY * this.camber;

    const frontPlanted = 1 - smoothstep(0.02, 0.1, this.frontGap);
    const rearPlanted = 1 - smoothstep(0.02, 0.1, this.rearGap);
    const planted = (frontPlanted + rearPlanted) / 2;
    const load = (mass * GRAVITY * Math.cos(state.pitch)) / Math.sqrt(1 + this.camber * this.camber);
    const shift = mass * clamp(this.surge, -9, 7) * TRANSFER;
    const frontLoad = Math.max(load * 0.06, load * FRONT_SHARE * this.frontRise.press - shift);
    const rearLoad = Math.max(load * 0.06, load * REAR_SHARE * this.rearRise.press + shift);
    const lift = 0.2 * smoothstep(10, 26, speed);
    const shaken = 1 - 0.12 * state.wobble;
    const frontGrip = Math.max(20, this.tyreGrip(state.front, profile) * (1 - lift * state.front.surface.water) * frontLoad * shaken * frontPlanted);
    const rearGrip = Math.max(20, this.tyreGrip(state.rear, profile) * (1 - lift * state.rear.surface.water) * rearLoad * shaken * rearPlanted);

    this.drivetrain.step(dt, state.throttle, Math.max(state.brake, rearBrake), Math.max(0, speed + this.wheelSpin));

    const rearCarries = lerp(REAR_SHARE, rearLoad / (frontLoad + rearLoad), LATERAL_FOLLOWS_LOAD);
    const frontLateral = mass * heldAccel * (1 - rearCarries);
    const rearLateral = mass * heldAccel * rearCarries;
    const moving = this.paddling ? 0 : smoothstep(0, 0.25, Math.abs(state.speed));
    const direction = state.speed < 0 ? -1 : 1;
    const lever = state.brake ** 1.12;
    const brakeForce = mass * BRAKE_DECEL * lever * (1 - 0.3 * damage.leverRight);
    const frontPart = 1 - clamp((rearLoad / load) * 0.72, 0.08, 0.4);
    const frontAsked = brakeForce * frontPart * moving;
    const brakeFront = Math.min(frontAsked, remaining(profile.absMargin, frontGrip, frontLateral));
    const rearAsked = brakeForce * (1 - frontPart) * moving;
    const rearHeld = Math.min(rearAsked, remaining(profile.absMargin, rearGrip, rearLateral));
    const absWork = frontAsked + rearAsked > 60 ? 1 - (brakeFront + rearHeld) / (frontAsked + rearAsked) : 0;
    state.abs = damp(state.abs, saturate(absWork * 3.2) * smoothstep(1.2, 3, speed), 26, dt);

    const engine = this.drivetrain.force * (this.drivetrain.force > 0 ? 1 - 0.16 * damage.engine : 1);
    const driveAsked = engine * (engine < 0 ? moving : 1);
    const drive = driveAsked > 0 ? Math.min(driveAsked, remaining(profile.tractionMargin, rearGrip, rearLateral)) : driveAsked;
    const tractionWork = driveAsked > 80 ? 1 - drive / driveAsked : 0;
    state.traction = damp(state.traction, saturate(tractionWork * 2.4), 20, dt);

    const locking = mass * REAR_BRAKE_DECEL * saturate(rearBrake) ** 1.25 * moving;
    const brakeRear = Math.max(0, rearHeld + locking + Math.min(0, drive));
    const rearLong = Math.max(0, drive) - brakeRear;

    const frontUse = Math.hypot(brakeFront, frontLateral) / frontGrip;
    const rearUse = Math.hypot(rearLong, rearLateral) / rearGrip;
    const frontHold = settleSlip(frontUse);
    const rearHold = settleSlip(rearUse);
    const skids = locking > 0 && brakeRear > rearGrip * 0.86 ? saturate((brakeRear / rearGrip - 0.86) * 5) : 0;
    this.rearLock = damp(this.rearLock, skids * smoothstep(1, 4, speed), skids > this.rearLock ? 14 : 8, dt);
    const rearSide = rearHold * (1 - 0.5 * this.rearLock);

    const rearForce = (Math.max(0, drive) - brakeRear * direction) * rearHold;
    const rolling = this.rollingDrag(speed) * smoothstep(0, 0.4, speed);
    const slope = GRAVITY * Math.sin(state.pitch);
    const aero = (AIR_DRAG * airflow) / mass;
    const scrub = Math.abs(state.slide) * 0.42;
    const tyreAccel = (rearForce - brakeFront * frontHold * direction) / mass;
    const inertia = 1 + (12 + this.drivetrain.inertia) / mass;
    let accel = (tyreAccel - aero * smoothstep(0, 3, speed)) / inertia - (rolling + scrub * moving) * planted * direction - slope;

    const gripLimit = (frontGrip + rearGrip) / mass;
    const holdingStill = Math.abs(state.speed) < 0.12 && !this.paddling && this.drivetrain.force < mass * GRAVITY * 0.02 + mass * Math.max(0, slope) && Math.abs(slope) < gripLimit;
    let next = state.speed + accel * dt;

    if (holdingStill || (next < 0 && !this.paddling && Math.abs(slope) < gripLimit)) {
      next = holdingStill ? damp(state.speed, 0, 30, dt) : 0;
      accel = 0;
    }

    state.speed = next;
    state.accel = damp(state.accel, accel, 14, dt);
    this.surge = damp(this.surge, tyreAccel, 26, dt);

    const wheelMass = 34 + this.drivetrain.inertia * 0.5;
    const spinning = rearUse > 1 && drive > 0 ? (rearLong * (1 - rearHold)) / wheelMass : 0;
    const spinRecovery = rearUse > 1 ? 1.2 : 11;
    this.wheelSpin = clamp((this.wheelSpin + spinning * dt) * Math.exp(-spinRecovery * dt), -speed * 0.3, 5);
    this.frontLock = damp(this.frontLock, state.abs * 0.1 * (0.5 + 0.5 * Math.sin(this.wobblePhase * 1.9)), 24, dt);

    const turning = Math.sign(heldAccel) * saturate(Math.abs(heldAccel) / 0.6);
    const rolls = smoothstep(2, 6, speed);
    const slipAngle = Math.atan2(Math.abs(state.slide), Math.max(speed, 3));
    const pathHold = Math.min(frontHold, 0.6 + 0.4 * rearSide);
    const pathAccel = GRAVITY * this.camber + heldAccel * pathHold;
    const stepOut = (1 - rearSide) * turning * 1.05 * rolls * saturate(1 - slipAngle / 0.85);
    this.oversteer = damp(this.oversteer, stepOut * (0.25 + 0.75 * this.rearLock), this.rearLock > 0.1 ? 7 : 11, dt);
    const castor = Math.atan2(state.slide, Math.max(speed, 3)) * 4.2 * (1 - this.rearLock) * rolls;
    const yawRate = lerp(wantedRate, pathAccel / Math.max(speed, 1.6), rolls) + this.oversteer + castor;
    state.yawRate = damp(state.yawRate, yawRate * planted + state.yawRate * (1 - planted), 30, dt);

    const use = Math.max(frontUse * frontPlanted, rearUse * rearPlanted);
    const push = (1 - pathHold) * heldAccel * 0.42;
    const drift = pathAccel - (state.yawRate - castor) * speed - push;
    const recover = lerp(lerp(10, 4, saturate((use - 0.95) * 2.5)), 1.9, this.rearLock) * planted;
    const gripping = (gripLimit * 0.62 + 0.4) * planted;
    const turned = (this.contacts.yawKick + castor) * speed;
    const stray = state.slide - this.creep(heldAccel, speed);
    const pull = Math.min(Math.abs(stray) * recover, gripping);
    const sideways = drift * rolls * saturate((use - 0.8) * 4) - Math.sign(stray) * pull - turned;
    const widest = 2.5 + speed * 0.95;
    state.slide = clamp(state.slide + sideways * dt, -widest, widest);
    state.lateralAccel = lerp(wantedAccel, pathAccel, rolls);

    state.gripUse = damp(state.gripUse, use * smoothstep(0.1, 1.2, speed), use > state.gripUse ? 30 : 10, dt);
    state.brakeFront = damp(state.brakeFront, saturate(brakeFront / (mass * 6.4)), 26, dt);
    state.brakeRear = damp(state.brakeRear, saturate((rearHeld + locking) / (mass * 4.2)), 26, dt);
    state.front.slip = damp(state.front.slip, Math.max(smoothstep(0.95, 1.5, frontUse) * moving, this.frontLock * 2), 22, dt);
    state.rear.slip = damp(state.rear.slip, Math.max(smoothstep(0.95, 1.5, rearUse) * Math.max(moving, saturate(this.wheelSpin)), saturate(Math.abs(this.wheelSpin) / 3), this.rearLock), 22, dt);

    const kinematic = Math.atan((BIKE.wheelbase * state.yawRate) / Math.max(speed, 1.6));
    const counter = -0.0078 * this.leanAccel * smoothstep(3, 9, speed);
    const opposite = Math.atan2(state.slide, Math.max(speed, 3)) * 0.75;
    const visible = lerp(this.bar, kinematic + counter + opposite, blend);
    const shake = Math.sin(this.wobblePhase) * state.wobble * 0.15 * smoothstep(1, 6, speed);
    state.steerAngle = damp(state.steerAngle, clamp(visible, -0.6, 0.6) + shake + damage.barBend * 0.5 + this.washAgainstBars(speed), 26, dt);

    state.frontWheelAngle += ((state.speed * (1 - this.frontLock)) / BIKE.frontRadius) * dt;
    state.rearWheelAngle += ((Math.max(Math.min(0, state.speed), state.speed + this.wheelSpin) * (1 - 0.97 * this.rearLock)) / BIKE.rearRadius) * dt;

    state.front.load = (frontLoad / (load * FRONT_SHARE)) * frontPlanted;
    state.rear.load = (rearLoad / (load * REAR_SHARE)) * rearPlanted;
  }

  private washAgainstBars(speed: number): number {
    const { drag } = this.state.front.surface;
    if (drag <= 0 || this.course.open) return 0;

    return Math.sin(this.wobblePhase * 1.7) * Math.min(1, drag / 2.4) * WASH * smoothstep(1, 9, speed);
  }

  private creep(heldAccel: number, speed: number): number {
    if (!this.course.open) return 0;

    const { front, rear } = this.state;
    const loose = saturate((front.surface.gravel + rear.surface.gravel) * 0.45 + (front.surface.grass + rear.surface.grass) * 0.24 + 0.12);
    const grip = (front.surface.grip + rear.surface.grip) / 2;

    return -clamp(heldAccel / (GRAVITY * grip), -1, 1) * loose * Math.min(speed, 11) * 0.055;
  }

  private rollingDrag(speed: number): number {
    const surfaceDrag = (contact: WheelContact): number => {
      const { gravel, water, roughness, drag } = contact.surface;
      const soft = roughness > 0.9 ? 1 : 0;
      const loose = gravel * (0.3 + speed * 0.016);
      const grass = soft * (0.22 + speed * 0.09);
      const deep = water * (0.1 + speed * 0.01 + speed * speed * 0.0011);

      return 0.14 + loose + grass + deep + drag * (0.55 + speed * 0.05);
    };

    return (surfaceDrag(this.state.front) + surfaceDrag(this.state.rear)) / 2;
  }

  private paddle(dt: number, brake: number, throttle: number): void {
    const state = this.state;
    const stopped = Math.abs(state.speed) < 0.15;

    if (brake < 0.1 || throttle > 0.05) {
      if (this.pressed && stopped && throttle < 0.05) this.secondPress = 0.5;

      this.pressed = false;
      this.paddling = false;
      this.secondPress = Math.max(0, this.secondPress - dt);

      return;
    }

    if (!this.pressed) {
      this.pressed = true;
      this.paddling = stopped && this.secondPress > 0;
      this.secondPress = 0;
    }

    if (this.paddling) state.speed = damp(state.speed, -PADDLE_SPEED, 3, dt);
  }

  private move(dt: number): void {
    const state = this.state;
    state.yaw += (state.yawRate + this.contacts.yawKick) * dt;

    const sin = Math.sin(state.yaw);
    const cos = Math.cos(state.yaw);
    const ahead = state.speed * Math.cos(state.pitch) * dt;
    const rollShift = -ROLL_AXIS_HEIGHT * state.leanRate * smoothstep(1.5, 6, state.speed);
    const aside = (state.slide + rollShift) * dt;

    state.position.x += -sin * ahead - cos * aside;
    state.position.z += -cos * ahead + sin * aside;
    state.distance += Math.max(0, state.speed) * dt;
  }

  private locate(): void {
    const state = this.state;
    const { x, z } = state.position;
    const sin = Math.sin(state.yaw);
    const cos = Math.cos(state.yaw);

    this.course.project(x, z, state.s, this.point);
    this.course.project(x - sin * HALF_BASE, z - cos * HALF_BASE, this.point.s, this.frontPoint);
    this.course.project(x + sin * HALF_BASE, z + cos * HALF_BASE, this.point.s, this.rearPoint);

    state.s = this.point.s;
    state.d = this.point.d;
    state.headingError = wrapAngle(this.course.headingError(state.yaw, state.s, state.d));
  }

  private sampleSurface(film: number): void {
    const state = this.state;
    this.roadMap.sample(this.frontPoint.s, this.frontPoint.d, film, state.front.surface);
    this.roadMap.sample(this.rearPoint.s, this.rearPoint.d, film, state.rear.surface);

    state.offRoad = this.course.offRoad(state.s, state.d);
  }

  private settleOnGround(dt: number): void {
    const state = this.state;
    const { x, z } = state.position;
    const sin = Math.sin(state.yaw);
    const cos = Math.cos(state.yaw);
    const { s } = state;
    const front = this.underWheel(x - sin * HALF_BASE, z - cos * HALF_BASE, sin, cos);
    const rear = this.underWheel(x + sin * HALF_BASE, z + cos * HALF_BASE, sin, cos);
    const left = this.course.groundHeight(x - cos * 0.35, z + sin * 0.35, s);
    const right = this.course.groundHeight(x + cos * 0.35, z - sin * 0.35, s);

    if (this.course.open) {
      this.frontRise.follow(front, dt);
      this.rearRise.follow(rear, dt);
    }

    this.fly(dt, front, rear);

    const planted = this.gap < 0.03 ? 1 : 0;
    this.camber = damp(this.camber, clamp((right - left) / 0.7, -1.4, 1.4) * planted, 60, dt);

    const transfer = BIKE.mass * this.surge * TRANSFER;
    const corner = (1 / Math.cos(clamp(state.lean, -1, 1)) - 1) * BIKE.mass * GRAVITY * 0.5;
    this.fork.step(dt, front + this.frontGap, state.front.surface.bump * (this.frontGap < 0.03 ? 1 : 0), -transfer + corner - this.frontGap * 4000 - this.sag * SAG_LIFT);
    this.shock.step(dt, rear + this.rearGap, state.rear.surface.bump * (this.rearGap < 0.03 ? 1 : 0), transfer * 0.62 + corner - this.rearGap * 5000 + this.sag * SAG_LOAD);

    state.forkTravel = this.fork.travel;
    state.shockTravel = this.shock.travel;
    const rolling = smoothstep(0.2, 2, state.speed);
    state.front.impact = Math.max(this.fork.impact * rolling, state.front.impact * Math.exp(-16 * dt), saturate((this.frontThud - 1) / 5));
    state.rear.impact = Math.max(this.shock.impact * rolling, state.rear.impact * Math.exp(-16 * dt), saturate((this.rearThud - 1) / 5));
    state.front.load = Math.max(0, state.front.load + (this.fork.velocity * 780) / (BIKE.mass * GRAVITY * FRONT_SHARE));
    state.rear.load = Math.max(0, state.rear.load + (this.shock.velocity * 1050) / (BIKE.mass * GRAVITY * REAR_SHARE));
  }

  private underWheel(x: number, z: number, sin: number, cos: number): number {
    const { course } = this;
    const { s } = this.state;
    const under = course.groundHeight(x, z, s);
    if (!course.open) return under;

    const near = course.groundHeight(x - sin * FOOTPRINT, z - cos * FOOTPRINT, s) + course.groundHeight(x + sin * FOOTPRINT, z + cos * FOOTPRINT, s);

    return under * 0.4 + near * 0.3;
  }

  private fly(dt: number, front: number, rear: number): void {
    const { state } = this;
    const { position, speed } = state;
    const ground = (front + rear) / 2;
    const slope = Math.atan2(front - rear, BIKE.wheelbase);
    this.groundRate = damp(this.groundRate, clamp((ground - this.lastGround) / dt, -16, 16), 45, dt);
    this.lastGround = ground;
    this.landing = 0;
    this.frontThud = 0;
    this.rearThud = 0;

    const falling = this.verticalSpeed - GRAVITY * dt;
    const free = position.y + falling * dt;

    if (free > ground + (this.gap > 0 ? 0 : 0.003) && Math.abs(speed) > 3) {
      this.glide(dt, free, falling, front, rear);

      return;
    }

    if (this.gap > 0) this.land();

    this.pitchRate = damp(this.pitchRate, clamp((slope - this.lastSlope) / dt, -3, 3), 26, dt);
    this.lastSlope = slope;
    state.pitch = slope;
    position.y = ground;
    this.verticalSpeed = this.groundRate;
    this.gap = 0;
    this.frontGap = 0;
    this.rearGap = 0;
  }

  private glide(dt: number, free: number, falling: number, front: number, rear: number): void {
    const { state } = this;
    let height = free;
    this.verticalSpeed = falling;
    this.pitchRate *= Math.exp(-0.5 * dt);
    state.pitch += this.pitchRate * dt;
    const reach = Math.sin(state.pitch) * HALF_BASE;
    const frontOver = height + reach - front;
    const rearOver = height - reach - rear;

    if (frontOver < 0 && rearOver > 0) {
      if (this.frontGap > 0.012) this.frontThud = Math.max(0, this.groundRate - falling);
      height = front - reach;
      this.pitchRate = Math.min(3, this.pitchRate + (GRAVITY / BIKE.wheelbase) * 1.1 * dt);
      this.verticalSpeed = damp(falling, this.groundRate - this.pitchRate * HALF_BASE, 60, dt);
    } else if (rearOver < 0 && frontOver > 0) {
      if (this.rearGap > 0.012) this.rearThud = Math.max(0, this.groundRate - falling);
      height = rear + reach;
      this.pitchRate = Math.max(-3, this.pitchRate - (GRAVITY / BIKE.wheelbase) * 1.1 * dt);
      this.verticalSpeed = damp(falling, this.groundRate + this.pitchRate * HALF_BASE, 60, dt);
    }

    state.position.y = height;
    this.frontGap = Math.max(0, height + reach - front);
    this.rearGap = Math.max(0, height - reach - rear);
    this.gap = Math.max(1e-4, (this.frontGap + this.rearGap) / 2);
    this.lastSlope = state.pitch;
  }

  private land(): void {
    const { state } = this;
    this.landing = Math.max(0, this.groundRate - this.verticalSpeed);
    if (this.frontGap > 0.006) this.frontThud = this.landing;
    if (this.rearGap > 0.006) this.rearThud = this.landing;
    if (this.landing > 4.4) hurtFront(state.damage, (this.landing - 4.4) ** 2 * 260);
    if (this.landing > 2) state.wobble = Math.max(state.wobble, saturate((this.landing - 2) / 6));
  }

  private worldVelocity(out: Vector3): Vector3 {
    const { yaw, pitch, speed, slide } = this.state;
    const flat = Math.cos(pitch);
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);

    return out.set(-sin * flat * speed - cos * slide, this.gap > 0 ? this.verticalSpeed : Math.sin(pitch) * speed, -cos * flat * speed + sin * slide);
  }

  private collide(dt: number, profile: HandlingProfile): boolean {
    const state = this.state;
    this.worldVelocity(this.before);
    const outcome = this.contacts.resolve(state, dt);
    this.jolt *= Math.exp(-JOLT_FADE * dt);
    this.sinceHit += dt;

    if (outcome.bump > 0) {
      state.speed *= Math.exp(-outcome.bump * 2.6 * dt);
      state.front.impact = Math.max(state.front.impact, outcome.bump * saturate(state.speed / 9));
      state.wobble = Math.max(state.wobble, outcome.bump * 0.22 * saturate(state.speed / 14));
    }

    if (!outcome.touching) return false;

    const { energy } = outcome;
    this.sinceHit = 0;
    this.jolt += outcome.jolt;

    if (this.jolt > profile.hold) {
      this.away.copy(outcome.normal);
      this.fall(CrashCause.Impact, saturate((this.jolt - profile.hold * 0.6) / 16));

      return true;
    }

    if (energy > 40) {
      state.wobble = Math.max(state.wobble, saturate((energy - 40) / (1700 * profile.toughness)) ** 0.55);
      state.front.impact = Math.max(state.front.impact, saturate(energy / 1600));
    }

    return false;
  }

  private loseBalance(profile: HandlingProfile): boolean {
    const state = this.state;
    const { speed } = state;
    const tilt = state.lean - clamp(Math.atan(this.camber), -0.3, 0.3);
    const steep = Math.abs(tilt);

    this.dragPegs(steep, Math.sign(tilt));

    if (this.landing > 8.2 * Math.sqrt(profile.toughness) || (this.landing > 4 && steep > 0.7)) {
      this.away.set(0, 1, 0);
      this.fall(CrashCause.Fall, saturate(this.landing / 12));

      return true;
    }

    if (this.gap > 0) return false;

    const slipAngle = Math.atan2(Math.abs(state.slide), Math.max(speed, 3));

    if (this.sinceHit > STEADY_AFTER_HIT && speed > 7 && slipAngle > profile.slipLimit && Math.abs(state.lean) > 0.3) {
      this.away.set(0, 1, 0);
      this.fall(CrashCause.Lowside, saturate(0.2 + speed / 60));

      return true;
    }

    if (speed < -ROLL_BACK_LIMIT) state.speed = -ROLL_BACK_LIMIT;

    if (steep > 1.08) {
      this.away.set(0, 1, 0);
      this.fall(speed > 5 ? CrashCause.Lowside : CrashCause.Fall, saturate(0.12 + speed / 50));

      return true;
    }

    return false;
  }

  private dragPegs(steep: number, side: number): void {
    const state = this.state;
    const touch = smoothstep(43 * DEGREE, 50 * DEGREE, steep) * saturate(state.speed / 9);
    if (touch < 0.02 || this.gap > 0) return;

    const { scrape, position, yaw } = state;
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    state.speed -= touch * 0.004;
    if (scrape.intensity > touch) return;

    scrape.intensity = touch;
    scrape.side = side;
    scrape.hardness = 1 - 0.85 * state.offRoad;
    scrape.normal.set(0, 1, 0);
    scrape.velocity.set(-sin * state.speed, 0, -cos * state.speed);
    scrape.point.set(position.x - cos * side * 0.46 + sin * 0.14, position.y + 0.02, position.z + sin * side * 0.46 + cos * 0.14);
  }

  private fall(cause: CrashCause, severity: number): void {
    this.crash.begin(this.state, { cause, severity, velocity: this.before, normal: this.away });
  }
}
