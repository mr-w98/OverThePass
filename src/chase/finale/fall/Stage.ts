import { Quaternion, Vector3 } from 'three';
import { clamp } from '../../../core/math';
import { RagdollJoint } from '../../../core/types';
import type { Route } from '../../../road/route';
import type { FinaleScene } from '../Ending';

const UP = new Vector3(0, 1, 0);
const LANE = -1.6;
const EDGE = 3.7;
const FAR_LEFT = 2;
const NEAREST = 5.9;
const FURTHEST = 6.7;
const USUAL = 6.4;

const spot = new Vector3();
const other = new Vector3();

export class Stage {
  readonly origin = new Vector3();
  readonly turn = new Quaternion();
  readonly wreck = new Vector3();
  side = 1;
  yaw = 0;
  s = 0;
  d = 0;
  near = 0;
  wreckAlong = USUAL;
  wreckAside = 0;
  kicked = 1;

  private road: Route | null = null;
  private free: (along: number) => number = () => LANE;
  private clear: (along: number) => number = () => LANE;
  private level: (x: number, z: number) => number = () => 0;

  begin({ state, creature, hunt, road, path }: FinaleScene): void {
    const { crash } = state;
    const pelvis = crash.joints[RagdollJoint.Pelvis];
    this.road = road ?? null;
    this.side = hunt.side >= 0 ? 1 : -1;
    this.near = 0;
    this.level = (x, z) => road?.groundHeight(x, z, this.s + this.near) ?? creature.ground?.(x, z) ?? pelvis.y - 0.1;

    if (road) {
      const me = road.project(pelvis.x, pelvis.z, state.s);
      this.s = me.s;
      const mine = clamp(me.d, -EDGE, EDGE);
      this.free = (along) => path?.lineAhead(this.s, mine, along) ?? mine;
      this.clear = (along) => {
        const line = path?.lineAhead(this.s, LANE, along) ?? LANE;

        return clamp(LANE, line - 0.5, line + 0.5);
      };
      this.d = clamp(mine, this.free(0) - 0.4, this.free(0) + 0.4);
      const kept = Math.abs(this.free(-6) - mine) < 0.5 && Math.abs(this.free(6) - mine) < 0.5;
      if (kept) this.d = mine;
      this.yaw = road.frameAt(this.s).yaw;
      const { bike } = crash;
      const it = road.project(bike.position.x, bike.position.z, state.s);
      const ahead = it.s - this.s;
      this.wreckAlong = ahead > 0.5 ? clamp(ahead, NEAREST, FURTHEST) : USUAL;
      this.wreckAside = clamp(it.d - this.d, -0.5, 0.5);
    } else {
      this.s = 0;
      this.d = 0;
      this.yaw = state.yaw;
      this.free = () => 0;
      this.clear = () => 0;
      spot.subVectors(crash.bike.position, pelvis);
      this.wreckAlong = USUAL;
      this.wreckAside = 0;
    }

    this.kicked = this.d > FAR_LEFT ? 1 : -1;
    this.place(pelvis);
  }

  private place(pelvis: Vector3): void {
    const { road, origin } = this;
    if (road) road.toWorld(this.s, this.d, origin);
    else origin.copy(pelvis);

    origin.y = this.level(origin.x, origin.z);
    this.turn.setFromAxisAngle(UP, this.yaw);
    this.at(this.wreckAlong, this.wreckAside, 0, this.wreck);
  }

  height(x: number, z: number): number {
    return this.level(x, z);
  }

  laneAt(along: number): number {
    return this.clear(along);
  }

  at(along: number, aside: number, up: number, out: Vector3): Vector3 {
    const { road } = this;

    if (road) {
      road.toWorld(this.s + along, this.d + aside, out);
      out.y += up;
    } else {
      out.set(-Math.sin(this.yaw) * along - Math.cos(this.yaw) * aside, 0, -Math.cos(this.yaw) * along + Math.sin(this.yaw) * aside).add(this.origin);
      out.y = this.level(out.x, out.z) + up;
    }

    return out;
  }

  yawAt(along: number): number {
    return this.road ? this.road.frameAt(this.s + along).yaw : this.yaw;
  }

  slopeAt(along: number, out: Vector3): Vector3 {
    this.at(along + 0.6, 0, 0, spot);
    this.at(along - 0.6, 0, 0, other);

    return out.subVectors(spot, other).normalize();
  }

  shift(dx: number, dy: number, dz: number): void {
    this.origin.add(spot.set(dx, dy, dz));
    this.wreck.add(spot);
  }
}
