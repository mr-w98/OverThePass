const SHELL = [
  [330, 1.3, 2],
  [860, 1.6, 2.2],
  [1850, 1.8, 1.6],
] as const;
const TAPS = [
  [0.0011, 0.16, -0.3],
  [0.0019, -0.12, 0.35],
  [0.0031, 0.1, -0.45],
] as const;
const CHIN = 2.5;

export class Helmet {
  readonly input: GainNode;
  readonly outside: GainNode;
  private readonly inside: GainNode;
  private readonly open: GainNode;
  private readonly shut: GainNode;
  private readonly muffle: BiquadFilterNode;
  private readonly nodes: AudioNode[];
  private lifted = false;

  constructor(private readonly context: BaseAudioContext, out: AudioNode, room: AudioNode) {
    this.input = new GainNode(context);
    this.inside = new GainNode(context, { gain: Math.SQRT1_2 });
    this.open = new GainNode(context, { gain: 0 });
    this.outside = new GainNode(context, { gain: 0 });
    const floor = new BiquadFilterNode(context, { type: 'highpass', frequency: 120, Q: 0.6 });
    const chin = new BiquadFilterNode(context, { type: 'lowshelf', frequency: 230, gain: CHIN });
    const lining = new BiquadFilterNode(context, { type: 'highshelf', frequency: 5200, gain: -6 });
    const shell = SHELL.map(([frequency, Q, gain]) => new BiquadFilterNode(context, { type: 'peaking', frequency, Q, gain }));
    this.input.connect(floor).connect(chin);
    let last: AudioNode = chin;

    for (const filter of shell) {
      last = last.connect(filter);
    }

    last.connect(lining).connect(this.inside).connect(out);
    this.shut = new GainNode(context, { gain: 0 });
    this.muffle = new BiquadFilterNode(context, { type: 'lowpass', frequency: 2400, Q: 0.6 });
    lining.connect(this.muffle).connect(this.shut).connect(out);
    this.nodes = [this.input, this.inside, this.open, this.outside, this.shut, this.muffle, floor, chin, lining, ...shell];

    for (const [seconds, gain, pan] of TAPS) {
      const tap = new DelayNode(context, { maxDelayTime: 0.01, delayTime: seconds });
      const level = new GainNode(context, { gain });
      const place = new StereoPannerNode(context, { pan });
      lining.connect(tap).connect(level).connect(place).connect(this.inside);
      this.nodes.push(tap, level, place);
    }

    const thin = new BiquadFilterNode(context, { type: 'lowshelf', frequency: 260, gain: -5 });
    this.input.connect(thin).connect(this.open).connect(out);
    this.open.connect(this.outside).connect(room);
    this.nodes.push(thin);
  }

  choke(depth: number, seconds: number): void {
    const now = this.context.currentTime;
    this.input.gain.setTargetAtTime(1 - depth, now, 0.006);
    this.input.gain.setTargetAtTime(1, now + seconds, 0.05);
  }

  enclose(depth: number, seconds: number): void {
    const now = this.context.currentTime;
    this.inside.gain.setTargetAtTime(Math.SQRT1_2 * (1 - depth), now, seconds / 3);
    this.shut.gain.setTargetAtTime(Math.SQRT1_2 * depth, now, seconds / 3);
    this.muffle.frequency.setTargetAtTime(2400 - 1300 * depth, now, seconds / 3);
  }

  lift(seconds: number): void {
    if (this.lifted) return;

    const now = this.context.currentTime;
    this.lifted = true;
    this.inside.gain.setTargetAtTime(0, now, seconds / 3);
    this.open.gain.setTargetAtTime(0.8, now, seconds / 3);
    this.outside.gain.setTargetAtTime(0.25, now, seconds / 3);
  }

  wear(): void {
    const now = this.context.currentTime;
    this.lifted = false;

    for (const [node, value] of [[this.inside, Math.SQRT1_2], [this.open, 0], [this.outside, 0], [this.shut, 0], [this.input, 1]] as const) {
      node.gain.cancelScheduledValues(now);
      node.gain.setValueAtTime(value, now);
    }
  }

  close(): void {
    for (const node of this.nodes) {
      node.disconnect();
    }
  }
}
