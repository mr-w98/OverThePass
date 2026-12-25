import { Vector3 } from 'three';
import { clamp, lerp, smoothstep } from '../../../core/math';
import { SurfaceKind } from '../../../core/types';
import { HANDS } from '../../creature/Arm';
import { createHunt } from '../../hunt/state';
import { Attack, CueKind, type HuntCue, type HuntState, Limb, Phase } from '../../hunt/types';
import { Track } from '../track';
import { ACT as FALL } from './beats';
import type { Stage } from './Stage';
import type { Bearing, Titan } from './Titan';

export const STAND = 2.35;
const TRAIL = 0.39;
const APART = 0.13;
const LEAVES = 0.34;
const RAISED = 0.52;
const PLANTS = FALL.steps;
const REST = PLANTS.length - 1;
const LANDS = [0.75, 1.75, 2.75, 3.75, 4.25] as const;
const WHOLE = LANDS[REST];
const PROGRESS = new Track([[-0.4, -0.55], [0.3, -0.16], [FALL.shove, 0], [0.86, 0.06], [PLANTS[0], 0.34], [PLANTS[1], 1.24], [PLANTS[2], 2.24], [PLANTS[3], 3.26], [PLANTS[4], 4.08], [FALL.halt + 0.2, WHOLE]]);
const KICK_OUT = new Track([[LEAVES, 0], [RAISED, -0.05], [FALL.shove, 0.52], [0.8, 0.66], [0.92, 0.5], [PLANTS[0], 0]]);
const KICK_UP = new Track([[LEAVES, 0], [RAISED, 0.36], [FALL.shove, 0.44], [0.8, 0.52], [0.92, 0.36], [PLANTS[0], 0]]);
const KICK_FORE = new Track([[LEAVES, 0], [RAISED, 0.3], [FALL.shove, 0.72], [0.8, 0.86], [0.92, 0.94], [PLANTS[0], 1]]);
const RECOIL = new Track([[0.3, 0], [RAISED, -0.5], [FALL.shove, 1], [0.86, 0.72], [PLANTS[0], 0]]);

const spot = new Vector3();
const other = new Vector3();

export class Stride {
  readonly hunt: HuntState = createHunt();
  readonly cues: HuntCue[] = [];
  out = 1;

  private stage!: Stage;
  private serial = 0;
  private landed = 0;
  private readonly lifted: [number, number] = [0, 0];

  begin(stage: Stage, from: Readonly<HuntState>): void {
    this.stage = stage;
    this.out = stage.kicked;
    this.landed = 0;
    this.cues.length = 0;
    Object.assign(this.hunt, { time: from.time, phase: Phase.Chasing, attack: Attack.None, gap: 1, range: 1, side: from.side, cadence: 0, speed: 2, pace: 2, lift: 0, pitch: 0, lean: 0, veil: 1, fallen: true, grip: 0, wind: 0, strike: 0, fall: 0, since: 0, rush: 0, leer: 0, pull: 0, climb: 0 });
  }

  private get lead(): 0 | 1 {
    return this.out > 0 ? 1 : 0;
  }

  private alongAt(share: number): number {
    return lerp(this.stage.wreckAlong + 0.25, STAND, share / WHOLE);
  }

  private asideAt(share: number): number {
    const { stage, out } = this;

    return lerp(stage.wreckAside - 1.3 * out, stage.wreckAside * 0.4, smoothstep(0.5, 3.4, share));
  }

  along(time: number): number {
    return this.alongAt(PROGRESS.at(time));
  }

  rootAt(time: number, out: Vector3): Vector3 {
    const share = PROGRESS.at(time);

    return this.stage.at(this.alongAt(share), this.asideAt(share), 0, out);
  }

  private footing(foot: number, n: number, out: Vector3): Vector3 {
    const share = n < 0 ? (foot === this.lead ? -1.05 : -0.25) : LANDS[n];
    const along = this.alongAt(share) + (n === REST || n === REST - 1 ? (foot === 0 ? 0.36 : 0.42) - TRAIL : 0) + TRAIL;

    return this.stage.at(along, this.asideAt(Math.max(0, share)) + (foot === 0 ? -APART : APART), 0, out);
  }

  step(time: number, dt: number): void {
    const { hunt, stage, cues } = this;
    cues.length = 0;
    hunt.time += dt;
    hunt.since += dt;
    this.rootAt(time, hunt.position);
    this.rootAt(time + 0.05, hunt.velocity).sub(hunt.position).multiplyScalar(20).setY(0);
    hunt.speed = Math.max(0.3, hunt.velocity.length());
    hunt.yaw = stage.yawAt(this.along(time)) + Math.PI;
    hunt.stride = (PROGRESS.at(time) * 0.5 + 2) % 1;

    for (const limb of hunt.limbs) {
      limb.planted = true;
      limb.withheld = false;
      limb.swing = 1;
      limb.at.copy(hunt.position);
      limb.from.copy(hunt.position);
    }

    while (this.landed < PLANTS.length && PLANTS[this.landed] <= time) {
      const n = this.landed++;
      const foot = n % 2 === 0 ? this.lead : 1 - this.lead;
      const which = foot === 0 ? Limb.FootLeft : Limb.FootRight;
      cues.push({ id: --this.serial, kind: CueKind.Footfall, time: hunt.time, side: hunt.side, strength: 0.75, attack: Attack.None, limb: which, surface: SurfaceKind.Asphalt, water: 0.6, position: this.footing(foot, n, spot).clone() });
    }
  }

  pose(bearing: Bearing, titan: Titan, time: number): void {
    const walking = 1 - smoothstep(PLANTS[REST - 1], FALL.halt + 0.25, time);
    if (time > FALL.halt + 0.3) return;

    const { out, lead, lifted } = this;

    for (const foot of [0, 1] as const) {
      const goal = bearing.feet[foot];
      const first = foot === lead ? 0 : 1;
      let last = -1;
      for (let n = first; n < PLANTS.length && PLANTS[n] <= time; n += 2) last = n;

      const next = last < 0 ? first : last + 2;
      this.footing(foot, last, goal);
      lifted[foot] = 0;
      bearing.heels[foot] = 0;

      if (next < PLANTS.length) {
        const kick = next === 0;
        const from = kick ? LEAVES : PLANTS[next - 1] + 0.05;
        const swing = clamp((time - from) / (PLANTS[next] - from), 0, 1);
        this.footing(foot, next, other);

        if (kick) {
          goal.lerp(other, KICK_FORE.at(time));
          this.stage.at(this.along(time), this.asideAt(PROGRESS.at(time)) + KICK_OUT.at(time) * out, KICK_UP.at(time), other);
          this.stage.at(this.along(time), this.asideAt(PROGRESS.at(time)), 0, spot);
          goal.add(other.sub(spot));
          lifted[foot] = Math.min(1, KICK_UP.at(time) / 0.4);
          bearing.heels[foot] = 34 * smoothstep(0.12, LEAVES, time) * (1 - smoothstep(RAISED, FALL.shove, time));
        } else {
          const ahead = smoothstep(0.02, 0.96, swing);
          goal.lerp(other, ahead);
          goal.y += 0.15 * Math.sin(Math.PI * Math.pow(swing, 0.8));
          lifted[foot] = Math.sin(Math.PI * swing);
          bearing.heels[foot] = 42 * smoothstep(from - 0.16, from + 0.06, time) * (1 - smoothstep(0.3, 0.75, swing));
        }
      }

      titan.into(goal, goal);
    }

    this.weigh(bearing, time, walking);
  }

  private weigh(bearing: Bearing, time: number, walking: number): void {
    const { out, lifted } = this;
    const over = lifted[0] - lifted[1];
    const recoil = RECOIL.at(time);
    const { pelvis, hips, chest, head, long, short, feet } = bearing;
    const split = clamp(feet[0].z - feet[1].z, -1.1, 1.1);
    pelvis.x += (0.075 * over - 0.09 * out * recoil) * walking;
    pelvis.y += (0.035 * Math.abs(over) - 0.07 - 0.03 * Math.max(0, recoil)) * walking;
    pelvis.z += 0.1 * recoil * walking;
    hips.y += (-15 * split + 16 * out * recoil) * walking;
    hips.z += (-6 * over + 7 * out * recoil) * walking;
    hips.x += -9 * recoil * walking;
    chest.y += (13 * split - 20 * out * recoil) * walking;
    chest.z += (4.5 * over + 9 * out * recoil) * walking;
    chest.x += (7 - 13 * recoil) * walking;
    head.x += 0.03 * over * walking;
    head.y -= 0.05 * walking;
    long.palm.x += (0.05 + 0.1 * recoil) * walking;
    long.palm.y += 0.09 * Math.abs(split) * walking;
    long.palm.z += (0.42 * split + 0.24 * recoil * out) * walking;
    long.along.z += (0.3 * split - 0.15) * walking;
    long.grasp = HANDS.limp;
    short.palm.z -= 0.1 * split * walking;
    bearing.jaw += 0.16 * Math.max(0, recoil);
    bearing.strain = Math.max(bearing.strain, 0.5 * Math.max(0, recoil));
  }

  jolt(time: number): number {
    let sum = 0;

    for (const at of [FALL.shove, ...PLANTS]) {
      const since = time - at;
      if (since < 0 || since > 0.6) continue;

      const near = at === FALL.shove ? 1 : 0.35 + 0.65 * smoothstep(1, 3.6, PROGRESS.at(at));
      sum += near * Math.exp(-11 * since) * Math.sin(38 * since);
    }

    return sum;
  }

  shift(by: Vector3): void {
    this.hunt.position.add(by);

    for (const { from, at } of this.hunt.limbs) {
      from.add(by);
      at.add(by);
    }
  }
}
