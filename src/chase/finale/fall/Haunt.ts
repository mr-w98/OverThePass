import { Vector3 } from 'three';
import { clamp, lerp, smoothstep } from '../../../core/math';
import type { ClearGround } from '../Ending';
import { Track } from '../track';
import { ACT as FALL } from './beats';
import type { Stage } from './Stage';

export const LAIR = -6.75;
const TURNS = new Track([[FALL.leave, 0], [15.6, 0.34], [16.15, 0.88], [16.7, 1.3], [17.25, 1.5], [18, 1.56]]);
const TREAD = new Track([[FALL.leave, 0], [15.6, 0.35], [16.15, 1], [16.7, 1.75], [17.25, 2.55], [18.2, 3.8]]);
const NEAREST = 78;
const FURTHEST = 150;
const PACE = 6;
const BERTH = 6.1;
const ROOM = 1.5;
const STEEP = 0.85;
const ASKEW = 0.3;
const LUNGE = 2.1;

const spot = new Vector3();
const other = new Vector3();

export class Haunt {
  readonly at = new Vector3();
  yaw = 0;
  pitch = 0;
  roll = 0;
  along = NEAREST;

  private stage!: Stage;
  private aside = 0;
  private side = -1;

  begin(stage: Stage, clear?: ClearGround): void {
    this.stage = stage;
    let best = Infinity;

    for (let along = NEAREST; along <= FURTHEST; along += PACE) {
      for (const side of [-1, 1]) {
        const d = side * BERTH;
        stage.near = along;
        stage.at(along, d - stage.d, 0, spot);
        const rise = Math.abs(stage.height(spot.x, spot.z) - spot.y);
        const bend = Math.abs(stage.yawAt(along) - stage.yawAt(along - 40));
        const open = !clear || (clear(stage.s + along - 3.5, d, 5, ROOM) && clear(stage.s + along - 4, side * 4.4, 4, 0.8));
        const cost = (open ? 0 : 10) + (side < 0 ? 0 : 2) + 3 * Math.max(0, rise - STEEP) + 1.5 * clamp(bend, 0, 1.5) + 0.004 * (along - NEAREST);
        if (cost >= best) continue;

        best = cost;
        this.along = along;
        this.aside = d;
        this.side = side;
      }
    }

    stage.near = 0;
  }

  private sway(time: number): void {
    this.pitch = 0;
    this.roll = 0;

    FALL.trudges.forEach((at, i) => {
      const since = time - at;
      const weight = since < 0 ? smoothstep(-0.4, 0, since) : Math.exp(-6 * since);
      this.roll += (i % 2 ? 0.055 : -0.055) * weight;
      this.pitch -= 0.045 * (since < 0 ? 0 : Math.exp(-7 * since) * Math.sin(16 * since));
      this.at.y -= 0.06 * (since < 0 ? 0 : Math.exp(-8 * since) * Math.sin(14 * since));
    });
  }

  leave(time: number): void {
    const { stage } = this;
    const out = stage.d < 0 ? -1 : 1;
    const turned = TURNS.at(time);
    const gone = TREAD.at(time);
    const along = LAIR + Math.cos(turned) * gone * 0.6 + 0.5 * Math.sin(turned);
    const aside = out * (Math.sin(turned * 0.8) * gone + 0.3 * (1 - Math.cos(turned)));
    stage.at(along, aside, 0, this.at);
    this.at.y = stage.height(this.at.x, this.at.z);
    this.yaw = stage.yawAt(LAIR) + out * turned;
    this.sway(time);
  }

  lurk(time: number): void {
    const { stage, side } = this;
    const lunge = smoothstep(FALL.strike, FALL.black + 0.08, time);
    const load = smoothstep(FALL.gather, FALL.strike - 0.1, time) * (1 - lunge);
    stage.near = this.along;
    stage.at(this.along, this.aside - stage.d, 0, this.at);
    this.at.y = stage.height(this.at.x, this.at.z);
    this.yaw = stage.yawAt(this.along) + Math.PI + side * lerp(ASKEW, 1.05, 0.35 * load + lunge * 0.65);
    other.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this.at.addScaledVector(other, LUNGE * lunge - 0.16 * load);
    this.at.y += 0.35 * lunge - 0.05 * load;
    this.pitch = -0.02 * Math.sin(time * 1.7) - 0.05 * load + 0.1 * lunge;
    this.roll = 0.02 * Math.sin(time * 1.1 + 1) - side * 0.05 * load;
  }

  preyAt(time: number): number {
    return this.along - 10.5 - (FALL.strike - time) * lerp(23, 19, smoothstep(FALL.glimmer, FALL.strike, time));
  }

  shift(by: Vector3): void {
    this.at.add(by);
  }
}
