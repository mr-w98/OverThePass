import { type Object3D, Vector3 } from 'three';
import { clamp, lerp, saturate, smoothstep } from '../../../core/math';
import type { Quality } from '../../../core/types';
import type { Vehicle } from '../../../game/Vehicle';
import type { Creature } from '../../creature/Creature';
import type { BeatCue } from '../../hunt/types';
import type { Ending, FinaleScene } from '../Ending';
import { actedAt, easedAt, ACT as FALL, GENTLE, GENTLE_SCRIPT, type Moment, realAt, SCRIPT } from './beats';
import { Chest, STABBERS } from './Chest';
import { Haunt } from './Haunt';
import { Glints } from './Glints';
import { type ChestAssets, loadChest } from './library';
import { Me } from './Me';
import { Night, strike } from './Night';
import { Others } from './Others';
import { Play } from './Play';
import { Sinews } from './Sinews';
import { Shaft } from './Shaft';
import { clearStabs, createStabUniforms, pierced, STABS } from './stab';
import { Stage } from './Stage';
import { Stride } from './Stride';
import { Titan } from './Titan';
import { Wreck } from './Wreck';

const DARKEN = 0.1;
const HOUSED = 7.3;
const NEAREST = 0.006;
const SWALLOWED = 12.8;
const STRIKE = 4.38;
const WARMED = 0.37;
const ENTRY = 0.068;

const spot = new Vector3();
const goal = new Vector3();
const by = new Vector3();

export class FallEnding implements Ending {
  readonly cues: BeatCue[] = [];

  private readonly stage = new Stage();
  private readonly stride = new Stride();
  private readonly haunt = new Haunt();
  private readonly wreck = new Wreck();
  private readonly night = new Night();
  private readonly stabs = createStabUniforms();
  private readonly lit = new Vector3();
  private me: Me | null = null;
  private titan: Titan | null = null;
  private play: Play | null = null;
  private shaft: Shaft | null = null;
  private chest: Chest | null = null;
  private others: Others | null = null;
  private sinews: Sinews | null = null;
  private glints: Glints | null = null;
  private creature: Creature | null = null;
  private vehicle: Vehicle | null = null;
  private script: readonly Moment[] = SCRIPT;
  private time = -1;
  private told = 0;
  private serial = 0;
  private gentle = false;
  private skipped = false;
  private staged = false;

  static async load(quality: Quality): Promise<FallEnding> {
    return new FallEnding(await loadChest(quality));
  }

  private constructor(private readonly assets: ChestAssets) {}

  get running(): boolean {
    return this.time >= 0;
  }

  get done(): boolean {
    return this.time >= this.over;
  }

  get clock(): number {
    return this.time;
  }

  private get over(): number {
    return this.gentle ? GENTLE.over : realAt(FALL.over);
  }

  get dark(): number {
    const { time } = this;
    if (time < 0) return 0;
    if (this.skipped) return 1;

    const shut = this.gentle ? GENTLE.black : realAt(FALL.black);
    const asleep = 1 - smoothstep(FALL.waking, FALL.awake, time);

    const lost = this.gentle ? 0 : smoothstep(realAt(FALL.vanish), realAt(FALL.vanish) + 1.1, time) * (1 - smoothstep(realAt(FALL.later), realAt(FALL.later) + 1, time));

    return Math.max(saturate(asleep), lost, saturate((time - shut) / DARKEN));
  }

  get bodies(): Object3D[] {
    return this.me && this.shaft && this.chest ? [this.me.twin.root, ...this.shaft.bodies, ...this.chest.bodies, ...(this.others && this.sinews && this.glints ? [this.others.root, this.sinews.mesh, this.glints.mesh] : [])] : [];
  }

  rehearse(creature: Creature, vehicle: Vehicle): void {
    if (this.me && this.creature === creature && this.vehicle === vehicle) return;

    this.creature = creature;
    this.vehicle = vehicle;
    this.me = new Me(vehicle.rider.twin({}, pierced(this.stabs)));
    this.titan = new Titan(creature);
    this.play = new Play(this.stage, this.me, this.titan, this.stride, this.haunt);
    this.shaft = new Shaft(creature.figure.skeleton);
    this.chest = new Chest(creature, this.assets);
    this.sinews = new Sinews(this.chest);
    this.glints = new Glints(creature);
    this.others = new Others(vehicle.rider.twin(), creature, this.assets.eye.at, this.assets.eye.size);
  }

  begin(scene: FinaleScene): void {
    this.rehearse(scene.creature, scene.vehicle);
    this.time = FALL.opening;
    this.told = 0;
    this.skipped = false;
    this.staged = false;
    this.gentle = scene.gentle;
    this.script = scene.gentle ? GENTLE_SCRIPT : SCRIPT;
    this.stage.begin(scene);
    this.stride.begin(this.stage, scene.hunt);
    this.haunt.begin(this.stage, scene.clear);
    this.tell();
  }

  private prepare(scene: FinaleScene): void {
    const { vehicle, creature, state } = scene;
    this.staged = true;
    this.wreck.begin(this.stage, vehicle, state);
    vehicle.outside?.add(creature.root);
    creature.runner.reset();
    this.me?.begin();
    this.me?.show(vehicle.outside);
    this.titan?.loosen();
    this.play?.begin();
    this.play?.meet();
    this.shaft?.lay(this.stage);
    this.shaft?.show(vehicle.outside);
    this.glints?.show(vehicle.outside);
  }

  update(scene: FinaleScene, dt: number): void {
    const { me, titan, play, night, stage } = this;
    if (this.time < 0 || this.skipped || !me || !titan || !play) return;

    this.time += dt;
    this.tell();
    const time = this.gentle ? easedAt(this.time) : actedAt(this.time);
    const shut = this.gentle ? GENTLE.black : realAt(FALL.black);
    if (this.time > shut + DARKEN) return;
    if (!this.staged) this.prepare(scene);
    if (time < FALL.awake) this.chest?.show(time < WARMED);

    const { creature, vehicle, weather, state, camera } = scene;
    night.darken(vehicle, 1);
    if (time > FALL.later) night.daybreak(vehicle, 1);

    if (time < FALL.drag) this.stand(scene, time, dt);
    else if (time < FALL.hoist) this.haul(time, dt);
    else if (time < FALL.folds[0]) this.hang(time, dt);
    else if (time < FALL.leave) this.enfold(time, dt);
    else if (time < FALL.later) this.depart(time, dt);
    else this.lurk(time, dt);

    if (time < FALL.leave) this.bare(time, dt);
    creature.weather(state, weather, dt);
    play.view(camera);
    this.shine(scene, time, dt);
    if (time < FALL.later) stage.near = 0;
  }

  private bare(time: number, dt: number): void {
    const { chest, night, vehicle, creature, me } = this;
    if (!chest || !vehicle || !creature || !me || time < HOUSED) return;

    const home = vehicle.cabin;

    if (home && creature.root.parent !== home) {
      home.add(creature.root);
      if (me.twin.root.parent) me.show(home);
    }

    night.near(NEAREST);
    if (time < FALL.seam) return;

    chest.show(true);
    const breath = Math.sin(time * 5.1);
    chest.part(time);
    chest.swallow(time);
    chest.cage(smoothstep(FALL.stuffs[2] + 0.1, FALL.close + 0.1, time), time, breath);
    chest.uniforms.uOpen.value[31] = this.live(time);
    creature.root.updateWorldMatrix(true, false);
    chest.solve();

    if (this.sinews && home) {
      if (!this.sinews.mesh.parent) this.sinews.begin();
      this.sinews.show(creature.root);
      this.sinews.update(creature.root, time, dt);
    }

    chest.uniforms.uPulse.value = 0.5 + 0.5 * breath;
    this.pierce(time);
    const alone = time > SWALLOWED;
    chest.meshes.people.visible = !alone;
    chest.meshes.caul.visible = !alone;
    this.others?.show(alone ? null : home);
    if (!alone) this.others?.update(time, me.eye, chest.uniforms);
  }

  private pierce(time: number): void {
    const { chest, creature, me, stabs } = this;
    if (!chest || !creature || !me) return;

    for (let i = 0; i < STABS; i++) {
      const at = FALL.skewers[Math.floor(i / 2)];
      const give = time < at - 0.32 ? 0 : 0.055 - 0.034 * smoothstep(at, at + 0.05, time);
      const slot = STABBERS[i];
      const { side, links } = chest.fingers[slot];
      chest.tip(slot, spot);
      goal.subVectors(spot, links[links.length - 1].point).normalize();
      spot.addScaledVector(goal, -ENTRY);
      goal.set(-side * 0.22, -0.34, 1).normalize().applyQuaternion(creature.figure.joint('chest').facing).applyQuaternion(creature.root.quaternion);
      creature.root.localToWorld(spot).sub(me.twin.root.position);
      stabs.uStabAt.value[i].set(spot.x, spot.y, spot.z, give);
      stabs.uStabWay.value[i].set(goal.x, goal.y, goal.z, time < at ? 0 : 0.3 + 0.7 * smoothstep(at, at + 0.75, time));
    }
  }

  private live(time: number): number {
    const heave = 0.5 + 0.5 * Math.sin(time * 2.3 + 0.6);
    const scream = smoothstep(FALL.grope + 0.1, FALL.grope + 0.42, time);

    return smoothstep(FALL.ribs[2], FALL.inside, time) * (0.25 + 0.25 * heave) * (1 - scream) + scream;
  }

  private stand({ creature, state, weather, camera }: FinaleScene, time: number, dt: number): void {
    const { stride } = this;

    if (time < FALL.rise) {
      stride.step(time, dt);
      creature.update(stride.hunt, stride.cues, [], state, weather, camera, dt);
      creature.dress(true);
    }

    this.play?.lie(time);
    this.me?.solve(dt);
    this.play?.stand(time, dt);
  }

  private haul(time: number, dt: number): void {
    this.play?.haul(time);
    this.me?.solve(dt);
    this.play?.carryOff(time, dt);
  }

  private hang(time: number, dt: number): void {
    this.play?.hang(time);
    this.me?.solve(dt);
    this.play?.carryOff(time, dt);
  }

  private enfold(time: number, dt: number): void {
    this.play?.enfold(time);
    if (this.chest) this.play?.cling(time, this.chest);
    this.me?.solve(dt);
    this.play?.grapple(time, dt);
  }

  private depart(time: number, dt: number): void {
    if (this.creature) this.creature.trail.visible = false;
    this.play?.grapple(time, dt);
    this.play?.inside(time, null);
    this.bare(time, dt);
    if (this.chest) this.play?.cling(time, this.chest);
    this.me?.solve(dt);
  }

  private lurk(time: number, dt: number): void {
    this.wreck.pass(this.stage, this.haunt, time);
    const prey = this.wreck.ghost.position;
    this.play?.await(time, dt);
    this.play?.inside(time, prey);
    this.play?.grasp(time, prey);
    this.bare(time, dt);
    if (this.chest) this.play?.cling(time, this.chest);
    this.play?.yearn(time);
    this.me?.solve(dt);
  }

  private shine({ vehicle, weather, camera, creature }: FinaleScene, time: number, dt: number): void {
    const { wreck, night, stage, me } = this;
    if (!wreck.chased) wreck.lie(stage, time);
    wreck.show(vehicle, weather, dt);

    if (!wreck.chased) {
      wreck.lampAt(vehicle, spot);
      const share = smoothstep(FALL.shove + 0.1, FALL.lit, time);
      goal.copy(vehicle.bike.headlight.direction).multiplyScalar(6).add(spot);
      if (me && time < FALL.leave) this.lit.copy(me.eye).setY(me.eye.y + 1.1);
      goal.lerp(this.lit, share);
      const near = 1 - smoothstep(6.9, 8, time);
      const { power } = vehicle.bike.headlight;
      night.beam(spot, goal, power * (0.26 + 2.34 * near));
      night.soak(0.16 * (1 - near));
      this.shaft?.update(creature.root, spot, night.aim, night.side, night.rise, power * 2.6, camera);
    }

    this.model(time);

    if (wreck.chased) {
      wreck.lampAt(vehicle, spot);
      goal.subVectors(camera.position, spot);
      const span = goal.length();
      const facing = Math.max(0, goal.normalize().dot(vehicle.bike.headlight.direction));
      this.glints?.dazzle(spot, (0.16 + 0.2 * smoothstep(60, 12, span)) * facing ** 5 * smoothstep(120, 60, span), 0.1 + 0.4 * smoothstep(50, 6, span), camera);
    } else {
      this.glints?.update(smoothstep(0.55, 1.2, time) * (1 - smoothstep(5.05, 5.2, time)), camera);
    }

    by.set(-Math.sin(stage.yaw), 0.5, -Math.cos(stage.yaw)).normalize();
    night.flash(by, 6 * strike(this.time, STRIKE));
  }

  private model(time: number): void {
    const { night, creature, chest, wreck } = this;
    if (!creature || !chest || time < HOUSED) return;

    const { root } = creature;
    const inside = smoothstep(12.2, 13, time);
    const run = smoothstep(FALL.leave, FALL.leave + 0.6, time);
    const shown = smoothstep(HOUSED, HOUSED + 0.5, time);
    root.localToWorld(spot.set(-0.5 + 0.05 * inside, 1.93 - 0.03 * inside, -0.42 - 1.48 * inside));
    const near = clamp(1 - (this.haunt.along - this.haunt.preyAt(time)) / 60, 0, 1);
    const passed = wreck.chased ? 0.16 + 0.84 * near * near : 1 - 0.8 * smoothstep(15.6, 16.9, time);
    chest.uniforms.uHollow.value = 0.6 * smoothstep(HOUSED, HOUSED + 0.6, time) + 0.27 * inside;
    chest.uniforms.uRim.value = inside * lerp(0.16, 0.6, passed);
    chest.uniforms.uShine.value = lerp(1.1, 2.8, inside) * shown * passed;
    night.close(0, spot, [0.86, 0.94, 1], shown * lerp(0.17, 0.36, inside) * (1 - 0.35 * run) * passed);
    chest.uniforms.uKey.value.copy(spot);
    const bent = smoothstep(12.7, 13.1, time) * (1 - smoothstep(13.7, 14.1, time));
    root.localToWorld(spot.set(0.7 - 0.25 * bent, 1.15 + 0.62 * bent, -0.75));
    night.close(1, spot, [0.42 + 0.4 * bent, 0.58 + 0.33 * bent, 1], shown * (0.07 * (1 - 0.6 * inside) + 0.26 * bent));
    root.localToWorld(spot.set(0.02, 1.5, 0.02));
    night.close(2, spot, [1, 0.24, 0.14], 0.016 * smoothstep(FALL.ribs[2], FALL.inside, time) * (1 - inside));
  }

  private tell(): void {
    const { script } = this;

    while (this.told < script.length && script[this.told].at <= this.time) {
      const { beat, at, strength } = script[this.told++];
      this.cues.push({ id: ++this.serial, beat, time: at, side: this.stage.side, strength });
    }
  }

  skip(): void {
    if (this.time < 0) return;

    this.skipped = true;
    this.time = Math.max(this.time, this.over);
    this.cues.length = 0;
  }

  reset(): void {
    if (this.time >= 0) this.strike();

    this.time = -1;
    this.told = 0;
    this.skipped = false;
    this.cues.length = 0;
  }

  private strike(): void {
    this.night.clear();
    this.me?.show(null);
    this.shaft?.show(null);
    this.titan?.loosen();
    clearStabs(this.stabs);
    this.chest?.show(false);
    if (this.creature) this.creature.runner.adjust = null;
    this.others?.show(null);
    this.sinews?.show(null);
    this.glints?.show(null);

    if (this.staged && this.vehicle) {
      this.vehicle.recall();
      this.vehicle.rider.root.visible = true;
      if (this.creature) this.vehicle.outside?.add(this.creature.root);
    }

    this.staged = false;
  }

  shift(dx: number, dy: number, dz: number): void {
    if (this.time < 0) return;

    by.set(dx, dy, dz);
    this.stage.shift(dx, dy, dz);
    this.stride.shift(by);
    this.haunt.shift(by);
    this.wreck.shift(by);
    this.me?.shift(by);
    this.titan?.shift(by);
    this.play?.look.add(by);
    this.lit.add(by);
    this.shaft?.shift(by);
  }
}

export const loadFallEnding = (quality: Quality): Promise<Ending> => {
  return FallEnding.load(quality);
};
