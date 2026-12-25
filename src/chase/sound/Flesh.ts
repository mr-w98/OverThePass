const THICK = 620;
const MADE_UP = 1.15;

export class Flesh {
  readonly input: GainNode;
  private readonly nodes: AudioNode[];

  constructor(context: BaseAudioContext, out: AudioNode) {
    this.input = new GainNode(context, { gain: MADE_UP });
    const wall = new BiquadFilterNode(context, { type: 'lowpass', frequency: THICK, Q: 0.5 });
    const depth = new BiquadFilterNode(context, { type: 'lowpass', frequency: THICK * 1.6, Q: 0.5 });
    this.input.connect(wall).connect(depth).connect(out);
    this.nodes = [this.input, wall, depth];
  }

  close(): void {
    for (const node of this.nodes) {
      node.disconnect();
    }
  }
}
