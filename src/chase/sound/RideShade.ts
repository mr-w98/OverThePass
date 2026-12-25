import { GUEST_PARAMS, type GuestParam } from '../../audio/worklet/controls';

const STEP = 0.004;
const SHALLOW = 0.24;

export class RideShade {
  private readonly sent: Record<GuestParam, number> = { part: 0, smother: 0, still: 0, veilLeft: 0, veilRight: 0, bare: 0, press: 0, rev: 0, away: 0 };

  private readonly busy: Partial<Record<GuestParam, number>> = {};
  private deepest = SHALLOW;

  constructor(private readonly context: BaseAudioContext, private readonly mixer: AudioWorkletNode) {
    this.clear();
  }

  allow(depth = SHALLOW): void {
    this.deepest = depth;
  }

  private limit(name: GuestParam, value: number): number {
    return name === 'still' ? Math.min(value, this.deepest) : value;
  }

  pulse(name: GuestParam, wanted: number, hold: number, rise = 0.012): void {
    const value = this.limit(name, wanted);
    const { currentTime } = this.context;
    const param = this.mixer.parameters.get(name);
    this.busy[name] = currentTime + hold;
    this.sent[name] = value;
    param?.setTargetAtTime(value, currentTime, rise);
  }

  glide(name: GuestParam, first: number, last: number, seconds: number): void {
    const from = this.limit(name, first);
    const to = this.limit(name, last);
    const { currentTime } = this.context;
    const param = this.mixer.parameters.get(name);
    this.busy[name] = currentTime + seconds;
    this.sent[name] = to;
    param?.cancelScheduledValues(currentTime);
    param?.setValueAtTime(from, currentTime);
    param?.linearRampToValueAtTime(to, currentTime + seconds);
  }

  free(name: GuestParam, seconds: number): void {
    const { currentTime } = this.context;
    const param = this.mixer.parameters.get(name);
    this.busy[name] = 0;
    this.sent[name] = 0;
    param?.cancelScheduledValues(currentTime);
    param?.setTargetAtTime(0, currentTime, seconds / 3);
  }

  move(name: GuestParam, wanted: number, seconds: number): void {
    const value = this.limit(name, wanted);
    if (this.context.currentTime < (this.busy[name] ?? 0)) return;
    if (Math.abs(this.sent[name] - value) < STEP) return;

    this.sent[name] = value;
    this.mixer.parameters.get(name)?.setTargetAtTime(value, this.context.currentTime, seconds / 3);
  }

  clear(): void {
    this.allow();
    const now = this.context.currentTime;

    for (const name of GUEST_PARAMS) {
      const param = this.mixer.parameters.get(name);
      param?.cancelScheduledValues(now);
      param?.setValueAtTime(0, now);
      this.sent[name] = 0;
      this.busy[name] = 0;
    }
  }
}
