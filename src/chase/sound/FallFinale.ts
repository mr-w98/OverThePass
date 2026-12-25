import { lerp } from '../../core/math';
import { FALL } from '../finale/fall/beats';
import { Beat, type BeatCue } from '../hunt/types';
import { beastHeart, type Pulse, riderHeart } from './Pulse';
import { Lungs, type RiderVoice } from './RiderVoice';
import type { SoundGraph } from './SoundGraph';
import { Group, type PlayOptions } from './Voices';

const FOREVER = 60;
const HAND = 2;
const STEPS = ['left', 'right', 'palm'] as const;
const PACKED = [0.34, 0.58, 0.78] as const;
const KNIT = [0.86, 0.91, 0.95] as const;
const QUIET = [0.3, 0.42, 0.55] as const;
const LAST = 2;
const DRONES = [
  [0, 0.4, 0.8],
  [1.55, 0.95, 0.94],
] as const;

export class FallFinale {
  private readonly heart: Pulse;
  private readonly host: Pulse;
  private readonly told = new Map<Beat, number>();
  private foot = 0;
  private dark = false;

  constructor(private readonly graph: SoundGraph, private readonly rider: RiderVoice) {
    this.heart = riderHeart(graph);
    this.host = beastHeart(graph);
  }

  begin(side: number): void {
    const { ear, arm, shade } = this.graph;
    this.told.clear();
    this.foot = 0;
    this.dark = false;
    this.rider.turn(Lungs.Cowed);
    ear.face(side);
    arm.face(-side);
    shade.glide('smother', 0.62, 0, FALL.shove - FALL.opening);
    shade.glide('still', 0.35, 0, FALL.shove - FALL.opening);
  }

  stop(seconds: number): void {
    this.heart.stop(seconds);
    this.host.stop(seconds);
  }

  update(): void {
    this.heart.update();
    this.host.update();
  }

  react(cue: Readonly<BeatCue>): void {
    const { voices, ear, arm, middle, skull, shade, flesh, helmet, room } = this.graph;
    const { rider, heart, host } = this;
    const { strength } = cue;
    const take = this.told.get(cue.beat) ?? 0;
    const last = Math.min(take, LAST);
    const seat: PlayOptions = { group: Group.Seat, level: strength, vital: true };
    this.told.set(cue.beat, take + 1);

    switch (cue.beat) {
      case Beat.Walk:
        this.walk(strength);
        break;

      case Beat.Shove:
        voices.play('body', middle, { ...seat, level: 1.2, rate: 0.82 });
        voices.play('lever', middle, { ...seat, level: 0.7, rate: 0.8, delay: 0.015 });
        voices.play('shove', middle, { ...seat, level: 1.5 });
        voices.play('shove', room.input, { ...seat, level: 0.4 });
        shade.pulse('part', 0.6, 0.2);
        break;

      case Beat.Halt:
        rider.freeze(1.1);
        shade.move('still', 0.12, 0.4);
        break;

      case Beat.Rise:
        voices.play('unfold', middle, seat);
        shade.move('still', 0.4, 0.9);
        heart.set(1.5, 0.45);
        break;

      case Beat.Crick:
        this.unbend(strength, take, seat);
        break;

      case Beat.Ankle:
        voices.play('ankle', middle, seat);
        shade.move('still', 0.1, 0.4);
        heart.set(2.5, 0.6);
        rider.endure('hauled');
        break;

      case Beat.Drag:
        voices.play('drag', middle, seat);
        voices.play('drag', skull, { ...seat, level: 0.4 });
        break;

      case Beat.Claw:
        voices.play('claw', take % 2 ? ear.input : arm.input, { ...seat, take });
        break;

      case Beat.Hoist:
        voices.play('hoist', middle, seat);
        voices.play('sway', middle, { ...seat, delay: 0.72, take: 0 });
        shade.move('press', 0.85, 0.7);
        shade.move('still', 0.3, 0.6);
        heart.set(2.1, 1.05);
        break;

      case Beat.Seam:
        voices.play('seam', middle, { ...seat, level: 1.2 });
        shade.move('still', 0.5, 0.4);
        heart.set(2.4, 0.6);
        break;

      case Beat.Rib:
        voices.play('rib', take % 2 ? ear.input : arm.input, { ...seat, level: lerp(0.7, 1, strength), take });
        voices.play('rib', middle, { ...seat, level: 0.3 * strength, take });
        break;

      case Beat.Inside:
        voices.play('inside', middle, { ...seat, level: 1.5 });
        shade.move('still', 0.72, 0.6);
        shade.move('press', 0.4, 0.8);
        heart.stop(0.3);
        host.set(0.8, 0.5);
        break;

      case Beat.Grope:
        voices.play('grope', middle, seat);
        break;

      case Beat.Fold:
        voices.play('fold', middle, { ...seat, level: take ? 1.15 : 0.95, take });
        voices.play('fold', skull, { ...seat, level: take ? 0.65 : 0.35, take });
        shade.pulse('still', 0.92, take ? 0.24 : 0.14);
        helmet.choke(0.78, 0.17);
        host.set(0.8, 0.35);
        break;

      case Beat.Stuff:
        voices.play('stuff', middle, { ...seat, level: 0.8, take });
        voices.play('stuff', flesh.input, { ...seat, level: 0.9, take });
        shade.move('still', 0.3, 0.3);
        shade.move('smother', PACKED[last], 0.26);
        helmet.enclose(PACKED[last], 0.26);
        break;

      case Beat.Skewer:
        voices.play('skewer', take % 2 ? arm.input : ear.input, { ...seat, take });
        voices.play('skewer', skull, { ...seat, level: 0.55 * strength, take });
        break;

      case Beat.Close:
        voices.play('caging', flesh.input, { ...seat, level: 0.9 });
        voices.play('caging', middle, { ...seat, level: 1.2 });
        shade.move('smother', KNIT[0], 0.3);
        shade.move('press', 0, 0.4);
        helmet.enclose(1, 0.4);
        host.set(0.95, 0.85);
        break;

      case Beat.Seal:
        voices.play('seal', middle, { ...seat, take });
        shade.move('smother', KNIT[last], 0.35);
        shade.move('still', QUIET[last], 0.4);
        break;

      case Beat.Stride:
        this.stride(take % STEPS.length, strength);
        break;

      case Beat.Vanish:
        voices.play('sway', flesh.input, { ...seat, level: 0.9, rate: 0.8, take: 1 });
        shade.move('smother', 1, 1.2);
        shade.move('still', 0.6, 1.4);
        host.set(0.72, 0.9);
        break;

      case Beat.Later:
        rider.silence(0.8);
        voices.play('lurk', flesh.input, { ...seat, level: 0.75, take: 1 });
        shade.move('smother', 0.72, 1.4);
        shade.move('still', 0.12, 1.6);
        helmet.enclose(0.8, 1.4);
        host.set(0.55, 0.45);
        break;

      case Beat.Glimpse:
        for (const [delay, level, rate] of DRONES) {
          voices.play('rival', middle, { ...seat, level, rate, delay });
        }

        break;

      case Beat.Gather:
        voices.play('draw', flesh.input, { ...seat, level: 1.1, take: 0 });
        voices.play('twist', flesh.input, { ...seat, level: 0.5, rate: 0.7, delay: 0.35 });
        shade.move('still', 0.45, 0.8);
        host.set(1.9, 0.85);
        break;

      case Beat.Strike:
        voices.play('scream', flesh.input, { ...seat, level: 1.3, take: 1 });
        voices.play('weight', middle, { ...seat, level: 1.3, rate: 0.85 });
        voices.play('rib', middle, { ...seat, level: 0.8 });
        shade.pulse('part', 0.7, 0.4);
        break;

      case Beat.Black:
        this.shut();
        break;

      default:
        break;
    }
  }

  private walk(strength: number): void {
    const { voices, middle, room, random } = this.graph;
    const { dark } = this;
    const limb = this.foot;
    const options: PlayOptions = { group: Group.Tail, rate: random.range(0.9, 0.96), vital: true };
    voices.play(STEPS[limb], middle, { ...options, level: strength * (dark ? 0.7 : 0.95) });
    voices.play(STEPS[limb], room.input, { ...options, level: strength * (dark ? 0.9 : 0.5) });

    if (!dark) {
      voices.play('puddle', middle, { ...options, level: 0.4 * strength, rate: 0.88 });
      voices.play('weight', middle, { ...options, level: 0.9 * strength, rate: 0.9 });
    }

    this.foot = (limb + 1) % (dark ? STEPS.length : HAND);
  }

  private unbend(strength: number, take: number, seat: PlayOptions): void {
    const { voices, middle, room, shade } = this.graph;

    if (strength >= 1) {
      voices.play('crane', middle, seat);
      voices.play('crane', room.input, { ...seat, level: 0.35 });
      shade.pulse('still', 0.55, 0.3);
      this.heart.set(1.9, 0.6);

      return;
    }

    voices.play('crick', middle, { ...seat, level: lerp(0.6, 1, strength), take });
    voices.play('crick', room.input, { ...seat, level: 0.3 * strength, take });
  }

  private stride(limb: number, strength: number): void {
    const { voices, flesh, random } = this.graph;
    const rate = random.range(0.86, 0.94);
    const level = 0.8 * strength;
    voices.play(STEPS[limb], flesh.input, { group: Group.Seat, level: level * (limb === HAND ? 1.15 : 1), rate, vital: true });
    voices.play('weight', flesh.input, { group: Group.Seat, level: level * (limb === HAND ? 0.6 : 0.3), rate, vital: true });
    if (limb !== HAND) return;

    voices.play('huffOut', flesh.input, { group: Group.Seat, level: 0.7 * strength, rate: random.range(0.86, 0.94), delay: 0.03, vital: true });
  }

  private shut(): void {
    const { voices, shade } = this.graph;
    this.dark = true;
    this.foot = 0;
    this.stop(0.03);
    voices.silence(Group.Seat, 0.05);
    this.rider.silence(0.05);
    shade.allow(1);
    if (this.told.has(Beat.Strike)) shade.pulse('still', 1, FOREVER);
    else shade.move('still', 0.35, 0.4);
  }
}
