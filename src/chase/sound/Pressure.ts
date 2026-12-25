import { clamp, damp, lerp, saturate, smoothstep } from '../../core/math';
import { dread } from '../dread';
import { type HuntState, Phase, Reel } from '../hunt/types';
import type { SoundGraph } from './SoundGraph';
import { type Bed, Group } from './Voices';

const AHEAD = 0.11;
const RESTING = 1.35;
const PANICKED = 3.05;
const LOCK = 0.16;
const BREAKS_LOOSE = 1.24;
const REST_STRIDE = 0.68;
const TENSE = 0.5;
const SETTLED = 0.6;
const DYING = 0.22;
const CLENCHES = [3.4, 7.5] as const;

export class Pressure {
  private readonly gate: GainNode;
  private readonly chest: GainNode;
  private readonly under: Bed;
  private rate = RESTING;
  private lub = 0;
  private shock = 0;
  private beating = false;
  private grip = 0;
  private calmFor = SETTLED;
  private open = false;
  private gone = false;

  constructor(private readonly graph: SoundGraph) {
    const { context, middle, voices } = graph;
    this.gate = new GainNode(context, { gain: 0 });
    this.chest = new GainNode(context);
    this.gate.connect(middle);
    this.chest.connect(middle);
    this.under = voices.bed('under', this.gate);
  }

  private get now(): number {
    return this.graph.context.currentTime;
  }

  reset(): void {
    this.rate = RESTING;
    this.lub = 0;
    this.shock = 0;
    this.beating = false;
    this.grip = 0;
    this.calmFor = SETTLED;
    this.open = false;
    this.gone = false;
    const { now } = this;

    for (const [{ gain }, value] of [[this.gate, 0], [this.under.gain, 0], [this.chest, 1]] as const) {
      gain.cancelScheduledValues(now);
      gain.setValueAtTime(value, now);
    }
  }

  vanish(seconds: number): void {
    if (this.gone) return;

    const { gate, chest, graph, now } = this;
    this.gone = true;

    for (const { gain } of [gate, chest]) {
      gain.cancelScheduledValues(now);
      gain.setTargetAtTime(0, now, seconds / 4);
    }

    graph.shade.move('press', 0, 0.2);
    graph.shade.move('rev', 0, 0.1);
  }

  update(hunt: Readonly<HuntState>, dt: number): void {
    if (this.gone) return;

    const awake = hunt.phase !== Phase.Dormant;
    const poised = hunt.phase === Phase.Winding || hunt.phase === Phase.Striking;
    const falling = hunt.reel === Reel.Tumble;
    const seized = hunt.phase === Phase.Gripping;
    this.calmFor = seized || falling || poised ? SETTLED : this.calmFor + dt;
    const settled = this.calmFor >= SETTLED;
    this.shock = Math.max(damp(this.shock, 0, 1 / 5.5, dt), dread.level);
    this.swing(awake && settled && !falling, poised);
    this.under.gain.gain.setTargetAtTime(this.under.level * smoothstep(0.05, 0.85, dread.level), this.now, 0.12);
    this.throb(hunt, awake && settled, dt);
    this.clench(awake && settled && !falling, dt);
    this.colour(hunt, falling);
  }

  private swing(open: boolean, sudden: boolean): void {
    if (this.open === open) return;

    const { gate, now } = this;
    this.open = open;
    gate.gain.cancelScheduledValues(now);
    gate.gain.setTargetAtTime(open ? 1 : 0, now, open ? 0.45 : sudden ? 0.12 : 0.3);
  }

  duck(depth: number, seconds: number): void {
    if (!this.open) return;

    const { gate, now } = this;
    gate.gain.setTargetAtTime(1 - depth, now, 0.02);
    gate.gain.setTargetAtTime(1, now + seconds, 0.3);
  }

  private throb(hunt: Readonly<HuntState>, beating: boolean, dt: number): void {
    const { voices, random } = this.graph;
    const { now, shock } = this;
    const { cadence, stride } = hunt;
    const wanted = lerp(RESTING, PANICKED, shock ** 0.8);
    this.rate += (wanted - this.rate) * (1 - Math.exp(-dt / (wanted > this.rate ? 1.5 : 4.2)));

    if (!beating) {
      if (this.beating) voices.silence(Group.Heart, DYING);

      this.beating = false;

      return;
    }

    if (!this.beating) this.lub = now + random.range(0.05, 0.2);

    this.beating = true;
    if (now + AHEAD < this.lub) return;

    const at = Math.max(now, this.lub);
    const strength = lerp(0.12, 1, smoothstep(0.08, 0.85, shock));
    const options = { group: Group.Heart, vital: true, rate: random.range(0.95, 1.05) };
    const gap = clamp(0.36 / this.rate + 0.05, 0.15, 0.3);
    voices.play('lub', this.chest, { ...options, level: strength * random.range(0.86, 1.06), delay: at - now });
    voices.play('dub', this.chest, { ...options, level: strength * random.range(0.78, 1), delay: at - now + gap * random.range(0.95, 1.06) });
    let next = 1 / this.rate;
    const pull = cadence > 0 && this.rate < cadence * BREAKS_LOOSE ? LOCK * smoothstep(0.35, 0.75, dread.near) * smoothstep(0.62, 0.8, this.rate / cadence) : 0;

    if (pull > 0) {
      const period = 1 / cadence;
      const phase = (stride + (at - now + next) * cadence) % 1;
      const slip = ((REST_STRIDE - phase + 1.5) % 1) - 0.5;
      next += clamp(slip, -pull, pull) * period;
    }

    this.lub = at + next * random.range(0.97, 1.03);
  }

  private clench(riding: boolean, dt: number): void {
    const { voices, random } = this.graph;
    if (!riding || dread.level < TENSE) return;

    this.grip -= dt;
    if (this.grip > 0) return;

    this.grip = random.range(...CLENCHES);
    voices.play('clench', this.chest, { group: Group.Heart, level: lerp(0.6, 1, dread.level) * random.range(0.8, 1), rate: random.range(0.94, 1.04) });
  }

  private colour(hunt: Readonly<HuntState>, falling: boolean): void {
    const { shade } = this.graph;
    const { level, hush } = dread;
    shade.move('press', falling ? 0 : saturate(0.8 * smoothstep(0.1, 0.9, level) + 0.3 * hush), falling ? 0.35 : 0.6);
    shade.move('rev', 0.22 * smoothstep(0.1, 0.5, hunt.pull), 0.4);
  }

  close(): void {
    this.under.source.stop();

    for (const node of [this.under.source, this.under.gain, this.gate, this.chest]) {
      node.disconnect();
    }
  }
}
