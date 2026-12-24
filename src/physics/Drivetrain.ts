import { BIKE } from '../bike/dimensions';
import { clamp, damp, lerp, saturate, smoothstep } from '../core/math';

const IDLE_RPM = 1350;
const LIMIT_RPM = 9300;
const RATIOS = [0, 17.6, 12.6, 9.8, 8, 6.7, 5.72];
const TOP_GEAR = RATIOS.length - 1;
const EFFICIENCY = 0.92;
const PEAK_TORQUE = 62;
const ROTOR_INERTIA = 0.026;
const RPM_PER_RADIAN = 30 / Math.PI;

const TORQUE_CURVE: [number, number][] = [
  [900, 22],
  [1500, 35],
  [2500, 46],
  [3500, 53],
  [4500, 58.5],
  [5500, 61.5],
  [6200, 62],
  [7000, 60.8],
  [8000, 57.6],
  [8600, 54.5],
  [9300, 45],
];

const fullTorque = (rpm: number): number => {
  if (rpm <= TORQUE_CURVE[0][0]) return TORQUE_CURVE[0][1];

  for (let i = 1; i < TORQUE_CURVE.length; i++) {
    const [r1, t1] = TORQUE_CURVE[i];

    if (rpm <= r1) {
      const [r0, t0] = TORQUE_CURVE[i - 1];

      return lerp(t0, t1, (rpm - r0) / (r1 - r0));
    }
  }

  return TORQUE_CURVE[TORQUE_CURVE.length - 1][1];
};

const dragTorque = (rpm: number): number => 2.7 + rpm * 0.001;

export class Drivetrain {
  rpm = IDLE_RPM;
  gear = 0;
  clutch = 0;
  shifting = 0;
  load = 0;
  force = 0;
  inertia = 0;

  private shiftTime = 0;
  private shiftLength = 0;
  private nextGear = 0;
  private settled = 0;
  private rest = 0;
  private cranking = 0;

  crank(): void {
    this.reset();
    this.rpm = 0;
    this.cranking = 1.05;
  }

  reset(): void {
    this.rpm = IDLE_RPM;
    this.gear = 0;
    this.clutch = 0;
    this.shifting = 0;
    this.load = 0;
    this.force = 0;
    this.inertia = 0;
    this.shiftLength = 0;
    this.shiftTime = 0;
    this.nextGear = 0;
    this.settled = 0;
    this.rest = 0;
    this.cranking = 0;
  }

  static coupledRpm(wheelSpeed: number, gear: number): number {
    return (wheelSpeed / BIKE.rearRadius) * RATIOS[gear] * RPM_PER_RADIAN;
  }

  private beginShift(gear: number, length: number): void {
    this.nextGear = gear;
    this.shiftLength = length;
    this.shiftTime = 0;
  }

  private chooseGear(dt: number, throttle: number, brake: number, wheelSpeed: number): void {
    this.settled += dt;

    if (this.shiftLength > 0) return;

    if (this.gear === 0) {
      if (throttle > 0.03) this.beginShift(1, 0.24);

      return;
    }

    this.rest = wheelSpeed < 0.12 && throttle < 0.02 ? this.rest + dt : 0;

    if (this.gear === 1 && this.rest > 1.1) {
      this.beginShift(0, 0.3);

      return;
    }

    const coupled = Drivetrain.coupledRpm(wheelSpeed, this.gear);
    const upshift = throttle > 0.04 ? lerp(3600, 8300, throttle ** 2.1) : 6600;
    const downshift = brake > 0.1 ? 3100 : lerp(2250, 3900, throttle ** 1.4);

    if (this.gear < TOP_GEAR && coupled > upshift && this.settled > 0.65) {
      this.beginShift(this.gear + 1, lerp(0.28, 0.15, throttle));
    } else if (this.gear > 1 && coupled < downshift && this.settled > 0.38) {
      this.beginShift(this.gear - 1, 0.21);
    }
  }

  private turnOver(dt: number): void {
    this.cranking = Math.max(0, this.cranking - dt);
    const caught = this.cranking < 0.32;
    this.rpm = damp(this.rpm, caught ? 1900 : 280, caught ? 11 : 16, dt);
    this.load = caught ? 0.2 : 0.05;
    this.force = 0;
    this.inertia = 0;
    this.clutch = 0;
  }

  step(dt: number, throttle: number, brake: number, wheelSpeed: number): void {
    if (this.cranking > 0) {
      this.turnOver(dt);

      return;
    }

    this.chooseGear(dt, throttle, brake, wheelSpeed);

    let shiftClutch = 0;

    if (this.shiftLength > 0) {
      this.shiftTime += dt;
      const phase = saturate(this.shiftTime / this.shiftLength);
      shiftClutch = smoothstep(0, 0.22, phase) * (1 - smoothstep(0.6, 1, phase));

      if (phase > 0.4 && this.gear !== this.nextGear) this.gear = this.nextGear;

      this.shifting = 1 - phase;

      if (phase >= 1) {
        this.shiftLength = 0;
        this.shifting = 0;
        this.settled = 0;
      }
    }

    if (this.gear === 0) {
      const target = lerp(IDLE_RPM, 5200, throttle);
      this.rpm = damp(this.rpm, target, target > this.rpm ? 7 : 3.2, dt);
      this.clutch = shiftClutch;
      this.load = throttle * 0.35;
      this.force = 0;
      this.inertia = 0;

      return;
    }

    const coupled = Drivetrain.coupledRpm(wheelSpeed, this.gear);
    let slipClutch = 0;
    let freeRpm = coupled;

    if (this.gear === 1 && coupled < 3000) {
      const bite = throttle > 0.02 ? saturate(0.42 + throttle * 0.6 + coupled / 5200) : 0;
      const rolling = throttle > 0.02 ? smoothstep(2150, 2900, coupled) : smoothstep(1500, 2700, coupled);
      slipClutch = 1 - Math.max(Math.min(bite, 0.7), rolling);
      freeRpm = Math.max(coupled, lerp(IDLE_RPM, 3500, Math.sqrt(throttle)));
    } else if (coupled < 1700) {
      slipClutch = 1 - smoothstep(1100, 1700, coupled);
      freeRpm = Math.max(coupled, IDLE_RPM);
    }

    this.clutch = damp(this.clutch, Math.max(shiftClutch, slipClutch), 45, dt);
    const engaged = 1 - this.clutch;
    const shifting = this.shiftLength > 0;

    if (shifting && shiftClutch > 0.05) {
      const approach = coupled > this.rpm ? 15 : 13;
      this.rpm = damp(this.rpm, Math.max(coupled, IDLE_RPM), approach, dt);
    } else {
      const target = lerp(freeRpm, Math.max(coupled, IDLE_RPM * 0.92), smoothstep(0.75, 1, engaged));
      this.rpm = damp(this.rpm, target, lerp(9, 42, engaged), dt);
    }

    this.rpm = clamp(this.rpm, IDLE_RPM * 0.8, LIMIT_RPM + 150);

    const opening = this.rpm > LIMIT_RPM ? 0 : throttle ** 0.85;
    const torque = fullTorque(this.rpm) * opening - dragTorque(this.rpm) * (1 - opening);
    const cut = shifting ? 1 - shiftClutch : 1;
    const transmitted = torque * (torque < 0 ? engaged * engaged : Math.min(1, engaged * 1.5)) * cut;
    const reduction = RATIOS[this.gear] / BIKE.rearRadius;

    this.force = transmitted * reduction * (transmitted > 0 ? EFFICIENCY : 1 / EFFICIENCY);
    this.inertia = ROTOR_INERTIA * reduction * reduction * engaged * engaged;
    this.load = clamp((torque * cut) / PEAK_TORQUE, -1, 1);
  }
}
