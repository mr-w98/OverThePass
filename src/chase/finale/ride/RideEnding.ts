import { Group, type Object3D, Quaternion, Vector3 } from 'three';
import { BIKE, LEVER } from '../../../bike/dimensions';
import { lerp, saturate, smoothstep } from '../../../core/math';
import type { Quality, RideState } from '../../../core/types';
import type { Vehicle } from '../../../game/Vehicle';
import type { Creature } from '../../creature/Creature';
import type { BeatCue } from '../../hunt/types';
import type { Ending, FinaleScene } from '../Ending';
import { Frame } from '../frame';
import { Track } from '../track';
import { calm, EASY, EASY_SCRIPT, type Moment, RIDE, SCRIPT } from './beats';
import { Cast } from './Cast';
import { Inside } from './Inside';
import { Lamps } from './Lamps';
import { loadRide, type RideAssets } from './library';
import { View } from './View';

const DARKEN = 0.1;
const SURGED = 24;
const SQUEEZED = { brake: 0, brakeRear: 0, throttle: 1, clutch: 0 };
const SAG = new Track([[0, 0], [0.09, 0.11], [0.24, 0.05], [0.38, 0.082], [0.56, 0.06], [0.9, 0.066], [RIDE.sever, 0.066], [RIDE.surge, 0.055], [RIDE.surge + 0.2, 0.098], [RIDE.surge + 0.8, 0.075], [RIDE.over, 0.07]]);

const WRING = new Track([[RIDE.surge, 0], [RIDE.surge + 0.07, 0.6], [RIDE.surge + 0.15, 0.48], [RIDE.surge + 0.34, 1], [RIDE.black, 1]]);

const scale = new Vector3();
const turn = new Quaternion();

export class RideEnding implements Ending {
  readonly cues: BeatCue[] = [];
  readonly root = new Group();

  private readonly stage = new Frame();
  private readonly view = new View();
  private readonly inside: Inside;
  private readonly lamps = new Lamps();
  private cast: Cast | null = null;
  private creature: Creature | null = null;
  private vehicle: Vehicle | null = null;
  private readonly stands = new Group();
  private script: readonly Moment[] = SCRIPT;
  private time = -1;
  private told = 0;
  private serial = 0;
  private side = -1;
  private gentle = false;
  private skipped = false;

  constructor(private readonly assets: RideAssets) {
    this.root.name = 'ride-ending';
    this.root.matrixAutoUpdate = false;
    this.root.visible = false;
    this.inside = new Inside(assets);
    this.root.add(this.inside.maw.root, this.inside.glass.root, this.inside.blood.mesh, this.inside.drool.mesh);
  }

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
    return this.gentle ? EASY.over : RIDE.over;
  }

  private get shut(): number {
    return this.gentle ? EASY.black : RIDE.black;
  }

  get dark(): number {
    if (this.time < 0) return 0;

    return this.skipped ? 1 : saturate((this.time - this.shut + DARKEN) / DARKEN);
  }

  get pace(): number | undefined {
    return this.gentle || this.time < RIDE.surge ? undefined : SURGED;
  }

  get sealed(): number {
    return this.time < 0 ? 0 : smoothstep(RIDE.knocked, 0.5, this.time);
  }

  get bodies(): Object3D[] {
    return this.cast ? [this.stands] : [];
  }

  rehearse(creature: Creature, vehicle: Vehicle): void {
    if (this.cast && this.creature === creature && this.vehicle === vehicle) return;

    this.creature = creature;
    this.vehicle = vehicle;
    const cast = new Cast(creature, vehicle.rider, this.assets);
    cast.blood = this.inside.blood;
    this.cast = cast;
    this.stands.clear();

    for (const player of [...cast.players, ...this.inside.players]) {
      const stand = player.clone(false);
      stand.visible = true;
      stand.frustumCulled = false;
      this.stands.add(stand);
    }
  }

  begin(scene: FinaleScene): void {
    const { hunt, creature, vehicle, camera } = scene;
    this.rehearse(creature, vehicle);
    this.time = 0;
    this.told = 0;
    this.skipped = false;
    this.gentle = scene.gentle;
    this.side = hunt.side >= 0 ? 1 : -1;
    this.script = this.gentle ? EASY_SCRIPT : SCRIPT;
    creature.trail.visible = false;
    this.settle(scene, 0);
    this.view.begin(camera, this.stage, this.gentle);
    this.cast?.begin(scene, this.stage, this.side, this.gentle);
    this.root.visible = true;
    this.tell();
  }

  update(scene: FinaleScene, dt: number): void {
    if (this.time < 0 || this.skipped || !this.cast) return;

    this.time += dt;
    this.tell();
    const time = Math.min(this.time, this.shut + DARKEN);
    this.settle(scene, dt);
    this.view.pose(time, this.side);
    this.view.show(time, scene.camera, this.stage, scene.state.lean);
    const when = this.gentle ? calm(time) : time;
    this.cast.act(this.stage, this.view.head, when, dt, time);
    const hand = this.gentle ? smoothstep(0.4, 0.7, time) * (1 - smoothstep(1.3, 1.8, time)) : 1;
    const dash = this.gentle ? smoothstep(1.7, 2.6, time) : 1;
    this.lamps.shine(when, this.stage, this.cast.wound, this.cast.stump, hand, dash);
    this.lamps.face(when, this.stage, this.cast.body.headAt, this.cast.facing, scene.creature.uniforms);
    this.inside.act(this.stage, this.view.head, scene.camera, this.gentle ? Math.min(when, RIDE.rip - 0.1) : time, dt, Math.min(16, 5 + scene.state.speed * 0.55));
    scene.creature.weather(scene.state, scene.weather, dt);
  }

  private jolt(vehicle: Vehicle, state: Readonly<RideState>, dt: number): void {
    const time = Math.max(0, this.time);
    const { chassis, steering } = vehicle.bike;
    const sag = SAG.at(time);
    const kick = Math.sin(time * 25) * Math.exp(-time * 3.4) * smoothstep(0, 0.05, time) * 0.135;
    chassis.position.y -= sag * 0.62;
    chassis.rotation.x += Math.atan2(sag, BIKE.wheelbase);
    steering.quaternion.premultiply(turn.setFromAxisAngle(BIKE.steerAxis, kick * this.side));
    const wrung = this.gentle ? 0 : WRING.at(time);
    const throttle = lerp(state.throttle, 1, wrung);
    vehicle.bike.throttleTube.quaternion.setFromAxisAngle(BIKE.gripAxis, throttle * LEVER.throttleTurn);
    if (wrung > 0) this.squeeze(vehicle, time - RIDE.surge, dt);
    vehicle.regrip({ ...state, throttle });
  }

  private squeeze({ rider }: Vehicle, since: number, dt: number): void {
    if (since < 0.45) {
      rider.reach.update(0, SQUEEZED, dt * 4);

      return;
    }

    for (let i = 0; i < 3; i++) rider.reach.update(0, SQUEEZED, 1.2);
  }

  private settle({ vehicle, creature, state }: FinaleScene, dt: number): void {
    const home = vehicle.cabin ?? vehicle.bike.root.parent;
    if (home && this.root.parent !== home) home.add(this.root);
    if (home && creature.root.parent !== home) home.add(creature.root);

    this.jolt(vehicle, state, dt);
    vehicle.bike.chassis.updateWorldMatrix(true, false);
    vehicle.bike.chassis.matrixWorld.decompose(this.stage.at, this.stage.turn, scale);
    this.stage.matrix(this.root.matrix);
    this.root.matrixWorldNeedsUpdate = true;
  }

  private tell(): void {
    const { script } = this;

    while (this.told < script.length && script[this.told].at <= this.time) {
      const { beat, at, strength } = script[this.told++];
      this.cues.push({ id: ++this.serial, beat, time: at, side: this.side, strength });
    }
  }

  skip(): void {
    if (this.time < 0) return;

    this.skipped = true;
    this.time = Math.max(this.time, this.over);
    this.cues.length = 0;
  }

  reset(): void {
    if (this.time >= RIDE.surge && !this.gentle) this.vehicle?.rider.reach.reset();
    this.time = -1;
    this.told = 0;
    this.skipped = false;
    this.cues.length = 0;
    this.root.visible = false;
    this.cast?.reset();
    this.inside.reset();
    this.lamps.dim();
  }

  shift(_dx: number, _dy: number, _dz: number): void {}
}

export const loadRideEnding = async (quality: Quality): Promise<Ending> => {
  return new RideEnding(await loadRide(quality));
};
