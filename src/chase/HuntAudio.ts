import type { PerspectiveCamera } from 'three';
import { loudness, type SoundGuest, type SoundHost } from '../audio/RideAudio';
import { Random } from '../core/math';
import { type RideState, RideMode, type WeatherState } from '../core/types';
import type { RoadEventField } from '../road/events/RoadEventField';
import { type BeatCue, type Blow, type HuntCue, type HuntState, Phase } from './hunt/types';
import { BlowVoice } from './sound/BlowVoice';
import { FinaleVoice } from './sound/FinaleVoice';
import { Head } from './sound/Head';
import { HunterVoice } from './sound/HunterVoice';
import { Pressure } from './sound/Pressure';
import { RiderVoice } from './sound/RiderVoice';
import { RoadVoice } from './sound/RoadVoice';
import { SeenCues } from './sound/SeenCues';
import { SoundBank } from './sound/SoundBank';
import { SoundGraph } from './sound/SoundGraph';
import { Thunder } from './sound/Thunder';

const SEED = 60493;
const CUT = 0.05;

interface Cast {
  readonly graph: SoundGraph;
  readonly hunter: HunterVoice;
  readonly rider: RiderVoice;
  readonly blow: BlowVoice;
  readonly finale: FinaleVoice;
  readonly road: RoadVoice;
  readonly pressure: Pressure;
  readonly thunder: Thunder;
}

export class HuntAudio implements SoundGuest {
  private bank: SoundBank | null = null;
  private cast: Cast | null = null;
  private volume = 1;
  private readonly head = new Head();
  private readonly freshCues: HuntCue[] = [];
  private readonly freshBlows: Blow[] = [];
  private readonly seenCues = new SeenCues();
  private readonly seenBlows = new SeenCues();
  private readonly seenBeats = new SeenCues();

  constructor(private readonly audio: SoundHost) {}

  async load(): Promise<void> {
    this.bank ??= await SoundBank.load(['hunter', 'throat', 'rider', 'contact', 'road', 'score', 'ending']);
  }

  enter(): void {
    this.audio.host(this);
  }

  leave(): void {
    this.audio.host(null);
  }

  open(context: BaseAudioContext, mixer: AudioWorkletNode): void {
    if (!this.bank || this.cast) return;

    const graph = new SoundGraph(context, mixer, this.bank, new Random(SEED), this.volume);
    const rider = new RiderVoice(graph);
    const pressure = new Pressure(graph);
    const thunder = new Thunder(graph, pressure);
    this.cast = { graph, rider, hunter: new HunterVoice(graph), blow: new BlowVoice(graph), finale: new FinaleVoice(graph, rider), road: new RoadVoice(graph), pressure, thunder };
  }

  close(): void {
    if (!this.cast) return;

    const { graph, hunter, blow, road, pressure, thunder } = this.cast;
    this.cast = null;
    hunter.close();
    blow.close();
    road.close();
    pressure.close();
    thunder.close();
    graph.close();
  }

  reset(): void {
    this.seenCues.clear();
    this.seenBlows.clear();
    this.seenBeats.clear();

    if (this.cast) {
      const { graph, hunter, rider, finale, road, pressure, thunder } = this.cast;
      graph.clear();
      hunter.reset();
      rider.reset();
      finale.reset();
      road.reset();
      pressure.reset();
      thunder.reset();
    }

    this.audio.calm();
  }

  skip(): void {
    this.cast?.hunter.vanish(CUT);
    this.cast?.pressure.vanish(CUT);
    this.cast?.finale.cut(CUT);
  }

  rideStopped(): void {
    this.cast?.finale.cut(CUT);
  }

  setVolume(value: number): void {
    this.volume = loudness(value);
    if (!this.cast) return;

    const { bus, context } = this.cast.graph;
    bus.gain.setTargetAtTime(this.volume, context.currentTime, 0.035);
  }

  update(
    hunt: Readonly<HuntState>,
    cues: readonly HuntCue[],
    blows: readonly Blow[],
    beats: readonly BeatCue[],
    field: RoadEventField,
    camera: PerspectiveCamera,
    state: Readonly<RideState>,
    weather: Readonly<WeatherState>,
    dt: number,
  ): void {
    if (!this.cast || dt <= 0) return;

    const { graph, hunter, rider, blow, finale, road, pressure, thunder } = this.cast;
    const { head, freshCues, freshBlows } = this;
    head.follow(camera);
    freshCues.length = 0;
    freshBlows.length = 0;

    for (const cue of cues) {
      if (this.seenCues.admit(cue.id)) freshCues.push(cue);
    }

    for (const hit of blows) {
      if (!this.seenBlows.admit(hit.id)) continue;

      freshBlows.push(hit);
      blow.strike(hit);
    }

    hunter.update(hunt, freshCues, head, weather, dt);

    for (const cue of beats) {
      if (!this.seenBeats.admit(cue.id)) continue;

      hunter.vanish(0.1);
      road.fade();
      finale.react(cue, state.mode !== RideMode.Riding, state.speed);
    }

    if (hunt.phase === Phase.Captured) {
      pressure.vanish(0.12);
      thunder.hush(0.4);
    } else {
      pressure.update(hunt, dt);
      thunder.update(hunt, freshCues);
    }

    rider.update(hunt, freshBlows, state, dt);
    finale.update();

    if (hunt.phase !== Phase.Captured) road.update(field, head, state, weather, dt);

    const echoes = this.audio.surroundings;
    graph.room.update(echoes?.echoLeft ?? 0, echoes?.echoRight ?? 0, weather.canopy, weather.shelter);
  }
}
