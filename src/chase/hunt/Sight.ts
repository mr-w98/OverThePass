import type { Vector3 } from 'three';
import { clamp, saturate, smoothstep } from '../../core/math';
import { type CourseFrame, ROAD, createFrame } from '../../road/course';
import type { Route } from '../../road/route';

const SAMPLES = 6;
const FARTHEST = 160;
const NEARBY = 14;
const WILD = 13;

export class Sight {
  veil = 0;
  open = true;

  private readonly frame: CourseFrame = createFrame();

  constructor(private readonly route: Route) {}

  look(from: Readonly<Vector3>, fromS: number, to: Readonly<Vector3>, toS: number, range: number): void {
    const { route, frame } = this;
    let buried = 0;
    let woods = 0;

    if (range < FARTHEST) {
      for (let i = 1; i <= SAMPLES; i++) {
        const t = i / (SAMPLES + 1);
        const s = fromS + (toS - fromS) * t;
        const x = from.x + (to.x - from.x) * t;
        const z = from.z + (to.z - from.z) * t;
        const y = from.y + (to.y - from.y) * t + 1.35;
        route.frameAt(s, frame);
        const along = -(x - frame.x) * Math.sin(frame.yaw) - (z - frame.z) * Math.cos(frame.yaw);
        const bent = 1 - clamp((-(x - frame.x) * Math.cos(frame.yaw) + (z - frame.z) * Math.sin(frame.yaw)) * frame.kappa, -0.5, 0.6);
        const at = s + clamp(along / bent, -12, 12);
        route.frameAt(at, frame);
        const d = -(x - frame.x) * Math.cos(frame.yaw) + (z - frame.z) * Math.sin(frame.yaw);
        if (Math.abs(d) > WILD && range < NEARBY) continue;

        const ground = route.crossHeight(at, clamp(d, -WILD * 2, WILD * 2));
        buried = Math.max(buried, smoothstep(-0.35, 0.45, ground - y));
        woods = Math.max(woods, smoothstep(ROAD.ditchEnd, ROAD.ditchEnd + 5, Math.abs(d)) * route.canopyAt(at));
      }
    } else {
      buried = 1;
    }

    this.open = buried < 0.4;
    const mist = 1 - Math.exp(-((range / 78) ** 1.6));
    this.veil = saturate(1 - (1 - buried) * (1 - 0.8 * woods) * (1 - mist));
  }
}
