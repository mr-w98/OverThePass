import type { Object3D, PerspectiveCamera } from 'three';
import type { RideAudio } from '../audio/RideAudio';
import { clamp, damp, lerp, smoothstep } from '../core/math';
import { type ControlInput, type Quality, RideMode, type RideState, type Shiftable, type WeatherState } from '../core/types';
import type { StormStage } from '../game/stages/StormStage';
import type { Vehicle } from '../game/Vehicle';
import type { Pipeline } from '../render/Pipeline';
import type { Route } from '../road/route';
import { Creature } from './creature/Creature';
import { calm, sense as senseDread } from './dread';
import { HitFeel } from './feel/HitFeel';
import { Finale, type FinaleScene } from './finale/Finale';
import { HuntAudio } from './HuntAudio';
import { Hunter } from './hunt/Hunter';
import { CueKind, type HuntWorld, Phase } from './hunt/types';
import { Flight } from './record';

export interface ChaseEvents {
  captured(): void;
  advise(text: string): void;
}

const WHITE_LINE = '흰 선이 이어지는 쪽이 본길입니다';
const SHAKE_OFF = '가속하면서 좌우로 번갈아 기울여 떨쳐 내세요';
const SEIZED = 0.9;
const MIRROR_LEEWAY = 1.15;
const TOUCH_LEEWAY = 1.15;
const COAST_SPEED = 9;
const COAST_THROTTLE = 0.4;
const COAST_GRIP = 5.5;
const BAR_PULL = 0.55;
const FULL_LEAN = 0.66;
const HOUSED = 3.4;

export type SeizedScene = Omit<FinaleScene, 'hunt' | 'creature' | 'gentle' | 'road' | 'path'>;

export class Chase implements Shiftable {
  readonly hunter: Hunter;
  readonly sound: HuntAudio;
  readonly feel = new HitFeel();
  readonly flight = new Flight();
  gentle = false;
  touch = false;

  private creature: Creature | null = null;
  private finale: Finale | null = null;
  private loading: Promise<void> | null = null;
  private present = false;
  private engaged = false;
  private advised = false;
  private warned = false;
  private readonly coastInput: ControlInput = { throttle: 0, brake: 0, rearBrake: 0, steer: 0, tuck: 0 };

  constructor(
    private readonly stage: StormStage,
    private readonly route: Route,
    private readonly pipeline: Pipeline,
    audio: RideAudio,
    world: HuntWorld,
    private readonly events: ChaseEvents,
  ) {
    this.hunter = new Hunter(route, stage.events, world, stage.surface);
    this.sound = new HuntAudio(audio);
  }

  get active(): boolean {
    return this.present;
  }

  get captured(): boolean {
    return this.finale?.running ?? false;
  }

  get pressing(): boolean {
    return this.hunter.state.phase >= Phase.Flanking || !this.engaged;
  }

  get over(): boolean {
    return this.finale?.done ?? false;
  }

  get dark(): number {
    return this.finale?.running ? this.finale.dark : 0;
  }

  get sealed(): number {
    return this.finale?.sealed ?? 0;
  }

  get bodies(): Object3D[] {
    return [...(this.creature?.bodies ?? []), ...(this.finale?.bodies ?? [])];
  }

  prepare(quality: Quality): Promise<void> {
    this.loading ??= this.fetch(quality).catch((error: unknown) => {
      this.loading = null;
      throw error;
    });

    return this.loading;
  }

  private async fetch(quality: Quality): Promise<void> {
    const [creature, finale] = await Promise.all([this.creature ?? Creature.load(quality), this.finale ?? Finale.load(quality), this.stage.loadEvents(), this.sound.load()]);
    this.creature = creature;
    this.finale = finale;
  }

  setQuality(quality: Quality): void {
    this.creature?.setQuality(quality);
  }

  enter(vehicle: Vehicle): void {
    if (!this.creature || this.present) return;

    this.present = true;
    this.creature.ground = (x, z) => {
      return this.route.groundHeight(x, z);
    };
    this.creature.cockpit = this.pipeline.cockpit;
    this.creature.props = this.stage.propField;
    this.pipeline.world.add(this.creature.root);
    this.pipeline.guest = this.creature.root;
    this.feel.eyes.wear(this.creature.root, this.creature.figure.joint('eyeL').point, this.creature.figure.joint('eyeR').point);
    this.finale?.rehearse(this.creature, vehicle);
    this.pipeline.watchBehind(true);
    this.feel.enter(this.pipeline.cockpit);
    this.sound.enter();
  }

  leave(): void {
    if (!this.present) return;

    this.present = false;
    this.engaged = false;
    this.finale?.reset();
    this.creature?.reset();
    this.creature?.root.removeFromParent();
    this.pipeline.guest = null;
    this.pipeline.watchBehind(false);
    this.feel.leave();
    calm();
    this.sound.leave();
  }

  reset(state: Readonly<RideState>): void {
    if (!this.present) return;

    this.engaged = false;
    this.finale?.reset();
    this.creature?.reset();
    this.stage.events.reset();
    this.hunter.seeds.world = this.stage.route.seed;
    this.hunter.reset(this.stage.route.trial, state);
    this.flight.reset(state.s);
    this.feel.reset();
    calm();
    this.sound.reset();
  }

  begin(): void {
    if (!this.present || this.engaged) return;

    this.engaged = true;
    this.hunter.begin();
  }

  relocate(state: Readonly<RideState>): void {
    if (!this.present) return;

    this.hunter.relocate(state);
    this.flight.relocate(state.s);
    this.feel.reset();
  }

  readonly step = (state: Readonly<RideState>, dt: number): void => {
    if (!this.present) return;

    this.stage.events.step(state, dt);
    if (this.captured) return;

    if (!this.engaged) {
      this.hunter.attend(state, dt);

      return;
    }

    this.flight.step(state, dt);
    this.hunter.film = this.stage.climate.state.film;
    this.hunter.step(state, dt);
    if (this.hunter.state.phase !== Phase.Captured) return;

    this.flight.close();
    this.events.captured();
  };

  seize(scene: SeizedScene): void {
    if (!this.creature) return;

    this.finale?.begin({ ...scene, hunt: this.hunter.state, creature: this.creature, gentle: this.gentle, road: this.route, path: this.stage.events });
  }

  skip(): void {
    this.finale?.skip();
    this.sound.skip();
  }

  coast(state: Readonly<RideState>, dt: number): ControlInput {
    const { coastInput, route } = this;
    const ahead = clamp(7 + state.speed * 0.8, 7, 30);
    const line = this.stage.events.lineAhead(state.s, state.d, ahead);
    const target = route.toWorld(state.s + ahead, line);
    const dx = target.x - state.position.x;
    const dz = target.z - state.position.z;
    const turn = Math.atan2(-dx, -dz) - state.yaw;
    const bend = (2 * Math.sin(turn)) / Math.max(5, Math.hypot(dx, dz));
    const pull = state.damage.barBend * BAR_PULL * smoothstep(4, 12, state.speed);
    const steer = clamp((Math.atan((state.speed * state.speed * bend) / 9.81) - pull) / FULL_LEAN, -0.9, 0.9);
    const pace = this.finale?.pace ?? COAST_SPEED;
    const held = Math.sqrt(COAST_GRIP / Math.max(Math.abs(bend), 1e-3));
    const surplus = state.speed - Math.max(COAST_SPEED, Math.min(pace, held));
    coastInput.steer = damp(coastInput.steer, state.speed < 3 ? 0 : steer, 9, dt);
    coastInput.throttle = clamp(-surplus * 0.3, 0, pace > COAST_SPEED ? 1 : COAST_THROTTLE);
    coastInput.brake = clamp(surplus * 0.05, 0, 0.28);
    coastInput.rearBrake = 0;
    coastInput.tuck = 0;

    return coastInput;
  }

  sense(state: Readonly<RideState>, dt: number): void {
    if (!this.present) return;

    const hunt = this.hunter.glance(state);
    const { left, right } = this.creature?.sight ?? { left: 0, right: 0 };
    senseDread(hunt, Math.max(left, right), dt);
    this.feel.update(this.hunter.blows, hunt, state, dt);
  }

  update(state: RideState, weather: WeatherState, vehicle: Vehicle, camera: PerspectiveCamera, dt: number): void {
    const { creature, finale, hunter } = this;
    if (!this.present || !creature || !finale) return;

    const hunt = hunter.glance(state);
    const { mirrorLeft, mirrorRight, leverLeft, leverRight, scrapeLeft, scrapeRight } = state.damage;
    const broken = Math.min(1, Math.max(mirrorLeft, leverLeft / 0.5, scrapeLeft / 0.6)) + Math.min(1, Math.max(mirrorRight, leverRight / 0.5, scrapeRight / 0.6));
    hunter.aids.leeway = lerp(1, MIRROR_LEEWAY, smoothstep(0.9, 1.9, broken)) * (this.touch ? TOUCH_LEEWAY : 1);

    if (finale.running) {
      finale.update({ state, weather, vehicle, camera, hunt, creature, gentle: this.gentle, road: this.route, path: this.stage.events }, dt);
    } else {
      creature.update(hunt, hunter.cues, hunter.blows, state, weather, camera, dt);
      this.pipeline.house(creature.root, hunt.range < HOUSED && state.mode === RideMode.Riding);
    }

    this.guide(state);
    this.sound.update(hunt, hunter.cues, hunter.blows, finale.cues, this.stage.events, camera, state, weather, dt);
    hunter.cues.length = 0;
    hunter.blows.length = 0;
    finale.cues.length = 0;
  }

  private guide(state: Readonly<RideState>): void {
    if (!this.advised) {
      const fork = this.stage.route.events.find((event) => event.detour && state.s > event.cue - 40 && state.s < event.from);

      if (fork) {
        this.advised = true;
        this.events.advise(WHITE_LINE);
      }
    }

    if (!this.warned && this.hunter.cues.some(({ kind, strength }) => kind === CueKind.Tug && strength > SEIZED)) {
      this.warned = true;
      this.events.advise(SHAKE_OFF);
    }
  }

  shift(dx: number, dy: number, dz: number): void {
    if (!this.present) return;

    this.hunter.shift(dx, dy, dz);
    this.creature?.shift(dx, dy, dz);
    this.finale?.shift(dx, dy, dz);
  }
}
