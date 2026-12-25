import { Object3D } from 'three';
import { RideAudio } from '../audio/RideAudio';
import { RiderCamera } from '../camera/RiderCamera';
import { Chase, type SeizedScene } from '../chase/Chase';
import { Roadside } from '../chase/hunt/world';
import { readChaseBest, saveChaseBest } from '../chase/record';
import { damp, lerp, smoothstep } from '../core/math';
import { type GameSettings, SettingsStore } from '../core/settings';
import { type ControlInput, MapId, RideMode, type RideState } from '../core/types';
import { WeatherEffects } from '../fx/WeatherEffects';
import { type ControlAction, Controls } from '../input/Controls';
import { RideLoop } from '../physics/RideLoop';
import { Pipeline } from '../render/Pipeline';
import { REBASE_STEP, ROAD } from '../road/course';
import { Territory } from '../road/route';
import { StreamCancelled, WorldStream } from '../stream/WorldStream';
import { Interface, type RideGoal, type Screen } from '../ui/Interface';
import { BikeInspector } from './BikeInspector';
import { FrameClock } from './FrameClock';
import { suggestPreset } from './quality';
import { RidgeStage } from './stages/RidgeStage';
import type { ObstacleSink, Stage, Track } from './stages/Stage';
import { StormStage, freshSeed } from './stages/StormStage';
import { Vehicle } from './Vehicle';
import { type WorldKit, loadWorldKit } from './WorldKit';

const STOP_HOLD = 2;
const STOP_SPEED = 0.12;
const DOWN_HOLD = 1.1;
const REBASE_LIMIT = REBASE_STEP * 1.5;
const PREVIEW_DELAY = 260;
const BEST = 'mountain-pass-best';
const SHADER_KEYS = ['reflections', 'vegetation', 'weather', 'cockpitDetail', 'smoothing'] as const;
const IDLE: ControlInput = { throttle: 0, brake: 1, rearBrake: 0, steer: 0, tuck: 0 };

const nextFrame = (): Promise<void> => {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
};

const readBest = (): number => {
  try {
    const value = Number(localStorage.getItem(BEST));

    return Number.isFinite(value) ? Math.max(0, value) : 0;
  } catch {
    return 0;
  }
};

enum Place {
  Storm = 0,
  Ridge = 1,
  Chase = 2,
}

const PLACES: Record<RideGoal, Place> = {
  goal: Place.Storm,
  endless: Place.Storm,
  roam: Place.Ridge,
  chase: Place.Chase,
};

const FIRST_CALM = 1.6;
const BRIEFING_TIME = 5.4;
const TEASE = 0.7;

export class Game {
  private readonly store = new SettingsStore(suggestPreset());
  private readonly controls = new Controls(window);
  private readonly audio = new RideAudio();
  private readonly clock = new FrameClock();
  private readonly pipeline: Pipeline;
  private readonly stream: WorldStream;
  private readonly storm: StormStage;
  private readonly ridge: RidgeStage;
  private readonly territory: Territory;
  private readonly ride: RideLoop;
  private readonly rider: RiderCamera;
  private readonly effects: WeatherEffects;
  private readonly ui: Interface;
  private readonly chase: Chase;

  private stage: Stage;
  private kit!: Promise<WorldKit>;
  private vehicle!: Vehicle;
  private goal: RideGoal = 'goal';
  private best = readBest();
  private fade = 0;
  private fadeTarget = 1;
  private onDark: (() => void) | null = null;
  private waiting = false;
  private stopped = 0;
  private downFor = 0;
  private muted = false;
  private lost = false;
  private away = false;
  private preparing = 0;
  private here = Place.Storm;
  private wanted = Place.Storm;
  private teased = false;
  private chaseBest = readChaseBest();
  private briefed = false;
  private calm = 0;
  private traveling = false;
  private fetching = false;
  private previewTimer = 0;
  private queued: RideGoal | null = null;
  private reached = false;
  private guided = false;
  private inspector!: BikeInspector;
  private inspectedFrom: Screen = 'riding';

  constructor(canvas: HTMLCanvasElement) {
    const { graphics } = this.store.current;
    const seed = freshSeed();
    this.pipeline = new Pipeline(canvas, graphics);
    this.stream = new WorldStream(seed);
    this.storm = new StormStage(seed, this.stream, this.pipeline);
    this.ridge = new RidgeStage(this.stream, this.pipeline);
    this.stage = this.storm;
    this.territory = new Territory(this.storm.route, this.storm.surface);
    this.ride = new RideLoop(this.territory, this.territory, this.storm.rules);
    this.rider = new RiderCamera(this.territory, this.ride.wreck, () => this.vehicle.bike.hull);
    this.effects = new WeatherEffects(this.territory, this.territory, graphics.weather, this.pipeline);
    this.pipeline.effects.add(this.effects.effectsGroup);
    this.pipeline.world.add(this.effects.worldGroup);
    this.pipeline.cockpit.add(this.effects.cockpitGroup);

    this.ui = new Interface(this.store, {
      start: (goal) => {
        this.request(goal);
      },
      preview: (goal) => {
        this.preview(goal);
      },
      look: (dx, dy) => {
        this.rider.turnHead(dx, dy);
      },
      lookAhead: () => {
        this.rider.releaseHead();
      },
      resume: () => {
        this.resume();
      },
      restart: () => {
        this.restart(this.goal);
      },
      toTitle: () => {
        this.toTitle();
      },
      pause: () => {
        this.pause();
      },
      recover: () => {
        this.recover();
      },
      standUp: () => {
        this.standUp();
      },
      continueEndless: () => {
        this.continueEndless();
      },
      touch: (input) => {
        this.controls.setTouch(input);
      },
      inspect: () => {
        this.inspect();
      },
      leaveInspect: () => {
        this.leaveInspect();
      },
      skipEnding: () => {
        this.chase.skip();
      },
    });
    this.chase = new Chase(this.storm, this.territory, this.pipeline, this.audio, new Roadside(this.storm, this.ride), {
      captured: () => {
        this.capture();
      },
      advise: (text) => {
        this.ui.notice(text);
      },
    });
    this.ui.setChaseBest(this.chaseBest);
    this.audio.setCourse(this.territory);
    this.ui.setBest(this.best);
    this.store.subscribe((next, previous) => {
      this.applySettings(next, previous);
    });
    this.bindWindow(canvas);
  }

  private bindWindow(canvas: HTMLCanvasElement): void {
    const leave = (): void => {
      this.away = true;
      this.pause();
      this.audio.pause();
    };
    const comeBack = (): void => {
      this.away = document.hidden;
      this.clock.reset(performance.now());
      if (!this.away && ['arrived', 'crashed', 'ending', 'caught'].includes(this.ui.screen)) this.audio.resume();
    };

    addEventListener('resize', () => {
      this.resize();
    });
    addEventListener('blur', leave);
    addEventListener('focus', comeBack);
    addEventListener('pagehide', leave);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        leave();
      } else {
        comeBack();
      }
    });
    canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      this.lost = true;
      this.audio.pause();
      this.ui.fail('화면이 멈췄습니다', '그래픽 장치와 연결이 끊어졌습니다. 다시 불러오면 첫 화면에서 시작합니다.');
    });
    this.controls.onAction = (action) => {
      this.act(action);
    };
  }

  private act(action: ControlAction): void {
    const { screen } = this.ui;

    if (action === 'pause') {
      if (screen === 'riding') {
        this.pause();
      } else if (screen === 'paused') {
        this.resume();
      }
    }

    if (screen === 'ending' || screen === 'caught') {
      if (action !== 'mute' && action !== 'fps') return;
    }

    if (action === 'recover') {
      if (screen === 'riding') this.recover();
      if (screen === 'crashed') this.standUp();
    }

    if (action === 'confirm' && screen === 'crashed') this.standUp();
    if (action === 'fps') this.store.update({ showFps: !this.store.current.showFps });

    if (action === 'mute') {
      this.muted = !this.muted;
      this.audio.setMuted(this.muted);
      this.ui.announce(this.muted ? '음소거했습니다' : '소리를 켰습니다');
    }
  }

  async load(): Promise<void> {
    this.resize();
    let done = 0;
    let total = 0;
    const track: Track = (task) => {
      total++;

      return task.then((value) => {
        done++;
        this.ui.progress((done / total) * 0.6);

        return value;
      });
    };

    const { graphics } = this.store.current;
    this.kit = loadWorldKit(this.territory, this.stream, graphics, track);
    const [vehicle] = await Promise.all([Vehicle.load(track, graphics.cockpitDetail), this.storm.load(this.kit, track)]);
    this.vehicle = vehicle;

    this.ride.onBreak = (id, velocity): void => {
      this.stage.breakProp(id, velocity, this.ride.state.time);
      this.audio.breakProp(velocity);
    };
    vehicle.mount(this.pipeline.cockpit, this.pipeline.world);
    vehicle.bike.setSceneView(this.pipeline.soft, this.pipeline.softReady);
    vehicle.bike.setMirrorView(this.pipeline.mirror, this.pipeline.mirrorMatrix, this.pipeline.mirrorReady);
    this.pipeline.effects.add(vehicle.bike.beam);
    this.effects.setDebrisSource(() => vehicle.bike.takeDebris());
    this.applySettings(this.store.current, null);
    this.effects.bindBike(this.pipeline.renderer, vehicle.chassis, vehicle.steering);
    this.settleIn(this.storm);
    this.place(false);

    await this.settle(0.6, 0.3);
    this.stage.light(this.ride.state, vehicle, 0);
    this.pipeline.updateLighting(this.stage.climate.state);
    await this.pipeline.compile(vehicle.bodies, this.stage.samples());
    this.inspector = new BikeInspector(this.pipeline.renderer, this.ui.inspection);
    await this.inspector.rehearse(vehicle.bike, this.ride.state).catch((error: unknown) => {
      console.warn(error);
    });
    this.draw(this.ride.state, 0.016);
    await nextFrame();

    this.ui.progress(1);
    this.ui.setGpu(this.gpuName());
    this.ui.show('title');
    this.fade = 0;
    this.fadeTarget = 1;
    this.clock.reset(performance.now());
    this.pipeline.renderer.setAnimationLoop(this.frame);
  }

  private readonly takeObstacles: ObstacleSink = (key, list) => {
    if (list) {
      this.ride.addObstacles(key, list);
    } else {
      this.ride.removeObstacles(key);
    }
  };

  private settleIn(stage: Stage): void {
    this.stage = stage;
    this.territory.enter(stage.route, stage.surface);
    this.ride.enter(stage.rules);
    stage.enter(this.takeObstacles);
    stage.configure(this.store.current.graphics, null);
    this.pipeline.world.add(...(stage.scenery as Object3D[]));
    this.pipeline.dress(stage.look);
    this.vehicle.dress(stage.id);
    this.ui.setMap(stage.id);
    if (this.here === Place.Chase) this.ui.setAim('chase');
    this.resize();

    for (const texture of stage.textures) {
      this.pipeline.renderer.initTexture(texture);
    }
  }

  private preview(goal: RideGoal): void {
    if (this.queued) return;

    this.tease(goal === 'chase');
    this.wanted = PLACES[goal] === Place.Chase ? Place.Storm : PLACES[goal];
    window.clearTimeout(this.previewTimer);
    this.previewTimer = window.setTimeout(() => {
      this.depart();
    }, PREVIEW_DELAY);
  }

  private tease(teased: boolean): void {
    if (this.teased === teased) return;

    this.teased = teased;
    this.storm.tease(teased ? TEASE : 0);
    this.ui.setAim(teased ? 'chase' : null);
  }

  private request(goal: RideGoal): void {
    if (this.ui.screen !== 'title') return;

    this.audio.start().catch(() => {
      this.ui.announce('소리를 켤 수 없어 무음으로 달립니다');
    });
    this.wanted = PLACES[goal];
    this.tease(goal === 'chase');

    if (this.here === this.wanted && (!this.traveling || this.fetching)) {
      if (this.fetching) this.returnStream();
      this.queue(null);
      this.begin(goal);

      return;
    }

    this.audio.pause();
    this.queue(goal);
    this.depart();
  }

  private queue(goal: RideGoal | null): void {
    this.queued = goal;
    this.ui.await(goal);
  }

  private depart(): void {
    window.clearTimeout(this.previewTimer);
    if (this.traveling || this.onDark || this.here === this.wanted || this.ui.backdrop !== 'title') return;

    this.traveling = true;

    this.travel()
      .catch((error: unknown) => {
        console.error(error);
        if (this.wanted === Place.Chase && this.here !== Place.Chase) {
          this.giveUpChase();

          return;
        }

        this.lost = true;
        this.audio.pause();
        this.ui.fail('길을 불러오지 못했습니다', '네트워크 연결이 끊어졌다면 연결한 뒤 다시 불러오세요.');
      })
      .finally(() => {
        this.traveling = false;
        if (!this.lost) this.arrive();
      });
  }

  private async travel(): Promise<void> {
    if (this.wanted === Place.Ridge && !this.ridge.loaded) await this.fetch();
    if (this.wanted === Place.Chase) await this.chase.prepare(this.store.current.graphics.cockpitDetail);
    if (this.here === this.wanted || this.ui.backdrop !== 'title') return;
    if (this.wanted === Place.Ridge && !this.ridge.loaded) return;

    await new Promise<void>((resolve) => {
      this.darken(resolve);
    });

    if (this.here !== this.wanted) await this.swap(this.wanted);
  }

  private giveUpChase(): void {
    this.wanted = this.here;
    this.queue(null);
    this.tease(false);
    if (this.ui.backdrop === 'title') this.ui.show('unready');
  }

  private async fetch(): Promise<void> {
    this.fetching = true;

    try {
      await this.ridge.load(this.kit, (task) => task);
      this.returnStream();
    } catch (error) {
      if (!(error instanceof StreamCancelled)) throw error;
    } finally {
      this.fetching = false;
    }
  }

  private returnStream(): void {
    this.fetching = false;
    this.stream.reseed(this.storm.route.seed, MapId.Storm);
  }

  private async swap(place: Place): Promise<void> {
    const old = this.stage;
    const next = place === Place.Ridge ? this.ridge : this.storm;
    this.preparing++;

    try {
      this.pipeline.world.remove(...(old.scenery as Object3D[]));
      old.leave();
      this.audio.reset();
      this.turnTo(place);
      this.settleIn(next);
      this.place(true);
      await this.fill();
      await this.pipeline.compile([...this.vehicle.bodies, ...(this.chase.active ? this.chase.bodies : [])], next.samples());
      this.clock.reset(performance.now());
    } finally {
      this.preparing--;
    }
  }

  private turnTo(place: Place): void {
    this.here = place;
    this.teased = false;
    this.storm.haunt(place === Place.Chase);

    if (place === Place.Chase) {
      this.chase.enter(this.vehicle);
      this.ride.onStep = this.chase.step;
    } else {
      this.ride.onStep = null;
      this.ride.coasting = false;
      this.chase.leave();
    }
  }

  private arrive(): void {
    if (this.here !== this.wanted) {
      this.depart();

      return;
    }

    const { queued } = this;
    if (!queued) return;

    this.queue(null);
    this.begin(queued);
  }

  private async fill(): Promise<void> {
    while (!this.stage.ready()) {
      this.draw(this.ride.state, 0, true);
      await nextFrame();
    }
  }

  private async settle(from: number, span: number): Promise<void> {
    const began = performance.now();

    while (!this.stage.ready()) {
      this.stage.climate.paint();
      this.stage.update(this.pipeline.camera, this.ride.state, 0, true);
      this.ui.progress(from + span * (1 - 1 / (1 + (performance.now() - began) / 700)));
      await nextFrame();
    }
  }

  private gpuName(): string {
    const context = this.pipeline.renderer.getContext();
    const info = context.getExtension('WEBGL_debug_renderer_info');

    return info ? String(context.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
  }

  private applySettings(next: Readonly<GameSettings>, previous: Readonly<GameSettings> | null): void {
    const { graphics } = next;
    const before = previous?.graphics;

    if (graphics !== before) {
      this.pipeline.configure(graphics);
      this.rider.fieldOfView = graphics.fieldOfView;

      if (this.vehicle) this.stage.configure(graphics, before ?? null);
      if (!before || before.weather !== graphics.weather) this.effects.setQuality(graphics.weather);
      if (!before || before.fog !== graphics.fog) this.effects.setMist(graphics.fog);
      if (!before || before.cockpitDetail !== graphics.cockpitDetail) {
        this.vehicle?.setQuality(graphics.cockpitDetail);
        this.chase.setQuality(graphics.cockpitDetail);
      }

      this.layoutLayers();
      if (before && this.vehicle && SHADER_KEYS.some((key) => before[key] !== graphics[key])) this.prepareShaders();
    }

    this.rider.motion = next.cameraMotion;
    this.ride.setHandling(next.handling);
    this.chase.gentle = next.gentleEnding;
    this.chase.feel.motion = next.cameraMotion;
    this.storm.climate.gentle = next.gentleEnding || matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.chase.sound.setVolume(next.pursuitVolume);
    this.audio.setVolumes({ master: next.masterVolume, engine: next.engineVolume, weather: next.weatherVolume });
  }

  private prepareShaders(): void {
    this.preparing++;
    const bodies = this.rider.fallen ? [] : [...this.vehicle.bodies];
    if (this.chase.active && !this.chase.captured) bodies.push(...this.chase.bodies);

    this.pipeline
      .compile(bodies, this.stage.samples())
      .catch((error: unknown) => {
        console.warn(error);
      })
      .finally(() => {
        this.preparing--;
      });
  }

  private place(fresh: boolean): void {
    this.stage.renew(fresh);
    this.ride.coasting = false;
    this.ride.repair();
    this.ride.start();
    this.chase.reset(this.ride.state);
    this.vehicle.clean();
    this.reached = false;
    this.guided = false;
    this.afterCut();
  }

  private afterCut(): void {
    this.rider.reset();
    this.effects.clear();
    this.pipeline.cut();
    this.controls.releaseAll();
    this.stopped = 0;
    this.downFor = 0;
  }

  private rebuildWorld(): void {
    this.place(true);
    this.waiting = true;
  }

  private begin(goal: RideGoal): void {
    if (this.ui.screen !== 'title') return;

    this.goal = goal;
    this.controls.releaseAll();
    this.audio.resume();
    this.audio.setMuted(this.muted);
    this.clock.reset(performance.now());
    this.ui.show('riding');
    this.ui.announce('주행을 시작했습니다');
    this.startChase();
    if (this.away) this.pause();
  }

  private startChase(): void {
    if (this.goal !== 'chase') return;

    this.calm = this.briefed ? FIRST_CALM : BRIEFING_TIME;
    if (this.briefed) return;

    this.briefed = true;
    this.ui.brief();
  }

  private capture(): void {
    if (this.ui.screen !== 'riding' && this.ui.screen !== 'crashed') return;

    this.onDark = null;
    this.fadeTarget = 1;
    this.controls.releaseAll();
    this.ride.coasting = true;
    this.ui.show('ending');
    this.chase.seize(this.scene);
  }

  private get scene(): SeizedScene {
    return { state: this.ride.state, weather: this.stage.climate.state, vehicle: this.vehicle, camera: this.pipeline.camera, clear: (s, d, ahead, reach) => this.ride.isClear(s, d, ahead, reach) };
  }

  private closeChase(): void {
    const km = this.chase.flight.km;
    const record = km > this.chaseBest;
    this.fade = 0;
    this.fadeTarget = 0;
    this.audio.reset();

    if (record) {
      this.chaseBest = km;
      saveChaseBest(km);
      this.ui.setChaseBest(km);
    }

    this.ui.caught(km, this.chaseBest, record && km > 0.01);
  }

  private pause(): void {
    if ((this.ui.screen !== 'riding' && this.ui.screen !== 'crashed') || this.ui.departing) return;

    this.controls.releaseAll();
    this.audio.pause();
    this.ui.show('paused');
  }

  private resume(): void {
    if (this.ui.screen !== 'paused') return;

    this.controls.releaseAll();
    this.audio.resume();
    this.clock.reset(performance.now());
    this.ui.show('riding');
  }

  private inspect(): void {
    const { screen } = this.ui;
    if (!['riding', 'paused', 'crashed', 'arrived'].includes(screen) || this.onDark || this.waiting || this.preparing > 0) return;

    this.inspectedFrom = screen;
    this.controls.releaseAll();
    if (screen !== 'paused') this.audio.pause();
    this.ui.show('inspect');
    this.inspector.open(this.vehicle.bike, this.ride.state, this.ui.condition);
  }

  private leaveInspect(): void {
    if (this.ui.screen !== 'inspect') return;

    this.inspector.close();
    this.controls.releaseAll();
    if (this.inspectedFrom !== 'paused') this.audio.resume();
    this.clock.reset(performance.now());
    this.ui.show(this.inspectedFrom);
  }

  private restart(goal: RideGoal): void {
    this.goal = goal;
    this.ui.leave();
    this.audio.pause();
    this.darken(() => {
      this.rebuildWorld();
      this.audio.reset();
      this.audio.resume();
      this.ui.show('riding');
      this.ui.announce('출발 지점에서 다시 시작합니다');
      this.startChase();
      if (this.away) this.pause();
    });
  }

  private toTitle(): void {
    this.ui.leave();
    this.audio.pause();
    this.darken(() => {
      if (this.here === Place.Chase) {
        this.pipeline.world.remove(...(this.stage.scenery as Object3D[]));
        this.stage.leave();
        this.turnTo(Place.Storm);
        this.settleIn(this.storm);
      }

      this.wanted = this.here;
      this.rebuildWorld();
      this.audio.reset();
      this.audio.pause();
      this.ui.show('title');
    });
  }

  private continueEndless(): void {
    if (this.ui.screen !== 'arrived') return;

    this.goal = 'endless';
    this.stopped = 0;
    this.ui.show('riding');
  }

  private recover(): void {
    if (this.onDark || this.ui.screen !== 'riding' || this.chase.captured) return;

    this.darken(() => {
      this.ride.recover();
      this.chase.relocate(this.ride.state);
      this.afterCut();
    });
  }

  private standUp(): void {
    if (this.onDark || this.ride.state.mode === RideMode.Riding) return;

    this.ui.leave();
    this.darken(() => {
      this.ride.remount();
      this.chase.relocate(this.ride.state);
      this.afterCut();
      this.ui.show('riding');
      if (this.away) this.pause();
    });
  }

  private darken(action: () => void): void {
    this.onDark = action;
    this.fadeTarget = 0;
  }

  private resize(): void {
    this.pipeline.resize(innerWidth, innerHeight, devicePixelRatio || 1);
    this.layoutLayers();
  }

  private layoutLayers(): void {
    if (!this.stage.loaded) return;

    this.stage.setViewport(this.pipeline.renderSize.x, this.pipeline.renderSize.y);
  }

  private readonly frame = (now: number): void => {
    if (this.lost) return;

    const elapsed = this.clock.step(now, this.store.current.graphics.frameLimit);
    if (elapsed === null) return;

    this.ui.frame(this.clock.fps, this.clock.frameMs);
    if (this.preparing > 0) return;

    const dt = Math.min(elapsed, 0.1);
    const { backdrop } = this.ui;

    if (backdrop === 'inspect') {
      this.inspector.render(dt);

      return;
    }

    const ending = backdrop === 'ending';
    const playing = backdrop === 'riding' || backdrop === 'crashed' || ending;
    this.ui.damage(this.ride.state.damage, playing ? dt : 0);
    this.advanceFade(dt);

    if (backdrop === 'caught') {
      if (this.fadeTarget === 1) this.draw(this.ride.state, 0);

      return;
    }

    if (backdrop === 'paused' || (ending && this.away)) {
      this.draw(this.ride.state, 0);

      return;
    }

    const { climate } = this.stage;
    const riding = backdrop === 'riding';
    this.controls.update(dt, this.ride.state.speed);
    const flow = dt * this.crashPace();
    const held = this.waiting || (this.here === Place.Chase && this.onDark !== null);
    const input = ending ? this.chase.coast(this.ride.state, flow) : riding ? this.controls.input : IDLE;
    const state = this.ride.advance(held ? 0 : flow, input, climate.state);
    this.rebase(state);
    this.stage.follow(state);
    climate.update(dt, state.s, state.d, state.speed);

    if (riding) this.follow(state, dt);
    this.audio.update(state, climate.state, dt);
    this.draw(state, held ? 0 : flow);
    if (this.chase.over && this.ui.screen === 'ending') this.closeChase();
  };

  private crashPace(): number {
    const { mode, crash } = this.ride.state;

    return mode === RideMode.Crashing ? lerp(0.6, 1, smoothstep(0.35, 1.1, crash.time)) : 1;
  }

  private follow(state: RideState, dt: number): void {
    if (state.mode !== RideMode.Riding) this.ui.clearHint();
    this.downFor = state.mode === RideMode.Down ? this.downFor + dt : 0;
    if (this.downFor > DOWN_HOLD && !this.onDark) this.ui.show('crashed');

    if (this.goal === 'goal') {
      this.checkArrival(state, dt);
    } else if (this.goal === 'endless') {
      this.measure(state);
    } else if (this.goal === 'chase') {
      this.flee(dt);
    } else {
      this.roam(state);
    }

    this.offerHints(state);
  }

  private flee(dt: number): void {
    this.ui.travelled(this.chase.flight.km);
    this.chase.touch = document.body.dataset.input === 'touch';
    if (this.waiting) return;

    this.calm -= dt;
    if (this.calm > 0) return;

    this.ui.endBriefing();
    this.chase.begin();
  }

  private roam(state: RideState): void {
    this.ui.travelled(state.distance / 1000);
    if (state.mode !== RideMode.Riding) return;

    if (!this.guided && this.ridge.nearing(state)) {
      this.guided = true;
      this.ui.notice('울타리를 지나 안쪽 들판까지 가세요');
    }

    if (this.reached || !this.ridge.arrived(state)) return;

    this.reached = true;
    this.guided = true;
    this.ui.notice('들판에 도착했습니다. 계속 달려도 됩니다');
  }

  private measure(state: RideState): void {
    const km = Math.max(0, state.s - ROAD.start) / 1000;
    this.ui.distance(km, state.time);

    if (km < this.best + 0.05) return;

    this.best = km;
    this.ui.setBest(km);

    try {
      localStorage.setItem(BEST, km.toFixed(2));
    } catch {
      return;
    }
  }

  private offerHints(state: RideState): void {
    if (this.goal === 'chase' && this.chase.pressing) {
      this.ui.withdrawHint();

      return;
    }

    if (state.distance > 260 && state.speed > 15) this.ui.hint('tuck');

    if (this.goal === 'roam') {
      if (state.speed < 0.3 && this.ridge.overlooks(state)) this.ui.hint('look');

      return;
    }

    if (state.distance > 720 && Math.abs(state.lean) > 0.2) this.ui.hint('rearBrake');
    if (state.offRoad > 0.9 && state.speed < 2 && state.mode === RideMode.Riding) this.ui.hint('recover');
  }

  private rebase(state: RideState): void {
    const { x, z } = state.position;
    if (Math.abs(x) < REBASE_LIMIT && Math.abs(z) < REBASE_LIMIT) return;

    const dx = -Math.round(x / REBASE_STEP) * REBASE_STEP;
    const dz = -Math.round(z / REBASE_STEP) * REBASE_STEP;

    for (const part of [this.stage, this.ride, this.rider, this.vehicle, this.effects, this.pipeline, this.chase]) {
      part.shift(dx, 0, dz);
    }
  }

  private advanceFade(dt: number): void {
    if (this.waiting && this.stage.ready()) this.waiting = false;

    const target = this.waiting ? 0 : this.fadeTarget;
    this.fade = damp(this.fade, target, target < this.fade ? 8.5 : 3.4, dt);
    if (this.fade > 0.996) this.fade = 1;

    if (!this.onDark || this.fade > 0.02) return;

    const action = this.onDark;
    this.onDark = null;
    this.fadeTarget = 1;
    action();
  }

  private checkArrival(state: RideState, dt: number): void {
    const bay = this.storm.route.nearestBay(state.s);
    const inside = state.s > bay.shelterStart && state.s < bay.shelterEnd && state.d < ROAD.bayInner + 0.3 && state.d > ROAD.bayOuter;
    this.stopped = inside && state.speed < STOP_SPEED && state.mode === RideMode.Riding && !this.onDark ? this.stopped + dt : 0;

    if (this.stopped < STOP_HOLD) return;

    this.controls.releaseAll();
    this.ui.show('arrived');
    this.ui.announce('쉼터에 도착했습니다');
  }

  private draw(state: RideState, dt: number, unlimited = this.waiting): void {
    const { pipeline, stage } = this;
    const weather = stage.climate.state;
    if (this.chase.active) this.chase.sense(state, dt);
    stage.climate.paint();
    const down = state.mode !== RideMode.Riding;

    if (down) this.vehicle.update(state, weather, this.rider.pose, dt);
    this.rider.update(pipeline.camera, state, this.controls.input, dt);
    stage.light(state, this.vehicle, dt);
    pipeline.updateLighting(weather);
    if (!down) this.vehicle.update(state, weather, this.rider.pose, dt);
    if (!this.fetching) stage.update(pipeline.camera, state, dt, unlimited);
    if (this.chase.active) this.chase.update(state, weather, this.vehicle, pipeline.camera, dt);
    this.effects.update(pipeline.renderer, pipeline.camera, state, weather, dt);
    pipeline.setLens(this.effects.lens.texture, (this.rider.fallen ? 0.55 : 1) * (1 - this.chase.sealed));
    pipeline.closeUp = down;
    pipeline.stance.set(state.pitch, state.yaw, state.lean);
    pipeline.stage = this.rider.fallen ? null : stage.mirror;
    pipeline.fade = this.fade * (1 - this.chase.dark);
    pipeline.daze = this.rider.dazeAmount;
    pipeline.render(dt);
  }
}
