import { Matrix4, Quaternion, Vector3, Vector4 } from 'three';
import { Random, clamp } from '../../core/math';
import type { Route } from '../../road/route';
import type { PropField } from './PropField';
import type { PropLibrary } from './PropLibrary';
import { CUT_HEIGHT } from './PropMaterial';
import { MODEL_INDEX, MODEL_NAMES } from './models';

interface Body {
  slot: number;
  s: number;
  position: Vector3;
  rotation: Quaternion;
  velocity: Vector3;
  spin: Vector3;
  center: Vector3;
  half: Vector3;
  still: number;
  bounce: number;
}

const GRAVITY = 9.81;
const STEP = 1 / 120;
const BITS = 72;
const FLYING = 10;
const STUMP = 20;
const WOODEN = /^(fenceplank|cattle)/;

export class Breakage {
  private readonly bodies: Body[] = [];
  private readonly bits: Body[] = [];
  private readonly random = new Random(9127);
  private readonly matrix = new Matrix4();
  private readonly look = new Vector4();
  private readonly scale = new Vector3(1, 1, 1);
  private readonly arm = new Vector3();
  private readonly point = new Vector3();
  private readonly flow = new Vector3();
  private readonly push = new Vector3();
  private readonly turned = new Quaternion();

  constructor(private course: Route, private readonly library: PropLibrary, private readonly field: PropField) {}

  travel(course: Route): void {
    this.course = course;
  }

  break(slot: number, model: number, s: number, velocity: Vector3): number {
    const { field, matrix, look, random } = this;
    const { low, high } = this.library.models[model];
    field.getMatrix(slot, matrix);
    field.getLook(slot, look);

    look.x += STUMP;
    const stump = field.add(model, matrix, look);
    look.x += FLYING - STUMP;
    field.setLook(slot, look);

    const speed = velocity.length();
    const center = new Vector3((low.x + high.x) / 2, (CUT_HEIGHT + high.y) / 2, (low.z + high.z) / 2);
    const half = new Vector3((high.x - low.x) / 2, (high.y - CUT_HEIGHT) / 2, (high.z - low.z) / 2);
    const position = new Vector3();
    const rotation = new Quaternion();
    matrix.decompose(position, rotation, this.scale);
    position.copy(center).applyMatrix4(matrix);

    const heavy = clamp(1.3 / (half.x + half.y), 0.5, 1);
    const spin = new Vector3().crossVectors(velocity, new Vector3(0, 1, 0)).multiplyScalar(clamp(0.9 / Math.max(0.4, half.y), 0.4, 1.6) * 0.62 * heavy);
    spin.clampLength(0, 15);
    spin.x += random.range(-1.4, 1.4);
    spin.y += random.range(-2.4, 2.4);
    spin.z += random.range(-1.4, 1.4);

    this.bodies.push({
      slot,
      s,
      position,
      rotation,
      velocity: velocity.clone().multiplyScalar(random.range(0.5, 0.72) * heavy).add(new Vector3(random.range(-0.6, 0.6), (1.1 + speed * 0.11) * heavy, random.range(-0.6, 0.6))),
      spin,
      center,
      half,
      still: 0,
      bounce: 0.22,
    });

    const wooden = WOODEN.test(MODEL_NAMES[model]);
    const count = clamp(Math.round(speed * (wooden ? 0.9 : 0.4)), 3, wooden ? 16 : 7);

    for (let i = 0; i < count; i++) {
      this.scatter(wooden ? MODEL_INDEX.splinter : MODEL_INDEX.shard, matrix, low, high, velocity, s, look.w);
    }

    return stump;
  }

  private scatter(model: number, source: Matrix4, from: Vector3, to: Vector3, velocity: Vector3, s: number, shade: number): void {
    const { random } = this;

    if (this.bits.length >= BITS) {
      const oldest = this.bits.shift();
      if (oldest) this.field.remove(oldest.slot);
    }

    const { low, high } = this.library.models[model];
    const position = new Vector3(random.range(from.x, to.x) * 0.8, CUT_HEIGHT + random.range(0, 0.6), random.range(-0.05, 0.05)).applyMatrix4(source);
    const rotation = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), new Vector3(random.range(-1, 1), random.range(-1, 1), random.range(-1, 1)).normalize());
    this.scale.set(1, 1, 1);
    const slot = this.field.add(model, new Matrix4().compose(position, rotation, this.scale), new Vector4(1, 1, 1, Math.min(shade % 4, 1.2)));

    this.bits.push({
      slot,
      s,
      position,
      rotation,
      velocity: velocity.clone().multiplyScalar(random.range(0.25, 1.05)).add(new Vector3(random.range(-1.8, 1.8), random.range(0.8, 4.2), random.range(-1.8, 1.8))),
      spin: new Vector3(random.range(-16, 16), random.range(-16, 16), random.range(-16, 16)),
      center: new Vector3().addVectors(low, high).multiplyScalar(0.5),
      half: new Vector3().subVectors(high, low).multiplyScalar(0.5),
      still: 0,
      bounce: 0.34,
    });
  }

  private advance(body: Body, dt: number): void {
    const { arm, point, flow, push, turned } = this;
    const { position, rotation, velocity, spin, half } = body;
    velocity.y -= GRAVITY * dt;
    velocity.multiplyScalar(1 - 0.12 * dt);
    spin.multiplyScalar(1 - 0.35 * dt);
    position.addScaledVector(velocity, dt);
    turned.set(spin.x * dt * 0.5, spin.y * dt * 0.5, spin.z * dt * 0.5, 0).multiply(rotation);
    rotation.set(rotation.x + turned.x, rotation.y + turned.y, rotation.z + turned.z, rotation.w + turned.w).normalize();

    const size = (half.x * half.x + half.y * half.y + half.z * half.z) / 3;
    let deepest = 0;
    let touching = 0;
    const floor = this.course.groundHeight(position.x, position.z, body.s);

    if (position.y - Math.hypot(half.x, half.y, half.z) > floor + 0.6) return;

    for (let i = 0; i < 8; i++) {
      arm.set(i & 1 ? half.x : -half.x, i & 2 ? half.y : -half.y, i & 4 ? half.z : -half.z).applyQuaternion(rotation);
      point.addVectors(position, arm);
      const ground = half.y > 0.4 ? this.course.groundHeight(point.x, point.z, body.s) : floor;
      const depth = ground - point.y;

      if (depth <= 0) continue;

      touching++;
      deepest = Math.max(deepest, depth);
      flow.crossVectors(spin, arm).add(velocity);

      if (flow.y < 0) {
        const lever = arm.x * arm.x + arm.z * arm.z;
        const mass = 1 / (1 + lever / Math.max(size, 1e-5));
        const lift = -flow.y * (1 + (flow.y < -0.8 ? body.bounce : 0)) * mass;
        const drag = Math.min(0.62 * lift, Math.hypot(flow.x, flow.z) * mass);
        const slide = Math.max(1e-5, Math.hypot(flow.x, flow.z));
        push.set((-flow.x / slide) * drag, lift, (-flow.z / slide) * drag);
        velocity.add(push);
        spin.add(flow.crossVectors(arm, push).divideScalar(Math.max(size, 1e-5)));
      }
    }

    if (touching > 0) {
      position.y += deepest * 0.6;
      spin.multiplyScalar(1 - 2.2 * dt);
      velocity.x *= 1 - 1.4 * dt;
      velocity.z *= 1 - 1.4 * dt;
    }

    const energy = velocity.lengthSq() + spin.lengthSq() * size;
    body.still = touching > 0 && energy < 0.05 ? body.still + dt : 0;
  }

  private place(body: Body): void {
    const { arm, matrix, scale } = this;
    arm.copy(body.center).applyQuaternion(body.rotation);
    scale.set(1, 1, 1);
    matrix.compose(this.point.subVectors(body.position, arm), body.rotation, scale);
    this.field.setMatrix(body.slot, matrix);
  }

  update(dt: number): void {
    const steps = clamp(Math.round(dt / STEP), 1, 8);
    const h = dt / steps;

    for (const list of [this.bodies, this.bits]) {
      for (const body of list) {
        if (body.still > 0.35) continue;

        for (let i = 0; i < steps; i++) {
          this.advance(body, h);
        }

        this.place(body);
      }
    }
  }

  forget(slot: number): void {
    const at = this.bodies.findIndex((body) => body.slot === slot);
    if (at >= 0) this.bodies.splice(at, 1);
  }

  sweep(s: number): void {
    while (this.bits.length > 0 && s - this.bits[0].s > 260) {
      const bit = this.bits.shift();
      if (bit) this.field.remove(bit.slot);
    }
  }

  shift(dx: number, dy: number, dz: number): void {
    for (const body of [...this.bodies, ...this.bits]) {
      body.position.x += dx;
      body.position.y += dy;
      body.position.z += dz;
    }
  }

  clear(): void {
    for (const bit of this.bits.splice(0)) {
      this.field.remove(bit.slot);
    }

    this.bodies.length = 0;
  }
}
