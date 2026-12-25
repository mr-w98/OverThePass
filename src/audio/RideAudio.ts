import { Vector3 } from 'three';
import type { RideState, WeatherState } from '../core/types';
import { clamp } from '../core/math';
import { loadNatureClips } from './natureClips';
import { SoundControls, type Volumes } from './soundControls';
import { Surroundings, type TerrainSource } from './Surroundings';
import type { SoundMessage } from './worklet/controls';
import workletUrl from './worklet/storm.worklet.ts?worker&url';

const FADE = 0.035;
const FADE_WAIT = 190;
const LEAP = 45;

const unit = (value: number): number => clamp(Number.isFinite(value) ? value : 0, 0, 1);

export interface SoundGuest {
  open(context: BaseAudioContext, mixer: AudioWorkletNode): void;
  close(): void;
  rideStopped(): void;
}

export interface SoundHost {
  readonly surroundings: Readonly<Surroundings> | null;
  host(guest: SoundGuest | null): void;
  calm(): void;
}

export const loudness = (value: number): number => {
  const level = unit(value);

  return level * level;
};

export class RideAudio implements SoundHost {
  surroundings: Surroundings | null = null;

  private context: AudioContext | null = null;
  private node: AudioWorkletNode | null = null;
  private guest: SoundGuest | null = null;
  private volumeNode: GainNode | null = null;
  private gate: GainNode | null = null;
  private starting: Promise<void> | null = null;
  private suspendTimer = 0;
  private place = 0;
  private quiet = true;
  private readonly spot = new Vector3();
  private master = 0.8;
  private engineVolume = 1;
  private weatherVolume = 1;
  private muted = false;
  private paused = false;
  private disposed = false;
  private readonly controls = new SoundControls();

  setCourse(course: TerrainSource): void {
    this.surroundings = new Surroundings(course);
  }

  start(): Promise<void> {
    if (this.disposed) return Promise.resolve();

    this.paused = false;

    if (!this.context) {
      this.context = new AudioContext({ latencyHint: 'interactive', sampleRate: 48000 });
    }

    if (!this.starting) {
      this.starting = this.build(this.context).catch((error: unknown) => {
        this.starting = null;
        throw error;
      });
    }

    this.wake();

    return this.starting;
  }

  private async build(context: AudioContext): Promise<void> {
    await context.audioWorklet.addModule(workletUrl);

    if (this.disposed) return;

    this.node = new AudioWorkletNode(context, 'storm-sound', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      processorOptions: { seed: Math.floor(Math.random() * 0xffffffff) },
    });
    this.volumeNode = new GainNode(context, { gain: loudness(this.master) });
    this.gate = new GainNode(context, { gain: 0 });
    this.node.connect(this.volumeNode).connect(this.gate).connect(context.destination);
    this.quiet = true;
    this.applyGate(0.25);
    if (this.guest) this.seat(this.guest);

    void loadNatureClips((clip) => {
      this.post({ type: 'clip', clip });
    });
  }

  host(guest: SoundGuest | null): void {
    if (this.guest === guest) return;

    if (this.guest && this.node) {
      this.guest.close();
      this.post({ type: 'guest', present: false });
    }

    this.guest = guest;
    if (guest) this.seat(guest);
  }

  private seat(guest: SoundGuest): void {
    if (!this.context || !this.node) return;

    this.post({ type: 'guest', present: true });
    guest.open(this.context, this.node);
  }

  calm(): void {
    this.post({ type: 'calm' });
  }

  private post(message: SoundMessage): void {
    this.node?.port.postMessage(message);
  }

  private wake(): void {
    window.clearTimeout(this.suspendTimer);

    if (this.context && this.context.state !== 'running' && this.context.state !== 'closed') {
      this.context.resume().catch(() => undefined);
    }

    this.applyGate(FADE * 2);
  }

  private applyGate(timeConstant = FADE): void {
    if (!this.context || !this.gate) return;

    const gain = this.gate.gain;
    const now = this.context.currentTime;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(gain.value, now);
    gain.setTargetAtTime(this.muted || this.paused ? 0 : 1, now, timeConstant);
  }

  update(state: RideState, weather: WeatherState, dt: number): void {
    if (this.paused || !this.node) return;

    const carried = this.spot.distanceToSquared(state.position) > (LEAP / 2) ** 2;
    if (Math.abs(state.s - this.place) > LEAP && (carried || weather.dusk < 0.5)) this.reset();
    this.place = state.s;
    this.spot.copy(state.position);
    this.surroundings?.update(state.s, dt, weather.dusk);
    this.quiet = false;
    this.post({ type: 'controls', values: this.controls.read(state, weather, this.surroundings) });
  }

  breakProp(velocity: Vector3 | number, hardness = 0.5, side = 0): void {
    if (this.paused) return;

    const speed = typeof velocity === 'number' ? velocity : velocity.length();
    this.post({ type: 'break', strength: clamp(speed / 16, 0.2, 1.2), hardness: unit(hardness), pan: clamp(-side * 0.6, -1, 1) });
  }

  setVolumes(volumes: Partial<Volumes>): void {
    if (volumes.master !== undefined) this.setVolume(volumes.master);

    if (volumes.engine !== undefined) this.engineVolume = loudness(volumes.engine);
    if (volumes.weather !== undefined) this.weatherVolume = loudness(volumes.weather);

    this.controls.setVolumes(this.engineVolume, this.weatherVolume);
    if (!this.quiet) this.post({ type: 'controls', values: this.controls.values });
  }

  setVolume(value: number): void {
    this.master = unit(value);

    if (this.context && this.volumeNode) {
      this.volumeNode.gain.setTargetAtTime(loudness(this.master), this.context.currentTime, FADE);
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyGate();
  }

  reset(): void {
    this.quiet = true;
    this.controls.clear();
    this.surroundings?.refresh();
    this.post({ type: 'reset' });
    this.guest?.rideStopped();
  }

  pause(): void {
    if (this.paused) return;

    this.paused = true;
    this.applyGate();
    window.clearTimeout(this.suspendTimer);
    this.suspendTimer = window.setTimeout(() => {
      if (this.paused && this.context?.state === 'running') {
        this.context.suspend().catch(() => undefined);
      }
    }, FADE_WAIT);
  }

  resume(): void {
    if (this.disposed) return;

    this.paused = false;
    this.wake();
  }

  dispose(): void {
    if (this.disposed) return;

    this.host(null);
    this.disposed = true;
    window.clearTimeout(this.suspendTimer);
    this.node?.disconnect();
    this.volumeNode?.disconnect();
    this.gate?.disconnect();
    this.context?.close().catch(() => undefined);
    this.node = null;
    this.volumeNode = null;
    this.gate = null;
    this.context = null;
  }
}
