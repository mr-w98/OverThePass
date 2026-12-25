import type { SoundGraph } from './SoundGraph';
import { Group } from './Voices';

const AHEAD = 0.1;

export class Pulse {
  private rate = 0;
  private level = 0;
  private next = 0;

  constructor(private readonly graph: SoundGraph, private readonly beat: (delay: number, level: number, rate: number) => void) {}

  set(rate: number, level: number): void {
    const { currentTime } = this.graph.context;
    if (this.rate <= 0 || this.next < currentTime) this.next = currentTime + 0.05;

    this.rate = rate;
    this.level = level;
  }

  stop(seconds: number): void {
    if (this.rate <= 0) return;

    this.rate = 0;
    this.graph.voices.silence(Group.Heart, seconds);
  }

  update(): void {
    if (this.rate <= 0) return;

    const { context, random } = this.graph;
    if (context.currentTime + AHEAD < this.next) return;

    this.beat(Math.max(0, this.next - context.currentTime), this.level, this.rate);
    this.next = Math.max(this.next, context.currentTime) + random.range(0.97, 1.03) / this.rate;
  }
}

export const riderHeart = (graph: SoundGraph): Pulse => {
  const { voices, middle, random } = graph;

  return new Pulse(graph, (delay, level, rate) => {
    voices.play('lub', middle, { group: Group.Heart, level, delay, rate: random.range(0.96, 1.02), vital: true });
    voices.play('dub', middle, { group: Group.Heart, level: level * 0.9, delay: delay + Math.min(0.31, 0.36 / rate + 0.06), vital: true });
  });
};

export const beastHeart = (graph: SoundGraph): Pulse => {
  const { voices, middle, flesh } = graph;

  return new Pulse(graph, (delay, level) => {
    voices.play('pound', flesh.input, { group: Group.Heart, level, delay, vital: true });
    voices.play('pound', middle, { group: Group.Heart, level: level * 0.45, delay, vital: true });
  });
};
