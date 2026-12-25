import { Quaternion, Vector3 } from 'three';
import { clamp } from '../../core/math';
import type { CoursePoint } from '../../road/course';
import type { Route } from '../../road/route';
import type { Missile } from './types';

export const POST = { half: 0.5, radius: 0.045 };

const GRAVITY = 9.81;
const SOARING = 3.2;
const BOUNCE = 0.34;
const REST = 0.35;
const LONGEST = 9;
const LOUD = 0.9;

export class Javelin {
  readonly tip = new Vector3();
  readonly butt = new Vector3();
  s = 0;
  d = 0;
  grounded = false;

  private readonly spin = new Vector3();
  private readonly axis = new Vector3();
  private readonly turn = new Quaternion();
  private readonly up = new Vector3(0, 1, 0);
  private readonly spot: CoursePoint = { s: 0, d: 0 };
  private calm = 0;
  private soars = false;
  private age = 0;

  constructor(private readonly route: Route) {}

  hurl(missile: Missile, target: Readonly<Vector3>, seconds: number, s: number, whirl: number): void {
    const { velocity, position } = missile;
    velocity.subVectors(target, position).divideScalar(seconds);
    velocity.y += 0.5 * SOARING * seconds;
    this.soars = true;
    this.grounded = false;
    this.spin.set(velocity.z, 0, -velocity.x).normalize().multiplyScalar(whirl);
    this.s = s;
    this.calm = 0;
    this.age = 0;
    missile.held = false;
    missile.flying = true;
    this.ends(missile);
  }

  point(missile: Missile, direction: Readonly<Vector3>): void {
    missile.quaternion.setFromUnitVectors(this.up, this.axis.copy(direction).normalize());
    this.ends(missile);
  }

  private ends({ position, quaternion }: Missile): void {
    this.axis.set(0, POST.half, 0).applyQuaternion(quaternion);
    this.tip.addVectors(position, this.axis);
    this.butt.subVectors(position, this.axis);
  }

  step(missile: Missile, dt: number): number {
    const { position, velocity, quaternion } = missile;
    velocity.y -= (this.soars ? SOARING : GRAVITY) * dt;
    position.addScaledVector(velocity, dt);
    this.age += dt;
    const whirl = this.spin.length();

    if (whirl > 1e-3) {
      quaternion.premultiply(this.turn.setFromAxisAngle(this.axis.copy(this.spin).divideScalar(whirl), whirl * dt)).normalize();
    }

    this.ends(missile);
    const loud = this.touchDown(missile, dt);
    this.calm = velocity.lengthSq() < REST ** 2 && loud === 0 ? this.calm + dt : 0;
    if (this.calm > 0.3 || this.age > LONGEST) missile.flying = false;

    return loud;
  }

  private touchDown(missile: Missile, dt: number): number {
    const { route, tip, butt } = this;
    const { position, velocity } = missile;
    route.project(position.x, position.z, this.s, this.spot);
    this.s = this.spot.s;
    this.d = this.spot.d;
    const deepTip = route.groundHeight(tip.x, tip.z, this.s) + POST.radius - tip.y;
    const deepButt = route.groundHeight(butt.x, butt.z, this.s) + POST.radius - butt.y;
    const deep = Math.max(deepTip, deepButt);
    if (deep <= 0) return 0;

    this.soars = false;
    this.grounded = true;

    position.y += deep;
    this.ends(missile);
    const hit = Math.max(0, -velocity.y);
    if (velocity.y < 0) velocity.y = hit > 0.8 ? hit * BOUNCE : 0;

    const first = hit > LOUD;
    const keep = first ? 0.72 : Math.exp(-1.9 * dt);
    velocity.x *= keep;
    velocity.z *= keep;
    const lower = deepTip > deepButt ? 1 : -1;
    this.axis.subVectors(tip, butt).multiplyScalar(lower);
    const steep = clamp(-this.axis.y, 0, 1);
    this.spin.multiplyScalar(first ? 0.55 : Math.exp(-5 * dt));
    this.spin.x += this.axis.z * steep * 22 * dt;
    this.spin.z -= this.axis.x * steep * 22 * dt;

    return first ? clamp(hit / 7, 0.15, 1) : 0;
  }

  shift(dx: number, dy: number, dz: number): void {
    for (const point of [this.tip, this.butt]) {
      point.x += dx;
      point.y += dy;
      point.z += dz;
    }
  }
}
