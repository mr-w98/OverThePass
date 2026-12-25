import { type Clip, type ClipData, Control, GRADUAL, GUEST_PARAMS, INSTANT, LAYERS, Layer, QUICK, type SoundMessage } from './controls';
import { LayerBuffer, MAX_FRAMES, NoiseTable, RATE, Random, Voices, easing } from './dsp';
import { Guest } from './guest';
import { Engine } from './engine';
import { Ground } from './ground';
import { Impacts } from './impacts';
import { Hearing, Limiter } from './master';
import { Meadow } from './meadow';
import { RoadBed } from './road';
import { Space } from './space';
import { Water } from './water';
import { WeatherBed } from './weather';

declare class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor();
}

interface Processor {
  new (options: { processorOptions?: { seed?: number } }): AudioWorkletProcessor;
  readonly parameterDescriptors?: readonly { name: string; defaultValue: number; minValue: number; maxValue: number; automationRate: 'a-rate' | 'k-rate' }[];
}

declare const registerProcessor: (name: string, processor: Processor) => void;

const LEVELS: Record<Layer, number> = {
  [Layer.Exhaust]: 1.55,
  [Layer.Intake]: 1.15,
  [Layer.Mechanical]: 1.5,
  [Layer.Rain]: 1,
  [Layer.Helmet]: 1.4,
  [Layer.Drips]: 1,
  [Layer.Foliage]: 1,
  [Layer.Roof]: 1,
  [Layer.Wind]: 0.8,
  [Layer.Thunder]: 1.05,
  [Layer.Nature]: 1,
  [Layer.Tyre]: 1,
  [Layer.Splash]: 1,
  [Layer.Gravel]: 1,
  [Layer.Skid]: 1,
  [Layer.Brake]: 1,
  [Layer.Knock]: 1,
  [Layer.Scrape]: 1,
  [Layer.Crash]: 1,
  [Layer.Space]: 1.1,
  [Layer.Soil]: 1,
  [Layer.Brush]: 1,
  [Layer.Meadow]: 1,
};

const ENGINE = new Set<number>([Layer.Exhaust, Layer.Intake, Layer.Mechanical]);
const WEATHER = new Set<number>([Layer.Rain, Layer.Helmet, Layer.Drips, Layer.Foliage, Layer.Roof, Layer.Wind, Layer.Thunder, Layer.Nature, Layer.Meadow]);
const OPENING = 0.05;
const SETTLING = 0.004;

interface Scene {
  engine: Engine;
  weather: WeatherBed;
  meadow: Meadow;
  road: RoadBed;
  water: Water;
  ground: Ground;
  impacts: Impacts;
  space: Space;
  hearing: Hearing;
  limiter: Limiter;
  helmet: [number, number];
  previousMode: number;
}

class StormProcessor extends AudioWorkletProcessor {
  static readonly parameterDescriptors = GUEST_PARAMS.map((name) => ({ name, defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' as const }));

  private readonly target = new Float32Array(Control.Count);
  private readonly value = new Float32Array(Control.Count);
  private readonly lag = new Float32Array(Control.Count).fill(0.028);
  private readonly whites = [0, 1, 2, 3].map(() => new Float32Array(MAX_FRAMES));
  private readonly layers = LAYERS.map(() => new LayerBuffer());
  private readonly mixLeft = new Float32Array(MAX_FRAMES);
  private readonly mixRight = new Float32Array(MAX_FRAMES);
  private readonly noise: NoiseTable;
  private readonly random: Random;
  private readonly voices: Voices;
  private readonly clips = new Map<Clip, ClipData>();
  private readonly last = [0, 0];
  private readonly residue = [0, 0];
  private guest: Guest | null = null;
  private scene: Scene;
  private fresh = true;
  private waiting = true;
  private opening = 0;

  constructor(options: { processorOptions?: { seed?: number } }) {
    super();
    this.random = new Random(options.processorOptions?.seed ?? 90125);
    this.noise = new NoiseTable(this.random);
    this.voices = new Voices(this.layers);
    this.scene = this.build();
    this.target[Control.VolumeEngine] = 1;
    this.target[Control.VolumeWeather] = 1;

    for (const control of QUICK) {
      this.lag[control] = 0.006;
    }

    for (const control of GRADUAL) {
      this.lag[control] = 0.06;
    }

    for (const control of INSTANT) {
      this.lag[control] = 0;
    }

    this.lag[Control.Climb] = 0.3;

    this.port.onmessage = (event: MessageEvent<SoundMessage>): void => {
      this.receive(event.data);
    };
  }

  private build(): Scene {
    const { random, voices } = this;

    return {
      engine: new Engine(random, voices),
      weather: new WeatherBed(random, voices, this.clips),
      meadow: new Meadow(random),
      road: new RoadBed(random, voices),
      water: new Water(random, voices),
      ground: new Ground(random, voices),
      impacts: new Impacts(random, voices),
      space: new Space(),
      hearing: new Hearing(),
      limiter: new Limiter(),
      helmet: [0, 0],
      previousMode: -1,
    };
  }

  private clear(): void {
    const { target, last, residue } = this;
    const engine = target[Control.VolumeEngine];
    const weather = target[Control.VolumeWeather];
    target.fill(0);
    target[Control.VolumeEngine] = engine;
    target[Control.VolumeWeather] = weather;
    residue[0] = last[0];
    residue[1] = last[1];
    this.voices.clear();
    const { hearing, limiter } = this.scene;
    this.scene = this.guest ? { ...this.build(), hearing, limiter } : this.build();
    this.fresh = true;
    this.waiting = true;
    this.opening = 0;
  }

  private receive(message: SoundMessage): void {
    switch (message.type) {
      case 'controls':
        this.target.set(message.values);
        this.waiting = false;
        break;

      case 'clip':
        this.clips.set(message.clip.clip, message.clip);
        break;

      case 'break':
        if (!this.waiting) this.scene.impacts.snap(message.strength, message.hardness, message.pan);
        break;

      case 'reset':
        this.clear();
        break;

      case 'guest':
        this.guest = message.present ? new Guest() : null;
        break;

      case 'calm':
        this.scene.hearing.settle();
        break;

      default:
        this.port.postMessage(message.id);
    }
  }

  private follow(seconds: number): void {
    const { target, value, lag } = this;

    for (let i = 0; i < Control.Count; i++) {
      if (this.fresh || lag[i] === 0) {
        value[i] = target[i];
      } else {
        value[i] += (target[i] - value[i]) * easing(seconds, lag[i]);
      }
    }

    this.fresh = false;
  }

  private mix(frames: number, covered: number, away: number): void {
    const { layers, mixLeft, mixRight, value } = this;
    const { helmet } = this.scene;
    mixLeft.fill(0, 0, frames);
    mixRight.fill(0, 0, frames);

    for (let k = 0; k < layers.length; k++) {
      if (!layers[k].active || !ENGINE.has(k)) continue;

      const { left, right } = layers[k];
      const level = LEVELS[k as Layer] * value[Control.VolumeEngine];

      for (let i = 0; i < frames; i++) {
        mixLeft[i] += left[i] * level;
        mixRight[i] += right[i] * level;
      }
    }

    for (let i = 0; i < frames; i++) {
      helmet[0] += (mixLeft[i] - helmet[0]) * 0.19;
      helmet[1] += (mixRight[i] - helmet[1]) * 0.19;
      mixLeft[i] = helmet[0] + (mixLeft[i] - helmet[0]) * 0.54;
      mixRight[i] = helmet[1] + (mixRight[i] - helmet[1]) * 0.54;
    }

    this.guest?.leave(mixLeft, mixRight, frames, away);
    this.guest?.keep(mixLeft, mixRight, frames);

    for (let k = 0; k < layers.length; k++) {
      if (!layers[k].active || ENGINE.has(k) || (this.guest && k === Layer.Thunder)) continue;

      const { left, right } = layers[k];
      const group = WEATHER.has(k) ? value[Control.VolumeWeather] : k === Layer.Space ? 0.3 + 0.7 * value[Control.VolumeEngine] : 1;
      const level = LEVELS[k as Layer] * group * (k === Layer.Helmet ? covered : 1);

      for (let i = 0; i < frames; i++) {
        mixLeft[i] += left[i] * level;
        mixRight[i] += right[i] * level;
      }
    }
  }

  private finish(left: Float32Array, right: Float32Array | undefined, frames: number): void {
    const { mixLeft, mixRight, last, residue } = this;
    const keep = Math.exp(-1 / (SETTLING * RATE));
    const step = 1 / (OPENING * RATE);

    for (let i = 0; i < frames; i++) {
      this.opening = Math.min(1, this.opening + step);
      residue[0] *= keep;
      residue[1] *= keep;
      last[0] = mixLeft[i] * this.opening + residue[0];
      last[1] = mixRight[i] * this.opening + residue[1];
      left[i] = last[0];
      if (right) right[i] = last[1];
    }

    if (Math.abs(residue[0]) + Math.abs(residue[1]) < 1e-7) residue.fill(0);
  }

  private host(guest: Guest, input: Float32Array[] | undefined, parameters: Record<string, Float32Array>, master: Float32Array[], frames: number): void {
    const { mixLeft, mixRight, scene } = this;
    this.finish(mixLeft, mixRight, frames);
    guest.shade(mixLeft, mixRight, frames, parameters.smother[0], parameters.still[0]);
    guest.join(mixLeft, mixRight, frames, input);
    scene.hearing.render(mixLeft, mixRight, frames);
    scene.limiter.render(mixLeft, mixRight, frames);

    for (let i = 0; i < frames; i++) {
      master[0][i] = mixLeft[i];
      if (master[1]) master[1][i] = mixRight[i];
    }
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][], parameters: Record<string, Float32Array>): boolean {
    const master = outputs[0];
    const frames = Math.min(MAX_FRAMES, master[0].length);
    const { layers, value, whites, scene, mixLeft, mixRight, guest } = this;

    for (const layer of layers) {
      layer.clear(frames);
    }

    if (this.waiting) {
      mixLeft.fill(0, 0, frames);
      mixRight.fill(0, 0, frames);

      if (guest) {
        this.host(guest, inputs[0], parameters, master, frames);
      } else {
        this.finish(master[0], master[1], frames);
      }

      this.opening = 0;

      return true;
    }

    this.follow(frames / RATE);

    for (const white of whites) {
      this.noise.fill(white, frames);
    }

    if (value[Control.Mode] > 0 && scene.previousMode === 0) scene.hearing.strike(value[Control.CrashSeverity]);
    scene.previousMode = value[Control.Mode];

    scene.engine.render(guest ? guest.urge(value, parameters.rev[0]) : value, layers, frames, whites[0], whites[1]);
    scene.weather.render(value, layers, frames, whites);
    scene.meadow.render(value, layers, frames, whites);
    scene.road.render(value, layers, frames, whites);
    scene.water.render(value, layers, frames, whites);
    scene.ground.render(value, layers, frames, whites);
    scene.impacts.render(value, layers, frames, whites);
    this.voices.render(frames, whites[2]);
    scene.space.render(value, layers, frames);

    this.mix(frames, guest ? 1 - parameters.bare[0] : 1, parameters.away[0]);

    if (guest) {
      guest.veil(mixLeft, mixRight, frames, parameters.veilLeft[0], parameters.veilRight[0]);
      guest.part(mixLeft, mixRight, frames, parameters.part[0]);
      guest.bare(mixLeft, mixRight, frames, parameters.bare[0]);
      guest.press(mixLeft, mixRight, frames, parameters.press[0]);
      this.host(guest, inputs[0], parameters, master, frames);
    } else {
      scene.hearing.render(mixLeft, mixRight, frames);
      scene.limiter.render(mixLeft, mixRight, frames);
      this.finish(master[0], master[1], frames);
    }

    for (let k = 1; k < outputs.length; k++) {
      const layer = layers[k - 1];
      if (!layer?.active) continue;

      const level = LEVELS[(k - 1) as Layer];

      for (let i = 0; i < frames; i++) {
        outputs[k][0][i] = (layer.left[i] + layer.right[i]) * 0.5 * level;
      }
    }

    return true;
  }
}

registerProcessor('storm-sound', StormProcessor);
