import { Quaternion, Vector3 } from 'three';
import { BIKE } from '../bike/dimensions';
import { damp, saturate } from '../core/math';
import type { Obstacle } from '../core/types';
import type { CrashObstacle, CrashObstacles } from './CrashObstacles';
import type { GroundPatch } from './GroundPatch';

export enum BikePart {
  FrontWheel = 0,
  RearWheel = 1,
  BarLeft = 2,
  BarRight = 3,
  PegLeft = 4,
  PegRight = 5,
  EngineLeft = 6,
  EngineRight = 7,
  Headlight = 8,
  Gauge = 9,
  TankLeft = 10,
  TankRight = 11,
  Seat = 12,
  Tail = 13,
  Exhaust = 14,
  Swingarm = 15,
}

export interface PartImpact {
  part: BikePart;
  impulse: number;
  slide: number;
}

interface ShapePoint {
  part: BikePart;
  offset: Vector3;
  radius: number;
  friction: number;
  metal: boolean;
}

interface Contact {
  shape: ShapePoint;
  wheel: boolean;
  rx: number;
  ry: number;
  rz: number;
  nx: number;
  ny: number;
  nz: number;
  depth: number;
  target: number;
  massN: number;
  normal: number;
  fx: number;
  fy: number;
  fz: number;
  friction: number;
  source: CrashObstacle | null;
}

const MASS = 206;
const INERTIA = new Vector3(33, 29, 14);
const CENTER = new Vector3(0, 0.52, 0.03);
const GRAVITY = 9.81;
const ITERATIONS = 7;
const RESTITUTION = 0.16;
const SLOP = 0.008;
const MAX_CONTACTS = 40;
const TYRE_ROUND = 0.055;
const STEER_LOCK = 0.62;
const PIVOT = BIKE.steerPivot.clone().sub(CENTER);
const STEERED = new Set([BikePart.FrontWheel, BikePart.BarLeft, BikePart.BarRight, BikePart.Headlight, BikePart.Gauge]);

const shape = (part: BikePart, x: number, y: number, z: number, radius: number, friction: number, metal = true): ShapePoint => ({
  part,
  offset: new Vector3(x, y, z).sub(CENTER),
  radius,
  friction,
  metal,
});

const WHEELS = [
  { ...shape(BikePart.FrontWheel, 0, BIKE.frontAxle.y, BIKE.frontAxle.z, 0.02, 0.78, false), rim: BIKE.frontRadius - 0.02 },
  { ...shape(BikePart.RearWheel, 0, BIKE.rearAxle.y, BIKE.rearAxle.z, 0.02, 0.82, false), rim: BIKE.rearRadius - 0.02 },
];

const POINTS: ShapePoint[] = [
  shape(BikePart.BarLeft, -0.435, 1.08, -0.27, 0.025, 0.42),
  shape(BikePart.BarRight, 0.435, 1.08, -0.27, 0.025, 0.42),
  shape(BikePart.BarLeft, -0.41, 1.26, -0.35, 0.03, 0.4),
  shape(BikePart.BarRight, 0.41, 1.26, -0.35, 0.03, 0.4),
  shape(BikePart.PegLeft, -0.3, 0.33, 0.14, 0.02, 0.38),
  shape(BikePart.PegRight, 0.3, 0.33, 0.14, 0.02, 0.38),
  shape(BikePart.EngineLeft, -0.22, 0.4, -0.04, 0.04, 0.36),
  shape(BikePart.EngineRight, 0.23, 0.4, -0.04, 0.04, 0.36),
  shape(BikePart.Headlight, 0, 0.92, -0.74, 0.09, 0.4),
  shape(BikePart.Gauge, 0.01, 1.14, -0.52, 0.06, 0.45),
  shape(BikePart.TankLeft, -0.13, 0.94, -0.12, 0.05, 0.4),
  shape(BikePart.TankRight, 0.13, 0.94, -0.12, 0.05, 0.4),
  shape(BikePart.Seat, 0, 0.83, 0.42, 0.07, 0.7, false),
  shape(BikePart.Tail, 0, 0.8, 0.84, 0.06, 0.45),
  shape(BikePart.Exhaust, 0.21, 0.48, 0.66, 0.06, 0.36),
  shape(BikePart.Swingarm, -0.16, 0.36, 0.62, 0.04, 0.38),
];

const createContact = (): Contact => ({
  shape: POINTS[0],
  wheel: false,
  rx: 0,
  ry: 0,
  rz: 0,
  nx: 0,
  ny: 1,
  nz: 0,
  depth: 0,
  target: 0,
  massN: 0,
  normal: 0,
  fx: 0,
  fy: 0,
  fz: 0,
  friction: 0,
  source: null,
});

export class RigidBike {
  readonly center = new Vector3();
  readonly quaternion = new Quaternion();
  readonly velocity = new Vector3();
  readonly spin = new Vector3();
  readonly scrapePoint = new Vector3();
  readonly scrapeNormal = new Vector3(0, 1, 0);
  readonly scrapeVelocity = new Vector3();
  scrape = 0;
  scrapeSide = 0;
  impact = 0;
  asleep = false;
  steer = 0;
  surfaceFriction = 1;
  onPart: (impact: PartImpact) => void = () => {
    return;
  };
  onBreak: (obstacle: Obstacle, velocity: Vector3) => void = () => {
    return;
  };

  private readonly contacts = Array.from({ length: MAX_CONTACTS }, createContact);
  private readonly partImpact: PartImpact = { part: BikePart.FrontWheel, impulse: 0, slide: 0 };
  private readonly arm = new Vector3();
  private readonly axis = new Vector3();
  private readonly rim = new Vector3();
  private readonly torque = new Vector3();
  private readonly turned = new Vector3();
  private readonly delta = new Quaternion();
  private readonly inverse = new Quaternion();
  private readonly breaking: CrashObstacle[] = [];
  private count = 0;
  private calm = 0;
  private flopSide = 1;
  private readonly frontAxis = new Vector3();
  private readonly rearAxis = new Vector3();
  private readonly steering = new Quaternion();

  begin(origin: Vector3, quaternion: Quaternion, velocity: Vector3, spin: Vector3, steer: number): void {
    this.quaternion.copy(quaternion).normalize();
    this.center.copy(CENTER).applyQuaternion(this.quaternion).add(origin);
    this.velocity.copy(velocity);
    this.spin.copy(spin);
    this.inverse.copy(this.quaternion).conjugate();
    this.asleep = false;
    this.calm = 0;
    this.scrape = 0;
    this.impact = 0;
    this.steer = steer;
    this.flopSide = this.axis.set(1, 0, 0).applyQuaternion(this.quaternion).y < 0 ? 1 : -1;
    this.steering.setFromAxisAngle(BIKE.steerAxis, steer);
  }

  originInto(out: Vector3): Vector3 {
    return out.copy(CENTER).applyQuaternion(this.quaternion).negate().add(this.center);
  }

  shift(dx: number, dy: number, dz: number): void {
    this.center.x += dx;
    this.center.y += dy;
    this.center.z += dz;
    this.scrapePoint.x += dx;
    this.scrapePoint.y += dy;
    this.scrapePoint.z += dz;
  }

  get energy(): number {
    const local = this.turned.copy(this.spin).applyQuaternion(this.inverse);
    const turning = 0.5 * (INERTIA.x * local.x ** 2 + INERTIA.y * local.y ** 2 + INERTIA.z * local.z ** 2);

    return 0.5 * MASS * this.velocity.lengthSq() + turning + MASS * GRAVITY * this.center.y;
  }

  step(dt: number, ground: GroundPatch, obstacles: CrashObstacles): void {
    this.scrape *= Math.exp(-14 * dt);
    this.impact *= Math.exp(-9 * dt);

    if (this.asleep) return;

    const budget = this.energy;
    this.steer = damp(this.steer, -this.flopSide * STEER_LOCK, 4.5, dt);
    this.steering.setFromAxisAngle(BIKE.steerAxis, this.steer);
    this.integrateVelocity(dt);
    this.count = 0;
    this.findGround(ground);
    this.findObstacles(obstacles, dt);
    this.solve(dt);
    this.settleBreaks(obstacles);
    this.integratePose(dt);
    this.separate();
    this.conserve(budget);
    this.report(dt);
    this.rest(dt);
  }

  private place(point: ShapePoint): Vector3 {
    const { arm } = this;
    arm.copy(point.offset);

    if (STEERED.has(point.part)) arm.sub(PIVOT).applyQuaternion(this.steering).add(PIVOT);

    return arm.applyQuaternion(this.quaternion).add(this.center);
  }

  private integrateVelocity(dt: number): void {
    this.velocity.y -= GRAVITY * dt;
    this.velocity.multiplyScalar(1 - 0.012 * dt * Math.min(20, this.velocity.length()));

    const local = this.turned.copy(this.spin).applyQuaternion(this.inverse);
    const lx = local.x * INERTIA.x;
    const ly = local.y * INERTIA.y;
    const lz = local.z * INERTIA.z;
    this.torque.set(ly * local.z - lz * local.y, lz * local.x - lx * local.z, lx * local.y - ly * local.x);
    local.x += (this.torque.x / INERTIA.x) * dt;
    local.y += (this.torque.y / INERTIA.y) * dt;
    local.z += (this.torque.z / INERTIA.z) * dt;

    const slow = this.velocity.lengthSq() < 0.5 ? 2.2 : 0.35;
    const before = this.spin.lengthSq();
    this.spin.copy(local).applyQuaternion(this.quaternion);
    const after = this.spin.lengthSq();
    if (after > before && after > 0) this.spin.multiplyScalar(Math.sqrt(before / after));

    this.spin.multiplyScalar(Math.exp(-slow * dt));
    this.spin.clampLength(0, 16);
  }

  private add(shapePoint: ShapePoint, wheel: boolean, x: number, y: number, z: number, nx: number, ny: number, nz: number, depth: number, friction: number, restitution: number, source: CrashObstacle | null): void {
    if (this.count >= MAX_CONTACTS) return;

    const contact = this.contacts[this.count++];
    contact.shape = shapePoint;
    contact.wheel = wheel;
    contact.rx = x - this.center.x;
    contact.ry = y - this.center.y;
    contact.rz = z - this.center.z;
    contact.nx = nx;
    contact.ny = ny;
    contact.nz = nz;
    contact.depth = depth;
    contact.friction = friction;
    contact.source = source;
    contact.normal = 0;
    contact.fx = 0;
    contact.fy = 0;
    contact.fz = 0;
    contact.massN = 1 / this.compliance(contact, nx, ny, nz);

    const approach = this.speedAt(contact, nx, ny, nz);
    contact.target = approach < -0.9 ? -restitution * approach : 0;
  }

  private compliance(contact: Contact, x: number, y: number, z: number): number {
    const { torque, inverse, quaternion } = this;
    torque.set(contact.ry * z - contact.rz * y, contact.rz * x - contact.rx * z, contact.rx * y - contact.ry * x);
    torque.applyQuaternion(inverse);
    torque.set(torque.x / INERTIA.x, torque.y / INERTIA.y, torque.z / INERTIA.z).applyQuaternion(quaternion);

    const vx = torque.y * contact.rz - torque.z * contact.ry;
    const vy = torque.z * contact.rx - torque.x * contact.rz;
    const vz = torque.x * contact.ry - torque.y * contact.rx;

    return 1 / MASS + vx * x + vy * y + vz * z;
  }

  private speedAt(contact: Contact, x: number, y: number, z: number): number {
    const { velocity: v, spin: w } = this;

    return (
      (v.x + w.y * contact.rz - w.z * contact.ry) * x +
      (v.y + w.z * contact.rx - w.x * contact.rz) * y +
      (v.z + w.x * contact.ry - w.y * contact.rx) * z
    );
  }

  private push(contact: Contact, x: number, y: number, z: number): void {
    this.velocity.x += x / MASS;
    this.velocity.y += y / MASS;
    this.velocity.z += z / MASS;

    const { torque } = this;
    torque.set(contact.ry * z - contact.rz * y, contact.rz * x - contact.rx * z, contact.rx * y - contact.ry * x);
    torque.applyQuaternion(this.inverse);
    torque.set(torque.x / INERTIA.x, torque.y / INERTIA.y, torque.z / INERTIA.z).applyQuaternion(this.quaternion);
    this.spin.add(torque);
  }

  private findGround(ground: GroundPatch): void {
    const { arm, axis, rim } = this;
    this.rearAxis.set(1, 0, 0).applyQuaternion(this.quaternion);
    this.frontAxis.set(1, 0, 0).applyQuaternion(this.steering).applyQuaternion(this.quaternion);

    for (const point of POINTS) {
      this.place(point);
      const hit = ground.sample(arm.x, arm.z);
      const depth = (hit.height - arm.y) * hit.y + point.radius;
      if (depth < -0.012) continue;

      this.add(point, false, arm.x - hit.x * point.radius, arm.y - hit.y * point.radius, arm.z - hit.z * point.radius, hit.x, hit.y, hit.z, depth, point.friction * this.surfaceFriction, RESTITUTION, null);
    }

    for (const wheel of WHEELS) {
      this.place(wheel);
      axis.copy(wheel.part === BikePart.FrontWheel ? this.frontAxis : this.rearAxis);
      const slope = ground.sample(arm.x, arm.z);
      const facing = slope.x * axis.x + slope.y * axis.y + slope.z * axis.z;
      rim.set(-slope.x + axis.x * facing, -slope.y + axis.y * facing, -slope.z + axis.z * facing);
      const length = rim.length();
      const flop = wheel.part === BikePart.FrontWheel ? this.flopSide * TYRE_ROUND * 0.6 : 0;
      const tilt = flop - facing * TYRE_ROUND;

      const reaches = length > 0.35 ? 1 : 3;

      for (let i = 0; i < reaches; i++) {
        const turn = i * 2.0944;
        this.turned.copy(rim).multiplyScalar(wheel.rim / Math.max(length, 0.05));
        if (i > 0) this.turned.applyAxisAngle(axis, turn);

        const x = arm.x + this.turned.x + axis.x * tilt;
        const y = arm.y + this.turned.y + axis.y * tilt;
        const z = arm.z + this.turned.z + axis.z * tilt;
        const hit = ground.sample(x, z);
        const depth = (hit.height - y) * hit.y + wheel.radius;
        if (depth < -0.012) continue;

        this.add(wheel, true, x - hit.x * wheel.radius, y - hit.y * wheel.radius, z - hit.z * wheel.radius, hit.x, hit.y, hit.z, depth, wheel.friction, RESTITUTION * 1.3, null);
      }
    }
  }

  private findObstacles(obstacles: CrashObstacles, dt: number): void {
    const { arm } = this;

    for (const item of obstacles.list) {
      if (obstacles.far(item, this.center.x, this.center.z, 1.5)) continue;

      if (item.soft) {
        if (obstacles.probe(item, this.center.x, this.center.y, this.center.z, 0.5)) this.velocity.multiplyScalar(Math.exp(-2.6 * dt));
        continue;
      }

      const test = (point: ShapePoint, reach: number): void => {
        this.place(point);
        const touch = obstacles.probe(item, arm.x, arm.y, arm.z, reach, this.velocity.x * dt, this.velocity.z * dt);
        if (!touch) return;

        this.add(point, false, arm.x - touch.x * reach, arm.y - touch.y * reach, arm.z - touch.z * reach, touch.x, touch.y, touch.z, touch.depth, item.friction, item.restitution, item);
      };

      for (const point of POINTS) {
        test(point, point.radius);
      }

      for (const wheel of WHEELS) {
        test(wheel, wheel.rim * 0.92);
      }
    }
  }

  private solve(dt: number): void {
    for (let pass = 0; pass < ITERATIONS; pass++) {
      for (let i = 0; i < this.count; i++) {
        const contact = this.contacts[i];
        const { nx, ny, nz } = contact;
        const allowance = contact.depth < 0 ? contact.depth / dt : 0;
        const goal = contact.target > 0 ? contact.target : allowance;
        const approach = this.speedAt(contact, nx, ny, nz);
        const wanted = Math.max(0, contact.normal + (goal - approach) * contact.massN);
        const change = wanted - contact.normal;
        contact.normal = wanted;
        if (change !== 0) this.push(contact, nx * change, ny * change, nz * change);

        this.rub(contact);
      }
    }
  }

  private rub(contact: Contact): void {
    const { nx, ny, nz } = contact;
    const { velocity: v, spin: w } = this;
    const axis = contact.shape.part === BikePart.FrontWheel ? this.frontAxis : this.rearAxis;
    let vx = v.x + w.y * contact.rz - w.z * contact.ry;
    let vy = v.y + w.z * contact.rx - w.x * contact.rz;
    let vz = v.z + w.x * contact.ry - w.y * contact.rx;
    const out = vx * nx + vy * ny + vz * nz;
    vx -= nx * out;
    vy -= ny * out;
    vz -= nz * out;

    if (contact.wheel) {
      const rx = axis.y * nz - axis.z * ny;
      const ry = axis.z * nx - axis.x * nz;
      const rz = axis.x * ny - axis.y * nx;
      const length = Math.hypot(rx, ry, rz);

      if (length > 0.3) {
        const rolling = ((vx * rx + vy * ry + vz * rz) / (length * length)) * 0.94;
        vx -= rx * rolling;
        vy -= ry * rolling;
        vz -= rz * rolling;
      }
    }

    const speed = Math.hypot(vx, vy, vz);
    if (speed < 1e-6) return;

    const tx = vx / speed;
    const ty = vy / speed;
    const tz = vz / speed;
    const mass = 1 / this.compliance(contact, tx, ty, tz);
    const fx = contact.fx - tx * speed * mass;
    const fy = contact.fy - ty * speed * mass;
    const fz = contact.fz - tz * speed * mass;
    const size = Math.hypot(fx, fy, fz);
    const limit = contact.friction * contact.normal;
    const scale = size > limit ? limit / Math.max(size, 1e-9) : 1;

    this.push(contact, fx * scale - contact.fx, fy * scale - contact.fy, fz * scale - contact.fz);
    contact.fx = fx * scale;
    contact.fy = fy * scale;
    contact.fz = fz * scale;
  }

  private settleBreaks(obstacles: CrashObstacles): void {
    this.breaking.length = 0;

    for (let i = 0; i < this.count; i++) {
      const contact = this.contacts[i];
      const { source } = contact;
      if (!source || contact.normal <= source.breaks) continue;

      const excess = 1 - source.breaks / contact.normal;
      this.push(contact, -contact.nx * contact.normal * excess, -contact.ny * contact.normal * excess, -contact.nz * contact.normal * excess);
      if (!this.breaking.includes(source)) this.breaking.push(source);
    }

    for (const item of this.breaking) {
      obstacles.drop(item.source);
      this.onBreak(item.source, this.velocity);
    }
  }

  private integratePose(dt: number): void {
    this.center.addScaledVector(this.velocity, dt);

    const angle = this.spin.length() * dt;

    if (angle > 1e-9) {
      this.turned.copy(this.spin).normalize();
      this.delta.setFromAxisAngle(this.turned, angle);
      this.quaternion.premultiply(this.delta).normalize();
      this.inverse.copy(this.quaternion).conjugate();
    }
  }

  private separate(): void {
    let x = 0;
    let y = 0;
    let z = 0;

    for (let i = 0; i < this.count; i++) {
      const { depth, nx, ny, nz } = this.contacts[i];
      const rest = depth - SLOP - (x * nx + y * ny + z * nz);
      if (rest <= 0) continue;

      const move = Math.min(0.05, rest * 0.3);
      x += nx * move;
      y += ny * move;
      z += nz * move;
    }

    this.center.x += x;
    this.center.y += y;
    this.center.z += z;
  }

  private conserve(budget: number): void {
    const height = MASS * GRAVITY * this.center.y;
    const moving = this.energy - height;
    if (height + moving <= budget || moving <= 0) return;

    const scale = Math.sqrt(saturate((budget - height) / moving));
    this.velocity.multiplyScalar(scale);
    this.spin.multiplyScalar(scale);
  }

  private report(dt: number): void {
    let strongest = 0;

    for (let i = 0; i < this.count; i++) {
      const contact = this.contacts[i];
      if (contact.normal <= 0) continue;

      const { velocity: v, spin: w } = this;
      const vx = v.x + w.y * contact.rz - w.z * contact.ry;
      const vy = v.y + w.z * contact.rx - w.x * contact.rz;
      const vz = v.z + w.x * contact.ry - w.y * contact.rx;
      const out = vx * contact.nx + vy * contact.ny + vz * contact.nz;
      const slide = Math.hypot(vx - contact.nx * out, vy - contact.ny * out, vz - contact.nz * out);
      const hit = contact.normal;

      this.impact = Math.max(this.impact, saturate((hit - 90) / 1100));
      this.partImpact.part = contact.shape.part;
      this.partImpact.impulse = hit;
      this.partImpact.slide = slide * dt;
      this.onPart(this.partImpact);

      if (!contact.shape.metal) continue;

      const strength = saturate(slide / 9) * saturate((hit / dt / (MASS * GRAVITY)) * 1.6 + 0.12);
      if (strength <= strongest) continue;

      strongest = strength;
      this.scrape = Math.max(this.scrape, strength);
      this.scrapePoint.set(this.center.x + contact.rx, this.center.y + contact.ry, this.center.z + contact.rz);
      this.scrapeNormal.set(contact.nx, contact.ny, contact.nz);
      this.scrapeVelocity.set(vx, vy, vz);
      this.scrapeSide = Math.sign(-contact.shape.offset.x);
    }
  }

  private loaded(): number {
    let total = 0;

    for (let i = 0; i < this.count; i++) {
      if (this.contacts[i].normal > 0.08) total++;
    }

    return total;
  }

  private propped(): boolean {
    for (let i = 0; i < this.count; i++) {
      if (this.contacts[i].source && this.contacts[i].normal > 0) return true;
    }

    return false;
  }

  private rest(dt: number): void {
    const up = this.arm.set(0, 1, 0).applyQuaternion(this.quaternion).y;
    const balanced = up > 0.86 || (up < -0.86 && this.loaded() < 3);
    const still = this.velocity.lengthSq() < 0.02 && this.spin.lengthSq() < 0.05 && this.count >= 2 && (!balanced || this.propped());
    this.calm = still ? this.calm + dt : 0;

    if (this.calm < 0.35) return;

    this.asleep = true;
    this.velocity.set(0, 0, 0);
    this.spin.set(0, 0, 0);
  }
}
