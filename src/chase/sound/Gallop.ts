import { clamp } from '../../core/math';
import { type Breathing, IDLE, PANT } from './breathing';
import { LEVELS } from './levels';
import type { SoundGraph } from './SoundGraph';

const BEND = 0.07;
const NUDGE = 0.02;
const EASE = 0.06;
const RATIOS = [1, 0.5] as const;
const SLOWEST = 1.3;
const FASTER = 1.42;
const SPLICE = 0.12;
const AHEAD = 0.05;
const LEAVE = 0.045;
const SWALLOW = 0.11;
const EARLY = 0.05;
const RETURN = 0.02;
const SETTLE = 0.12;
const HAND = 0.5;
const RISE = 0.1;

interface Run {
  readonly breath: Breathing;
  readonly source: AudioBufferSourceNode;
  readonly fade: GainNode;
  at: number;
  clock: number;
  rate: number;
}

export class Gallop {
  slip = 0;

  private readonly tone: GainNode;
  private readonly gate: GainNode;
  private readonly leaving = new Set<Run>();
  private run: Run | null = null;
  private opened = false;
  private shutAt = 0;
  private sent = 0;

  constructor(private readonly graph: SoundGraph, out: AudioNode) {
    const { context } = graph;
    this.tone = new GainNode(context, { gain: 0 });
    this.gate = new GainNode(context, { gain: 0 });
    this.tone.connect(this.gate).connect(out);
  }

  get sounding(): boolean {
    return this.opened;
  }

  untilQuiet(from = 0): number {
    const { run } = this;
    if (!run) return 0;

    const { turns, length } = run.breath;
    const at = (run.at + from * run.rate) % length;
    const next = turns.find((turn) => turn >= at) ?? turns[0] + length;

    return (next - at) / run.rate;
  }

  breathe(stride: number, cadence: number, level: number, dt: number): void {
    const now = this.graph.context.currentTime;
    const { run } = this;
    const wanted = this.choose(cadence);

    for (const old of this.leaving) {
      this.follow(old, now);
    }

    if (!run) {
      this.enter(wanted, now);

      return;
    }

    this.follow(run, now);
    this.colour(level * LEVELS[run.breath.sound], now);
    this.pace(run, stride, cadence, dt, now);
    if (wanted === run.breath || now < run.clock) return;

    const wait = this.untilQuiet();
    if (wait < AHEAD + dt) this.enter(wanted, now + wait);
  }

  private choose(cadence: number): Breathing {
    const slow = this.run?.breath === IDLE;

    return cadence < (slow ? FASTER : SLOWEST) ? IDLE : PANT;
  }

  private pace(run: Run, stride: number, cadence: number, dt: number, now: number): void {
    let wanted = 1;
    this.slip = 0;

    if (run.breath === PANT) {
      const fits = RATIOS.map((ratio) => (cadence * ratio) / PANT.pace);
      const fit = fits.reduce((best, value) => (Math.abs(Math.log(value)) < Math.abs(Math.log(best)) ? value : best));
      wanted = clamp(fit, 1 - BEND, 1 + BEND);

      if (wanted === fit) {
        this.slip = this.lateness(run, stride, cadence);
        wanted = clamp(fit * (1 + clamp(this.slip * 0.3, -NUDGE, NUDGE)), 1 - BEND, 1 + BEND);
      }
    }

    run.rate += clamp(wanted - run.rate, -EASE * dt, EASE * dt);
    run.source.playbackRate.setValueAtTime(run.rate, now);
  }

  private lateness(run: Run, stride: number, cadence: number): number {
    const { blows, length } = run.breath;
    const next = blows.find((blow) => blow >= run.at) ?? blows[0] + length;
    const strides = ((next + RISE - run.at) / run.rate) * cadence + stride - HAND;

    return strides - Math.round(strides);
  }

  private enter(breath: Breathing, seam: number): void {
    const { context, random, bank } = this.graph;
    const now = context.currentTime;
    const { blows } = breath;
    const start = blows[Math.floor(random.next() * blows.length)];
    const from = Math.max(now, seam - SPLICE / 2);
    const source = new AudioBufferSourceNode(context, { buffer: bank.take(breath.sound, 0, 0), loop: true });
    const fade = new GainNode(context, { gain: 0 });
    source.connect(fade).connect(this.tone);
    fade.gain.setValueAtTime(0, from);
    fade.gain.linearRampToValueAtTime(1, from + SPLICE);
    source.start(from, start);
    if (this.run) this.leave(this.run, from, SPLICE);

    this.run = { breath, source, fade, at: start, clock: from, rate: 1 };
  }

  private leave(run: Run, from: number, seconds: number): void {
    const { gain } = run.fade;
    this.leaving.add(run);
    gain.cancelScheduledValues(from);
    gain.setTargetAtTime(0, from, seconds / 3);
    run.source.stop(from + seconds * 2.5);
    run.source.onended = (): void => {
      this.leaving.delete(run);
      this.free(run);
    };
  }

  private free(run: Run): void {
    run.source.onended = null;
    run.source.disconnect();
    run.fade.disconnect();
  }

  private follow(run: Run, now: number): void {
    if (now <= run.clock) return;

    run.at = (run.at + (now - run.clock) * run.rate) % run.breath.length;
    run.clock = now;
  }

  private colour(level: number, now: number): void {
    if (Math.abs(level - this.sent) < 0.003) return;

    this.sent = level;
    this.tone.gain.setTargetAtTime(level, now, SETTLE);
  }

  open(delay = 0): void {
    if (this.opened) return;

    const { gate, graph } = this;
    const now = graph.context.currentTime;
    const from = Math.max(delay, this.shutAt - now);
    this.opened = true;
    gate.gain.cancelScheduledValues(now);
    gate.gain.setTargetAtTime(1, now + from + this.untilQuiet(from), RETURN);
  }

  shut(wait = this.untilQuiet()): void {
    if (!this.opened) return;

    const { gate, graph } = this;
    const now = graph.context.currentTime;
    const leave = wait < this.untilQuiet() - EARLY ? SWALLOW : LEAVE;
    this.opened = false;
    this.shutAt = now + wait + leave * 4;
    gate.gain.cancelScheduledValues(now);
    gate.gain.setTargetAtTime(0, now + wait, leave);
  }

  stop(seconds: number): void {
    this.shut(0);
    if (this.run) this.leave(this.run, this.graph.context.currentTime, seconds);

    this.run = null;
  }

  reset(): void {
    const now = this.graph.context.currentTime;

    for (const run of [...this.leaving, ...(this.run ? [this.run] : [])]) {
      run.source.stop();
      this.free(run);
    }

    this.leaving.clear();
    this.run = null;
    this.opened = false;
    this.shutAt = 0;
    this.slip = 0;
    this.sent = 0;

    for (const { gain } of [this.gate, this.tone]) {
      gain.cancelScheduledValues(now);
      gain.setValueAtTime(0, now);
    }
  }

  close(): void {
    this.reset();
    this.gate.disconnect();
    this.tone.disconnect();
  }
}
