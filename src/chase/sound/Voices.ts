import type { Random } from '../../core/math';
import type { Sound } from './clips';
import { LEVELS } from './levels';
import type { SoundBank } from './SoundBank';

const LIMIT = 28;
const SILENT = 0.0004;

export enum Group {
  Outside = 0,
  Road = 1,
  Seat = 2,
  Tail = 3,
  Rider = 4,
  Blow = 5,
  Heart = 6,
  Sky = 7,
}

export interface PlayOptions {
  group: Group;
  level?: number;
  rate?: number;
  delay?: number;
  vital?: boolean;
  take?: number;
}

export interface Voice {
  readonly sound: Sound;
  readonly take: number;
  readonly source: AudioBufferSourceNode;
  readonly gain: GainNode;
  readonly group: Group;
  readonly vital: boolean;
  readonly length: number;
}

export interface Bed {
  readonly source: AudioBufferSourceNode;
  readonly gain: GainNode;
  readonly level: number;
}

export class Voices {
  private readonly playing: Voice[] = [];

  constructor(
    private readonly context: BaseAudioContext,
    private readonly bank: SoundBank,
    private readonly random: Random,
  ) {}

  get count(): number {
    return this.playing.length;
  }

  has(voice: Voice): boolean {
    return this.playing.includes(voice);
  }

  latest(group: Group, fits: (sound: Sound) => boolean): Voice | null {
    for (let i = this.playing.length - 1; i >= 0; i--) {
      const voice = this.playing[i];
      if (voice.group === group && fits(voice.sound)) return voice;
    }

    return null;
  }

  takesOf(sound: Sound): number {
    return this.bank.count(sound);
  }

  levelOf(sound: Sound): number {
    return LEVELS[sound];
  }

  play(sound: Sound, into: AudioNode, options: PlayOptions): Voice | null {
    const { group, level = 1, rate = 1, delay = 0, vital = false, take } = options;
    if (level < SILENT || !this.makeRoom(vital)) return null;

    return this.open(sound, this.bank.take(sound, this.random.next(), take), into, LEVELS[sound] * level, rate, delay, group, vital, false);
  }

  loop(sound: Sound, into: AudioNode, group: Group): Voice | null {
    if (!this.makeRoom(true)) return null;

    return this.open(sound, this.bank.take(sound, 0), into, 0, 1, 0, group, true, true);
  }

  bed(sound: Sound, into: AudioNode): Bed {
    const { context, random } = this;
    const buffer = this.bank.take(sound, 0);
    const source = new AudioBufferSourceNode(context, { buffer, loop: true });
    const gain = new GainNode(context, { gain: 0 });
    source.connect(gain).connect(into);
    source.start(0, random.next() * buffer.duration);

    return { source, gain, level: LEVELS[sound] };
  }

  private open(sound: Sound, buffer: AudioBuffer, into: AudioNode, level: number, rate: number, delay: number, group: Group, vital: boolean, looped: boolean): Voice {
    const { context } = this;
    const source = new AudioBufferSourceNode(context, { buffer, loop: looped, playbackRate: rate });
    const gain = new GainNode(context, { gain: level });
    const voice: Voice = { sound, take: this.bank.placeOf(sound, buffer), source, gain, group, vital, length: buffer.duration / rate };
    source.connect(gain).connect(into);
    source.onended = (): void => {
      this.drop(voice);
    };

    if (looped) source.start(0, this.random.next() * buffer.duration);
    else source.start(delay > 0 ? context.currentTime + delay : 0);

    this.playing.push(voice);

    return voice;
  }

  private makeRoom(vital: boolean): boolean {
    if (this.playing.length < LIMIT) return true;
    if (!vital) return false;

    const spare = this.playing.find((voice) => !voice.vital);
    if (spare) this.drop(spare);

    return true;
  }

  private drop(voice: Voice): void {
    const place = this.playing.indexOf(voice);
    if (place >= 0) this.playing.splice(place, 1);

    voice.source.onended = null;
    voice.source.stop();
    voice.source.disconnect();
    voice.gain.disconnect();
  }

  release(voice: Voice, seconds: number, after = 0): void {
    if (!this.playing.includes(voice)) return;

    const now = this.context.currentTime + after;
    voice.gain.gain.cancelScheduledValues(now);
    voice.gain.gain.setTargetAtTime(0, now, seconds / 4);
    voice.source.stop(now + seconds * 1.6);
  }

  silence(group: Group, seconds: number): void {
    for (const voice of this.playing) {
      if (voice.group === group) this.release(voice, seconds);
    }
  }

  clear(): void {
    while (this.playing.length > 0) {
      this.drop(this.playing[this.playing.length - 1]);
    }
  }
}
