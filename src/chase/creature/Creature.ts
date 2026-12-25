import { Group, Matrix4, type Object3D, type PerspectiveCamera, Vector3 } from 'three';
import { BIKE } from '../../bike/dimensions';
import { lerp, saturate, smoothstep } from '../../core/math';
import { Quality, type RideState, type Shiftable, SurfaceKind, type WeatherState } from '../../core/types';
import { BLIND } from '../../render/Pipeline';
import type { PropField } from '../../world/props/PropField';
import { type Blow, CueKind, type HuntCue, type HuntState, Limb, Phase, Reel } from '../hunt/types';
import { Figure } from './Figure';
import { createHunterMaterial, createHunterUniforms, type HunterUniforms } from './hunterMaterial';
import { HUNTER_PARTS, type HunterHide, loadHide, loadHunter } from './library';
import { Post } from './Post';
import { Runner } from './Runner';
import { Shade } from './Shade';
import { Sight } from './Sight';
import { Splash } from './Splash';

const SHOW_WITHIN = 110;

const NEAR: Record<Quality, number> = {
  [Quality.Low]: 9,
  [Quality.Medium]: 13,
  [Quality.High]: 17,
  [Quality.Ultra]: 24,
};

const HOLD = 1.14;
const CLEARED = 4.7;
const FACE_HEIGHT = 0.1;

const SLIDE_RATE = 260;
const SCRAPE_RATE = 90;

const COMES_ALONGSIDE = [0.4, -1] as const;
const BARED = 0.78;
const SPILLED = 0.6;
const UNVEILED = 0.5;
const GROPING = 0.24;
const DIAL = [0.95, 1.05, 0.95] as const;
const UP = new Vector3(0, 1, 0);

const gaze = new Vector3();
const spot = new Vector3();
const pace = new Vector3();

export class Creature implements Shiftable {
  readonly root = new Group();
  readonly uniforms: HunterUniforms = createHunterUniforms();
  readonly sight = new Sight();
  readonly runner: Runner;
  readonly trail = new Group();
  ground: ((x: number, z: number) => number) | null = null;
  props: PropField | null = null;
  cockpit: Object3D | null = null;

  private readonly rehearsal: Group;
  private readonly toRoot = new Matrix4();
  private readonly splash = new Splash();
  private readonly shade: Shade;
  private readonly post = new Post();
  private owed = 0;
  private wet = 0.3;
  private near = NEAR[Quality.High];
  private detailed = false;

  static async load(quality: Quality): Promise<Creature> {
    const [scene, hide] = await Promise.all([loadHunter(), loadHide(quality)]);
    const creature = new Creature(new Figure(scene), hide);
    creature.setQuality(quality);

    return creature;
  }

  private constructor(readonly figure: Figure, hide: HunterHide) {
    for (const part of HUNTER_PARTS) {
      figure.paint(part, createHunterMaterial(part, hide, this.uniforms));
    }

    this.root.add(...Object.values(figure.parts));
    this.root.rotation.order = 'YXZ';
    this.shade = new Shade(figure, this.root);
    this.trail.add(this.shade.group, this.splash.mesh);
    this.rehearsal = figure.twin();
    this.rehearsal.add(this.shade.twin(), this.splash.twin());
    this.runner = new Runner(figure.skeleton, this.toRoot);
    this.reset();
  }

  get bodies(): Object3D[] {
    return [this.rehearsal];
  }

  get shown(): boolean {
    return this.root.visible;
  }

  setQuality(quality: Quality): void {
    this.near = NEAR[quality];
  }

  reset(): void {
    this.root.visible = false;
    this.runner.reset();
    this.sight.forget();
    this.splash.clear();
    this.post.drop();
    this.trail.visible = false;
    this.trail.removeFromParent();
    this.owed = 0;
    this.dress(false);

    for (const name of ['open', 'snarl', 'press', 'strain', 'lid', 'grip', 'breath', 'tense']) {
      this.figure.morph(name, 0);
    }
  }

  dress(detailed: boolean): void {
    this.detailed = detailed;
    const { parts } = this.figure;

    for (const part of HUNTER_PARTS) {
      parts[part].visible = part === 'far' ? !detailed : detailed;
    }
  }

  update(hunt: Readonly<HuntState>, cues: readonly HuntCue[], _blows: readonly Blow[], state: Readonly<RideState>, weather: Readonly<WeatherState>, camera: PerspectiveCamera, dt: number): void {
    this.root.visible = hunt.phase !== Phase.Dormant && hunt.range < SHOW_WITHIN;
    if (!this.trail.parent) this.root.parent?.add(this.trail);

    this.trail.visible = this.root.visible;

    if (!this.root.visible) {
      this.post.follow(this.props, hunt.missile, this.runner.postGrip, this.root.matrixWorld, camera.position);
      this.sight.left = 0;
      this.sight.right = 0;

      return;
    }

    this.place(hunt);
    this.weather(state, weather, dt);
    this.dress(hunt.range < (this.detailed ? this.near * HOLD : this.near));
    this.runner.heed(cues);
    this.runner.gaze.copy(gaze.copy(camera.position)).applyMatrix4(this.toRoot);
    camera.getWorldDirection(this.runner.view).transformDirection(this.toRoot);
    this.runner.bikeGrip.follow(this.cockpit, state, this.toRoot, this.runner.gaze);
    this.runner.update(hunt, dt);
    this.runner.dress(this.figure);
    this.glow(hunt, state);
    this.figure.solve();
    this.figure.commit();
    this.shade.place(this.root.matrixWorld);
    this.post.follow(this.props, hunt.missile, this.runner.postGrip, this.root.matrixWorld, camera.position);
    this.wade(hunt, cues, dt);
    this.watch(hunt, state, camera);
  }

  private glow(hunt: Readonly<HuntState>, state: Readonly<RideState>): void {
    const { uGlimAt, uGlimColor, uShroud } = this.uniforms;
    const { beside, grasping } = this.runner;
    const { gap, lift, phase } = hunt;
    const ahead = phase === Phase.Gripping || phase === Phase.Captured ? 0 : smoothstep(...COMES_ALONGSIDE, gap);
    const dash = ahead * smoothstep(-7, -3, gap) * (1 - saturate(lift));
    uShroud.value = 1 - Math.max(UNVEILED * beside, BARED * ahead);
    uGlimAt.value.copy(BIKE.gaugeCenter).applyAxisAngle(UP, state.yaw).add(state.position);
    uGlimColor.value.set(...DIAL).multiplyScalar(Math.max(beside * lerp(0.45, 1, hunt.leer), dash * SPILLED, grasping * GROPING));
  }

  place(hunt: Readonly<HuntState>): void {
    const { root, toRoot, uniforms } = this;
    root.position.copy(hunt.position);
    root.rotation.set(hunt.pitch, hunt.yaw, 0);
    root.updateMatrixWorld(true);
    toRoot.copy(root.matrixWorld).invert();
    uniforms.uFloor.value = hunt.position.y;
  }

  weather(state: Readonly<RideState>, weather: Readonly<WeatherState>, dt: number): void {
    const { uWet, uClock, uRunOff } = this.uniforms;
    uWet.value = saturate(0.55 + weather.film * 0.45);
    uClock.value = (uClock.value + dt) % 1024;
    uRunOff.value = (uRunOff.value + dt * (0.5 + state.speed * 0.045)) % 1024;
  }

  private wade(hunt: Readonly<HuntState>, cues: readonly HuntCue[], dt: number): void {
    const { splash, figure, root } = this;

    for (const { kind, limb, strength, water, surface, position } of cues) {
      if (kind === CueKind.Footfall) {
        this.wet = water;
        const hand = limb === Limb.Hand;
        splash.burst(position, hunt.velocity, strength * (hand ? 1.15 : 0.85), hand ? 1.25 : 0.85, water, surface);
      }

      if (kind === CueKind.Crash) {
        spot.copy(figure.joint('chest').point).setY(0.02).applyMatrix4(root.matrixWorld);
        splash.burst(spot, hunt.velocity, 2.1, 2, Math.max(0.55, water), SurfaceKind.Asphalt);
        this.owed = 0;
      }
    }

    const sliding = hunt.phase === Phase.Reeling && hunt.reel === Reel.Tumble ? (1 - smoothstep(0.5, 0.66, hunt.fall)) * smoothstep(2, 9, hunt.speed) : 0;
    this.scatter('chest', sliding * SLIDE_RATE, hunt, dt);
    const scraped = hunt.phase === Phase.Gripping ? 1 : 0;
    this.scatter('toesR', scraped * SCRAPE_RATE, hunt, dt);
    splash.update();
  }

  private scatter(from: string, rate: number, hunt: Readonly<HuntState>, dt: number): void {
    if (rate <= 0) return;

    this.owed += rate * dt;
    const joint = this.figure.joint(from);
    if (joint.point.y > 0.45) return;

    const count = Math.floor(this.owed);
    this.owed -= count;
    spot.copy(joint.point).setY(0.02).applyMatrix4(this.root.matrixWorld);
    pace.copy(hunt.velocity).multiplyScalar(0.7).setY(1.4);
    this.splash.fling(spot, pace, count, 1.9, 0.0065);
    if (count > 1) this.splash.burst(spot, hunt.velocity, 0.24, 1.1, this.wet, SurfaceKind.Asphalt);
  }

  private watch(hunt: Readonly<HuntState>, state: Readonly<RideState>, camera: PerspectiveCamera): void {
    const { sight, figure, root, cockpit } = this;
    const [face, shoulder, back, hand, knee, hip] = sight.points;
    const { skeleton } = figure;
    const head = skeleton.joint('head');
    face.set(0, FACE_HEIGHT, 0).applyQuaternion(head.facing).add(head.point);
    shoulder.copy(skeleton.joint('upperR').point);
    back.copy(skeleton.joint('spine2').point);
    hand.copy(skeleton.joint('foreR').point);
    knee.copy(skeleton.joint('shinL').point);
    hip.copy(skeleton.joint('pelvis').point);

    for (const point of sight.points) {
      point.applyMatrix4(root.matrixWorld);
    }

    sight.look(cockpit, camera, state, Math.max(hunt.veil, 1 - smoothstep(BLIND, CLEARED, hunt.range)));
  }

  shift(dx: number, dy: number, dz: number): void {
    this.root.position.x += dx;
    this.root.position.y += dy;
    this.root.position.z += dz;
    this.splash.shift(dx, dy, dz);
    this.post.shift(dx, dy, dz);
  }
}
