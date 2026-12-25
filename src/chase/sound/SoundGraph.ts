import type { Random } from '../../core/math';
import { Ear } from './Ear';
import { Flesh } from './Flesh';
import { Helmet } from './Helmet';
import { RideShade } from './RideShade';
import { Room } from './Room';
import type { SoundBank } from './SoundBank';
import { Voices } from './Voices';

export class SoundGraph {
  readonly bus: GainNode;
  readonly middle: GainNode;
  readonly skull: GainNode;
  readonly roadside: GainNode;
  readonly room: Room;
  readonly ear: Ear;
  readonly arm: Ear;
  readonly helmet: Helmet;
  readonly flesh: Flesh;
  readonly voices: Voices;
  readonly shade: RideShade;
  private readonly bone: AudioNode[];

  constructor(
    readonly context: BaseAudioContext,
    mixer: AudioWorkletNode,
    readonly bank: SoundBank,
    readonly random: Random,
    volume: number,
  ) {
    this.bus = new GainNode(context, { gain: volume, channelCount: 2, channelCountMode: 'explicit' });
    this.middle = new GainNode(context, { gain: Math.SQRT1_2 });
    this.room = new Room(context, this.bus);
    this.ear = new Ear(context, this.bus);
    this.arm = new Ear(context, this.bus);
    this.helmet = new Helmet(context, this.bus, this.room.input);
    this.flesh = new Flesh(context, this.bus);
    this.voices = new Voices(context, bank, random);
    this.shade = new RideShade(context, mixer);
    this.middle.connect(this.bus);
    this.roadside = new GainNode(context);
    this.roadside.connect(this.bus);
    this.skull = new GainNode(context, { gain: Math.SQRT1_2 });
    const dull = new BiquadFilterNode(context, { type: 'highshelf', frequency: 2400, gain: -9 });
    const jaw = new BiquadFilterNode(context, { type: 'peaking', frequency: 330, Q: 0.9, gain: 7 });
    this.skull.connect(dull).connect(jaw).connect(this.bus);
    this.bone = [this.roadside, this.skull, dull, jaw];
    this.bus.connect(mixer);
  }

  makeWay(level: number, seconds: number): void {
    this.roadside.gain.setTargetAtTime(level, this.context.currentTime, seconds / 3);
  }

  clear(): void {
    this.voices.clear();
    this.shade.clear();
    this.makeWay(1, 0.01);
  }

  close(): void {
    this.voices.clear();
    this.shade.clear();
    this.room.close();
    this.ear.close();
    this.arm.close();
    this.helmet.close();
    this.flesh.close();
    this.middle.disconnect();

    for (const node of this.bone) {
      node.disconnect();
    }

    this.bus.disconnect();
  }
}
