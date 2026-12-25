import type { Sound } from './clips';
import { Gallop } from './Gallop';
import type { SoundGraph } from './SoundGraph';
import { type Bed, Group, type Voice } from './Voices';

const HANDOVER = 0.24;
const INTO = 0.03;
const RESUME = 0.12;
const LINGER = 0.45;
const PROMPT = 0.12;
const FAINT = 0.36;
const SPENT = 0.55;
const STALE = [Infinity, 0.3, 0.12] as const;
const WHIM = 0.15;
const MOCK_REACH = 16;
const MOCK_REST = 19;
const MOCK_WAIT: readonly [number, number] = [0.7, 1.6];
const PATIENCE = 7;

const MOCKERY: Readonly<Partial<Record<Sound, Sound>>> = {
  wince: 'mockWince',
  blow: 'mockBlow',
  spill: 'mockSpill',
};

const RUMBLE_IN = 0.09;
const RUMBLE_OUT = 0.3;

export type Cry = Extract<Sound, 'scream' | 'panic'>;

export interface Speech {
  level?: number;
  delay?: number;
  take?: number;
  sudden?: boolean;
  prompt?: boolean;
}

export class Throat {
  readonly lungs: Gallop;
  private voice: Voice | null = null;
  private scream: Voice | null = null;
  private screamed: { sound: Cry; take: number }[] = [];
  private until = 0;
  private heard: Voice | null = null;
  private echo: { sound: Sound; take: number; wait: number } | null = null;
  private mocked = 0;
  private readonly rumble: Bed;
  private rumbling = 0;

  constructor(private readonly graph: SoundGraph, private readonly mouth: AudioNode) {
    this.lungs = new Gallop(graph, mouth);
    this.rumble = graph.voices.bed('growl', mouth);
  }

  get screaming(): boolean {
    return this.scream !== null && this.graph.voices.has(this.scream);
  }

  get speaking(): boolean {
    return this.graph.context.currentTime < this.until;
  }

  growl(level: number, urgency = 0): void {
    const { gain, source, level: full } = this.rumble;
    const wanted = level * full;
    const now = this.graph.context.currentTime;
    if (Math.abs(wanted - this.rumbling) < 0.004) return;

    gain.gain.setTargetAtTime(wanted, now, wanted > this.rumbling ? RUMBLE_IN : RUMBLE_OUT);
    source.playbackRate.setTargetAtTime(0.94 + 0.16 * urgency, now, 0.2);
    this.rumbling = wanted;
  }

  private quell(): void {
    const { gain } = this.rumble.gain;
    const now = this.graph.context.currentTime;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(0, now);
    this.rumbling = 0;
  }

  reset(): void {
    this.lungs.reset();
    this.quell();
    this.voice = null;
    this.scream = null;
    this.screamed = [];
    this.until = 0;
    this.heard = null;
    this.echo = null;
    this.mocked = 0;
  }

  say(sound: Sound, { level = 1, delay = 0, take, sudden = false, prompt = false }: Speech = {}): void {
    const { voices, context } = this.graph;
    const wait = Math.max(delay, sudden ? 0 : Math.min(this.turn(), prompt ? PROMPT : Infinity));
    this.lungs.shut(wait);
    this.yield(sudden ? HANDOVER / 2 : HANDOVER, wait);
    this.voice = voices.play(sound, this.mouth, { group: Group.Outside, level, delay: wait, take, vital: true });
    this.until = context.currentTime + wait + (this.voice?.length ?? 0) - RESUME;
  }

  effort(level: number, delay = 0): boolean {
    if (this.speaking && this.voice?.sound === 'heave') return false;

    this.say('heave', { level, delay, sudden: true });

    return true;
  }

  private turn(): number {
    if (this.speaking) {
      const left = this.until - this.graph.context.currentTime;

      return left < LINGER ? left : 0;
    }

    return this.lungs.sounding ? this.lungs.untilQuiet() - INTO : 0;
  }

  cry(sound: Cry, level: number, window: number): void {
    const { voices, context } = this.graph;
    const take = this.fitting(sound, window);
    this.lungs.shut(0);
    this.yield(HANDOVER / 2, 0);
    this.scream = voices.play(sound, this.mouth, { group: Group.Outside, level, take, vital: true });
    this.voice = this.scream;
    this.until = context.currentTime + (this.scream?.length ?? 0);
  }

  private fitting(sound: Cry, window: number): number {
    const { bank, random } = this.graph;
    let best = 0;
    let least = Infinity;

    for (let take = 0; take < bank.count(sound); take += 1) {
      const over = Math.max(0, bank.take(sound, 0, take).duration - window - SPENT);
      const ago = this.screamed.findIndex((one) => one.sound === sound && one.take === take);
      const cost = over + (STALE[ago] ?? 0) + random.next() * WHIM;
      if (cost >= least) continue;

      best = take;
      least = cost;
    }

    this.screamed = [{ sound, take: best }, ...this.screamed].slice(0, STALE.length);

    return best;
  }

  hush(): void {
    const now = this.graph.context.currentTime;
    if (!this.screaming || this.until - now < SPENT) return;

    this.yield(FAINT, 0);
    this.until = now + FAINT;
  }

  mock(level: number): boolean {
    if (!this.echo || this.echo.wait > 0) return false;

    const { sound, take } = this.echo;
    this.echo = null;
    this.mocked = 0;
    this.say(sound, { level, take });

    return true;
  }

  breathe(stride: number, cadence: number, depth: number, held: boolean, idle: boolean, range: number, dt: number): void {
    this.lungs.breathe(stride, cadence, depth, dt);
    this.overhear(dt);
    this.mocked += dt;

    if (held) {
      if (!this.speaking) this.lungs.shut();

      return;
    }

    if (idle && !this.speaking && this.mocked > MOCK_REST && range < MOCK_REACH && this.mock(1)) return;

    this.lungs.open(Math.max(0, this.until - this.graph.context.currentTime));
  }

  private overhear(dt: number): void {
    const { voices, random } = this.graph;
    const moan = voices.latest(Group.Rider, (sound) => sound in MOCKERY);

    if (moan && moan !== this.heard) {
      this.heard = moan;
      this.echo = { sound: MOCKERY[moan.sound] ?? moan.sound, take: moan.take, wait: moan.length + random.range(...MOCK_WAIT) };
    }

    if (!this.echo) return;

    this.echo.wait -= dt;
    if (this.echo.wait < -PATIENCE) this.echo = null;
  }

  private yield(seconds: number, after: number): void {
    if (this.voice) this.graph.voices.release(this.voice, seconds, after);

    this.voice = null;
    this.scream = null;
  }

  stop(seconds: number): void {
    this.lungs.stop(seconds);
    this.rumble.gain.gain.setTargetAtTime(0, this.graph.context.currentTime, seconds / 3);
    this.rumbling = 0;
    this.voice = null;
    this.scream = null;
    this.echo = null;
    this.until = 0;
  }

  close(): void {
    this.rumble.source.stop();
    this.rumble.source.disconnect();
    this.rumble.gain.disconnect();
    this.lungs.close();
  }
}
