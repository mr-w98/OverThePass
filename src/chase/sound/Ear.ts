const FAR = 0.34;

export class Ear {
  readonly input: GainNode;
  private readonly hollow: BiquadFilterNode;
  private readonly shell: BiquadFilterNode;
  private readonly near: GainNode[];
  private readonly far: GainNode[];
  private readonly nodes: AudioNode[];

  constructor(private readonly context: BaseAudioContext, out: AudioNode) {
    this.input = new GainNode(context);
    this.hollow = new BiquadFilterNode(context, { type: 'peaking', frequency: 320, Q: 1.6, gain: 3 });
    this.shell = new BiquadFilterNode(context, { type: 'peaking', frequency: 980, Q: 2.2, gain: 2.5 });
    const dull = new BiquadFilterNode(context, { type: 'lowpass', frequency: 1500, Q: 0.5 });
    const late = new DelayNode(context, { maxDelayTime: 0.01, delayTime: 0.00058 });
    const ears = new ChannelMergerNode(context, { numberOfInputs: 2 });
    this.near = [new GainNode(context), new GainNode(context, { gain: 0 })];
    this.far = [new GainNode(context, { gain: 0 }), new GainNode(context, { gain: FAR })];
    this.input.connect(this.hollow).connect(this.shell);
    this.shell.connect(dull).connect(late);

    for (let ear = 0; ear < 2; ear++) {
      this.shell.connect(this.near[ear]).connect(ears, 0, ear);
      late.connect(this.far[ear]).connect(ears, 0, ear);
    }

    ears.connect(out);
    this.nodes = [this.input, this.hollow, this.shell, dull, late, ears, ...this.near, ...this.far];
  }

  face(side: number): void {
    const left = side >= 0 ? 1 : 0;
    this.near[0].gain.value = left;
    this.near[1].gain.value = 1 - left;
    this.far[0].gain.value = (1 - left) * FAR;
    this.far[1].gain.value = left * FAR;
  }

  tighten(amount: number, seconds: number): void {
    const now = this.context.currentTime;
    this.hollow.gain.setTargetAtTime(3 + 6 * amount, now, seconds / 3);
    this.shell.gain.setTargetAtTime(2.5 + 5 * amount, now, seconds / 3);
    this.shell.frequency.setTargetAtTime(980 - 250 * amount, now, seconds / 3);
  }

  close(): void {
    for (const node of this.nodes) {
      node.disconnect();
    }
  }
}
