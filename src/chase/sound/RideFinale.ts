import { lerp, smoothstep } from '../../core/math';
import { Beat, type BeatCue } from '../hunt/types';
import { beastHeart, type Pulse, riderHeart } from './Pulse';
import type { RiderVoice } from './RiderVoice';
import type { SoundGraph } from './SoundGraph';
import { Group, type PlayOptions } from './Voices';

const RIGHT = -1;
const FOREVER = 60;
const SPURTS = [
  [0.52, 1],
  [0.95, 0.8],
  [1.42, 0.62],
  [1.98, 0.42],
] as const;
const DRIPS = [
  [0.32, 1],
  [0.81, 0.7],
  [1.13, 0.9],
] as const;

export class RideFinale {
  private readonly heart: Pulse;
  private readonly gullet: Pulse;
  private strands = 0;
  private pops = 0;
  private cracks = 0;

  constructor(private readonly graph: SoundGraph, private readonly rider: RiderVoice) {
    this.heart = riderHeart(graph);
    this.gullet = beastHeart(graph);
  }

  begin(side: number): void {
    const { ear, arm } = this.graph;
    this.strands = 0;
    this.pops = 0;
    this.cracks = 0;
    ear.face(side);
    arm.face(RIGHT);
  }

  stop(seconds: number): void {
    this.heart.stop(seconds);
    this.gullet.stop(seconds);
  }

  update(): void {
    this.heart.update();
    this.gullet.update();
  }

  react(cue: Readonly<BeatCue>, speed: number): void {
    const { voices, ear, arm, middle, skull, shade, helmet, flesh, room } = this.graph;
    const { rider, heart, gullet } = this;
    const { strength } = cue;
    const seat: PlayOptions = { group: Group.Seat, level: strength, vital: true };

    switch (cue.beat) {
      case Beat.Mount:
        shade.pulse('part', 0.7, 0.25);
        shade.pulse('still', 0.3, 0.08);
        voices.play('saddle', middle, { ...seat, level: lerp(0.8, 1, smoothstep(6, 20, speed)) });
        voices.play('reach', arm.input, { ...seat, delay: 0.38 });
        rider.endure('mounted');
        break;

      case Beat.Knocked:
        voices.play('thock', skull, { ...seat, level: 0.8 });
        break;

      case Beat.Clamp:
        voices.play('clamp', arm.input, seat);
        arm.tighten(0.35, 0.4);
        shade.move('press', 0.3, 0.5);
        rider.endure('torn');
        break;

      case Beat.Twist:
        voices.play('twist', arm.input, seat);
        voices.play('twist', skull, { ...seat, level: 0.35 });
        shade.move('still', 0.35, 0.6);
        break;

      case Beat.Snap:
        shade.pulse('still', 0.88, 0.34);
        voices.play('snap', arm.input, { ...seat, level: 0.85 });
        voices.play('snap', skull, { ...seat, level: 0.5 });
        break;

      case Beat.Rip:
        this.tear(strength, seat);
        break;

      case Beat.Sever:
        this.sever(seat);
        break;

      case Beat.Surge:
        voices.play('reach', arm.input, { ...seat, level: 0.8, rate: 1.1 });
        shade.move('rev', 0.3, 1.5);
        shade.move('still', 0, 0.4);
        shade.move('press', 0, 0.6);
        break;

      case Beat.Loom:
        voices.play('hair', skull, { ...seat, level: 1.7 });
        voices.play('crane', flesh.input, { ...seat, level: 0.6, rate: 0.85, delay: 0.12 });
        voices.play('huffIn', ear.input, { ...seat, level: 0.8, rate: 0.9, take: 2 });
        shade.move('still', 0.45, 1.1);
        shade.move('press', 0.8, 1);
        heart.set(2.3, 0.7);
        break;

      case Beat.Stare:
        shade.move('still', 0.93, 0.6);
        shade.move('rev', 0.2, 1);
        heart.set(1.05, 1);

        for (const [delay, level] of DRIPS) {
          voices.play('drip', skull, { ...seat, level, delay });
        }

        break;

      case Beat.Unhinge:
        this.unhinge(seat);
        break;

      case Beat.Breath:
        voices.play('huffOut', middle, { ...seat, level: 1.2, rate: 0.85, take: 1 });
        shade.move('smother', 0.3, 0.4);
        break;

      case Beat.Engulf:
        voices.play('engulf', middle, seat);
        shade.move('smother', 0.74, 0.4);
        shade.move('still', 0.42, 0.5);
        shade.move('rev', 0.3, 0.6);
        shade.move('press', 0, 0.4);
        helmet.enclose(0.8, 0.4);
        heart.stop(0.2);
        gullet.set(1.25, 0.5);
        break;

      case Beat.Scrape:
        voices.play('scrape', middle, seat);
        voices.play('scrape', skull, { ...seat, level: 0.5 });
        break;

      case Beat.Crack:
        voices.play('craze', middle, { ...seat, level: lerp(0.7, 1.4, strength), take: this.cracks++ });
        break;

      case Beat.Swallow:
        voices.play('swallow', flesh.input, { ...seat, level: 1.1 });
        voices.play('swallow', skull, { ...seat, level: 0.6 });
        shade.move('smother', 0.9, 0.5);
        shade.move('still', 0.62, 0.5);
        gullet.set(1.9, 0.7);
        break;

      case Beat.Burst:
        voices.play('burst', middle, seat);
        shade.pulse('still', 0.9, 0.1);
        break;

      case Beat.Crush:
        shade.allow(1);
        gullet.stop(0.05);
        rider.silence(0.05);
        voices.play('crush', middle, { ...seat, group: Group.Tail, level: 1.5 });
        shade.pulse('still', 1, 0.42);
        break;

      case Beat.Black:
        shade.allow(1);
        this.stop(0.05);
        voices.silence(Group.Seat, 0.1);
        shade.pulse('still', 1, 0.04);
        break;

      case Beat.Runaway:
        shade.pulse('smother', 0, FOREVER);
        shade.pulse('bare', 1, FOREVER);
        shade.pulse('rev', 0.5, FOREVER);
        shade.glide('still', 1, 0.08, 0.12);
        shade.glide('away', 0.04, 0.52, 1.45);
        break;

      case Beat.Wreck:
        shade.pulse('away', 1, FOREVER);
        shade.glide('still', 0.2, 0.94, 1);
        voices.play('wreck', middle, { ...seat, group: Group.Tail, level: 1.4 });
        voices.play('wreck', room.input, { ...seat, group: Group.Tail, level: 0.9 });
        break;

      case Beat.Buckle:
        shade.pulse('still', 0.94, FOREVER);
        voices.play('buckled', ear.input, { ...seat, group: Group.Tail, level: 0.75 });
        break;

      default:
        break;
    }
  }

  private tear(strength: number, seat: PlayOptions): void {
    const { voices, arm, skull, shade } = this.graph;

    if (strength >= 1) {
      voices.play('rip', arm.input, seat);
      voices.play('rip', skull, { ...seat, level: 0.35 });
      shade.move('still', 0.4, 0.8);

      return;
    }

    const take = this.strands++;
    voices.play('strand', arm.input, { ...seat, level: 1, take });
    voices.play('strand', skull, { ...seat, level: 0.35, take });
  }

  private sever(seat: PlayOptions): void {
    const { voices, arm, middle, skull, shade, helmet } = this.graph;
    shade.pulse('still', 0.8, 0.16);
    helmet.choke(0.7, 0.13);
    voices.play('sever', arm.input, { ...seat, level: 1.15 });
    voices.play('sever', middle, { ...seat, level: 0.4 });
    voices.play('spatter', skull, { ...seat, level: 1.5, delay: 0.09 });
    voices.play('spatter', middle, { ...seat, level: 0.4, delay: 0.1 });

    for (const [delay, level] of SPURTS) {
      voices.play('spurt', arm.input, { ...seat, level: level * 1.2, delay });
    }

    this.heart.set(2.8, 0.55);
  }

  private unhinge(seat: PlayOptions): void {
    const { voices, middle, skull } = this.graph;
    const take = this.pops++;
    voices.play('unhinge', middle, { ...seat, level: 0.85 + 0.25 * take, take });
    voices.play('unhinge', skull, { ...seat, level: 0.3, take });
    if (take < 2) return;

    voices.play('gash', middle, { ...seat, level: 1.3, delay: 0.05 });
    this.heart.set(2.6, 0.85);
  }
}
