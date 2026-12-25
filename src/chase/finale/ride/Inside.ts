import { Matrix4, type Mesh, type PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { smoothstep } from '../../../core/math';
import { atmosphere } from '../../../render/atmosphere';
import { lampUniforms } from '../../../render/lamps';
import { pane } from '../../../render/pane';
import { Frame } from '../frame';
import { Track } from '../track';
import { RIDE as R } from './beats';
import { Blood } from './Blood';
import { Glass } from './Glass';
import type { RideAssets } from './library';
import { Maw, type MawPose } from './Maw';
import { Smear } from './Smear';
import { Drool } from './Strands';

const AT = new Track([
  [10.44, 0, 0.225, -0.01, -86], [10.52, 0, 0.13, -0.075, -46], [10.6, 0, 0.044, -0.112, -10], [10.7, 0, 0.012, -0.111, -3], [R.scrape, 0, 0.006, -0.108, -1], [R.scrape + 0.7, 0, 0, -0.106, 0], [R.cracks[0], 0, 0, -0.106, 0], [R.cracks[1], 0.002, 0, -0.105, 0.5], [R.cracks[2], -0.002, 0.001, -0.106, 0],
  [R.swallow, 0, 0, -0.108, 0], [R.swallow + 0.28, 0, -0.008, -0.186, 3], [R.cracks[3], 0, -0.006, -0.178, 2], [R.burst - 0.05, 0, -0.012, -0.212, 3], [R.burst + 0.1, 0, -0.012, -0.22, 3], [R.black, 0, -0.014, -0.262, 4],
]);
const UPPER = new Track([[10.44, 0.3], [10.6, 0.08], [10.7, 0.0], [R.scrape, -0.035], [R.scrape + 0.7, -0.1], [R.cracks[0] - 0.06, -0.1], [R.cracks[0], -0.125], [R.cracks[1], -0.13], [R.cracks[2], -0.14], [R.swallow, -0.12], [R.swallow + 0.28, -0.02], [R.burst - 0.06, -0.07], [R.burst + 0.05, -0.2], [R.black, -0.34]]);
const LOWER = new Track([[10.44, 0.95], [R.scrape, 0.62], [R.scrape + 0.35, 0.34], [R.cracks[0] - 0.08, 0.05], [R.cracks[0], 0.02], [R.cracks[1], 0.005], [R.cracks[2] - 0.08, -0.01], [R.cracks[2], -0.05], [R.swallow, -0.03], [R.swallow + 0.28, 0.02], [R.burst - 0.06, -0.04], [R.burst + 0.05, -0.18], [R.black, -0.32]]);
const SQUEEZE = new Track([[R.swallow - 0.1, 0, 0.21, 0.05], [R.swallow + 0.2, 0.3, 0.17, 0.05], [R.cracks[3], 0.2, 0.15, 0.05], [R.burst - 0.06, 0.42, 0.14, 0.055], [R.burst + 0.1, 0.5, 0.13, 0.06], [R.black, 0.85, 0.11, 0.07]]);
const CRACK = new Track([
  [R.cracks[0] - 0.01, -0.1], [R.cracks[0] + 0.03, 0.12], [R.cracks[0] + 0.3, 0.3], [R.cracks[1] - 0.01, 0.34], [R.cracks[1] + 0.03, 1.24], [R.cracks[1] + 0.3, 1.42], [R.cracks[2] - 0.01, 1.5], [R.cracks[2] + 0.04, 2.3], [R.cracks[2] + 0.4, 2.55],
  [R.cracks[3] - 0.01, 2.7], [R.cracks[3] + 0.05, 3.35], [R.burst, 4],
]);
const FOG = new Track([[R.breath, 0], [R.breath + 0.3, 0.8], [R.engulf, 0.62], [R.engulf + 0.3, 0.3], [R.scrape + 0.6, 0.12], [R.cracks[1], 0.08], [R.swallow, 0.16], [R.cracks[3], 0.1], [R.burst, 0.12]]);
const SHADE = new Track([[R.engulf - 0.05, 0], [R.engulf + 0.14, 0.45], [R.engulf + 0.3, 1], [R.engulf + 0.42, 0.9], [R.scrape + 0.1, 0.25], [R.scrape + 0.5, 0]]);
const DROOL = new Track([[10.44, 0.9], [R.scrape, 1.1], [R.scrape + 0.6, 0.8], [R.cracks[0], 0.7], [R.cracks[1], 0.8], [R.swallow, 0.55], [R.burst, 0.3], [R.black, 0.2]]);
const DENT = new Track([[R.swallow + 0.2, 0], [R.cracks[3], 0.03], [R.burst - 0.02, 0.06], [R.burst + 0.06, 0.16], [R.crush, 0.2], [R.crush + 0.1, 0.46], [R.black, 0.8]]);
const SPLASHES = [
  ...R.strands.map((at, i) => ({ at: at + 0.05, count: 2 + i, x: 0.05 - i * 0.012, y: -0.02 + i * 0.006, spread: 0.022, most: 0.16, vx: -0.02, vy: 0.02 })),
  { at: R.sever + 0.05, count: 26, x: 0.048, y: -0.014, spread: 0.03, most: 0.95, vx: -0.05, vy: 0.05 },
  { at: R.sever + 0.09, count: 34, x: 0.004, y: 0.006, spread: 0.05, most: 0.16, vx: -0.07, vy: 0.03 },
  { at: R.sever + 0.17, count: 8, x: 0.062, y: 0, spread: 0.026, most: 0.7, vx: -0.03, vy: 0.04 },
  ...Array.from({ length: 5 }, (_, i) => ({ at: R.sever + 0.52 + i * 0.52, count: 5 - Math.floor(i / 2), x: 0.066 - i * 0.003, y: -0.024, spread: 0.018, most: 0.4 - i * 0.05, vx: -0.03, vy: 0.04 })),
];
const ARC = 0.177;
const TIPS_UP = [-0.284, -0.17, -0.052, 0.058, 0.162, 0.268];
const TIPS_LOW = [-0.236, -0.136, -0.046, 0.038, 0.122, 0.218];

const place = new Vector3();
const outside = new Vector3();
const turn = new Quaternion();
const maw = new Frame();
const world = new Matrix4();
const inward = new Matrix4();
const own = new Matrix4();
const local = new Frame();
const ACROSS = new Vector3(1, 0, 0);

export class Inside {
  readonly maw: Maw;
  readonly glass: Glass;
  readonly smear = new Smear();
  readonly blood = new Blood(this.smear);
  readonly drool = new Drool();
  private splashed = 0;
  private readonly pose: MawPose = { upper: 0, lower: 0, squeeze: 0, squeezeAt: 0.17, squeezeWide: 0.05, open: 0.05, hull: 1, strain: 0, snapped: 0 };

  constructor(private readonly assets: RideAssets) {
    this.maw = new Maw(assets);
    this.glass = new Glass(assets, this.smear.texture);
  }

  act(stage: Frame, head: Frame, camera: PerspectiveCamera, time: number, dt: number, wind: number): void {
    const { glass, pose } = this;
    const { uniforms } = glass;
    const front = Math.min(1, lampUniforms.uFront.value.w);
    outside.copy(atmosphere.uAmbientSky.value).multiplyScalar(0.42).addScaledVector(place.set(0.105, 0.112, 0.118), front);
    this.maw.root.visible = time > 10.44;
    glass.root.visible = true;
    glass.place(head, smoothstep(0, 0.3, time));
    uniforms.uOutside.value.copy(outside);
    uniforms.uClock.value = time;
    uniforms.uCrack.value = CRACK.at(time);
    uniforms.uFog.value = time < R.breath ? 0 : FOG.at(time);
    uniforms.uSlick.value = smoothstep(R.engulf, R.cracks[0], time);
    glass.gore.value = smoothstep(R.sever, R.surge, time);
    glass.dent.value.x = DENT.at(time);
    glass.shards.fly(time - R.burst);
    glass.pane.visible = time < R.burst + 0.012;
    pane.cells = this.assets.cells;
    pane.crack = uniforms.uCrack.value;
    pane.amount = glass.pane.visible && time > R.cracks[0] ? 1 : 0;
    this.score(time);
    while (this.splashed < SPLASHES.length && SPLASHES[this.splashed].at <= time) {
      const { count, x, y, spread, most, vx, vy } = SPLASHES[this.splashed++];
      this.smear.spray(count, x, y, spread, 0.004, most, vx, vy);
    }

    this.blood.step(dt, wind, head, time > R.loom);
    this.smear.washing = 2.4 * smoothstep(R.sever + 0.1, R.sever + 0.3, time) * (1 - smoothstep(R.stare, R.unhinge[0], time)) + 0.05;
    this.smear.step(dt);

    uniforms.uShade.value = SHADE.at(time);
    this.drool.mesh.visible = false;
    if (time <= 10.44) return;

    AT.into(time, place);
    turn.setFromAxisAngle(ACROSS, (AT.at(time, 3) * Math.PI) / 180);
    maw.at.copy(place).applyQuaternion(head.turn).add(head.at);
    maw.turn.copy(head.turn).multiply(turn);
    pose.upper = UPPER.at(time);
    pose.lower = LOWER.at(time);
    pose.squeeze = SQUEEZE.at(time, 0);
    pose.squeezeAt = SQUEEZE.at(time, 1);
    pose.squeezeWide = SQUEEZE.at(time, 2);
    pose.open = 0.045 + 0.118 * 0.5 * (pose.upper + pose.lower);
    pose.hull = 1 - 0.9 * smoothstep(R.burst, R.black, time);
    pose.strain = smoothstep(R.scrape, R.cracks[0], time) * 0.4 + 0.6 * smoothstep(R.swallow - 0.05, R.swallow + 0.25, time);
    pose.snapped = smoothstep(R.swallow + 0.05, R.burst, time);
    this.maw.reveal(time > R.swallow - 0.12, time > R.crush + 0.06);
    this.lap(time);
    local.set(place, turn).matrix(own);
    stage.matrix(world).multiply(maw.matrix(inward));
    inward.copy(world).invert().multiply(camera.matrixWorld);
    this.maw.pose(maw, inward, own, pose, outside, time);
    maw.at.add(place.set(0, 0.118 * pose.upper, 0).applyQuaternion(maw.turn));
    this.drool.hang(maw, DROOL.at(time), time, 0.55, outside);
  }

  private score(time: number): void {
    const { uTips } = this.glass.uniforms;
    const upper = 0.066 - 0.118 * -UPPER.at(time) - 0.031 + 0.024 * (1 - smoothstep(10.6, R.scrape, time)) - 0.052;
    const lower = -0.066 - 0.118 * LOWER.at(time) + 0.028 + 0.004;

    TIPS_UP.forEach((t, i) => {
      const drawn = smoothstep(R.scrape - 0.02, R.scrape + 0.05, time);
      uTips.value[i].set(t * ARC * 0.92, 0.056, Math.min(0.056, upper + 0.052 - 0.004), 0.0072 * drawn);
    });

    TIPS_LOW.forEach((t, i) => {
      uTips.value[i + 6].set(t * ARC * 0.92, -0.056, Math.max(-0.056, lower), 0.0056 * smoothstep(R.cracks[0] - 0.3, R.cracks[0] - 0.1, time));
    });
  }

  private lap(time: number): void {
    const { tongue } = this.maw;
    const lick = Math.sin(time * 2.9 - 1) * smoothstep(R.scrape + 0.5, R.cracks[0], time);
    const swallow = smoothstep(R.swallow - 0.05, R.swallow + 0.2, time);
    tongue[0].set(0, -0.08, 0.2);
    tongue[1].set(0, -0.078 + 0.012 * swallow, 0.155);
    tongue[2].set(0.004 * lick, -0.072 + 0.018 * swallow, 0.11);
    tongue[3].set(0.012 * lick, -0.064 + 0.014 * swallow, 0.068);
    tongue[4].set(0.022 * lick, -0.056, 0.034);
    tongue[5].set(0.034 * lick, -0.046 + 0.006 * Math.cos(time * 2.9), 0.012);
  }

  get players(): readonly Mesh[] {
    const { maw, glass, blood } = this;

    return [...maw.meshes, glass.pane, glass.rim, glass.shards.mesh, blood.mesh, this.drool.mesh];
  }

  reset(): void {
    this.maw.root.visible = false;
    this.drool.mesh.visible = false;
    this.glass.root.visible = false;
    pane.amount = 0;
    pane.crack = 0;
    this.splashed = 0;
    this.smear.reset();
    this.blood.reset();
  }
}
