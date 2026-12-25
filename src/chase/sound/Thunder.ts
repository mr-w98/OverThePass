import { clamp, lerp } from '../../core/math';
import { bolt } from '../../render/bolt';
import { CueKind, type HuntCue, type HuntState, Phase } from '../hunt/types';
import type { Pressure } from './Pressure';
import type { SoundGraph } from './SoundGraph';
import { Group, type Voice } from './Voices';

const SOON = 0.07;
const LATE = 0.62;
const HOLDS = 1.3;
const YIELD = 0.2;
const DULL = 480;
const SHARP = 11000;

export class Thunder {
  private readonly sky: BiquadFilterNode;
  private readonly place: StereoPannerNode;
  private seen = bolt.serial;
  private due = -1;
  private near = 0;
  private roll: Voice | null = null;

  constructor(private readonly graph: SoundGraph, private readonly pressure: Pressure) {
    const { context, bus } = graph;
    this.sky = new BiquadFilterNode(context, { type: 'lowpass', frequency: SHARP, Q: 0.4 });
    this.place = new StereoPannerNode(context);
    this.sky.connect(this.place).connect(bus);
  }

  reset(): void {
    this.seen = bolt.serial;
    this.due = -1;
    this.roll = null;
  }

  hush(seconds: number): void {
    this.seen = bolt.serial;
    this.due = -1;
    this.roll = null;
    this.graph.voices.silence(Group.Sky, seconds);
  }

  update(hunt: Readonly<HuntState>, cues: readonly HuntCue[]): void {
    const { context, shade } = this.graph;
    const now = context.currentTime;
    const poised = hunt.phase === Phase.Winding || hunt.phase === Phase.Striking;

    if (bolt.serial !== this.seen) {
      this.seen = bolt.serial;
      this.near = clamp(bolt.near, 0, 1);
      this.due = now + lerp(LATE, SOON, this.near);
      this.place.pan.value = clamp(bolt.pan * 0.4, -1, 1);
      if (!poised && !bolt.gentle) shade.pulse('still', 0.55, this.due - now);
    }

    if (cues.some(({ kind }) => kind === CueKind.Hush || kind === CueKind.Scream)) this.yield();
    if (this.due < 0 || now < this.due) return;

    const waited = now - this.due;
    if (poised && waited < HOLDS) return;

    this.due = -1;
    this.strike(poised, Math.max(0, this.near - 0.6 * waited));
  }

  private strike(poised: boolean, near: number): void {
    const { voices, context, random, shade } = this.graph;
    const { sky } = this;
    const level = lerp(0.5, 1, near) * (bolt.gentle ? 0.5 : 1) * (poised ? 0.35 : 1);
    sky.frequency.setValueAtTime(DULL * (SHARP / DULL) ** (near * near), context.currentTime);
    if (!bolt.gentle && !poised) {
      voices.play('clap', sky, { group: Group.Sky, level, rate: random.range(0.92, 1.06), vital: true });
      shade.pulse('still', 0.6 * near, 0.32);
      this.pressure.duck(0.75 * near, 0.6);
    }

    this.roll = voices.play('rumble', sky, { group: Group.Sky, level, rate: random.range(0.88, 1.05), vital: true });
  }

  private yield(): void {
    const { roll, graph } = this;
    if (!roll || !graph.voices.has(roll)) return;

    roll.gain.gain.setTargetAtTime(graph.voices.levelOf('rumble') * YIELD, graph.context.currentTime, 0.05);
  }

  close(): void {
    this.sky.disconnect();
    this.place.disconnect();
  }
}
