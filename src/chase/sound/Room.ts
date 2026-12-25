import { Random } from '../../core/math';

const TAIL = 0.62;
const ROOF_TAIL = 0.3;
const ROOF_SLAPS = [[0.0072, 0.62], [0.0118, -0.44], [0.0171, 0.4], [0.0246, 0.3], [0.0333, -0.22], [0.0471, 0.17]] as const;

const makeWoods = (rate: number): AudioBuffer => {
  const length = Math.round(TAIL * rate);
  const buffer = new AudioBuffer({ length, numberOfChannels: 2, sampleRate: rate });
  const random = new Random(4127);

  for (let ear = 0; ear < 2; ear++) {
    const out = buffer.getChannelData(ear);
    let dull = 0;

    for (let i = Math.round((0.009 + ear * 0.0017) * rate); i < length; i++) {
      const age = i / length;
      const sparse = random.next() < 0.12 + 0.88 * Math.min(1, age * 5) ? random.next() * 2 - 1 : 0;
      dull += (sparse - dull) * (0.62 - 0.44 * age);
      out[i] = dull * Math.exp(-6.4 * age) * (1 - age);
    }
  }

  return buffer;
};

const makeRoof = (rate: number): AudioBuffer => {
  const length = Math.round(ROOF_TAIL * rate);
  const buffer = new AudioBuffer({ length, numberOfChannels: 2, sampleRate: rate });
  const random = new Random(977);

  for (let ear = 0; ear < 2; ear++) {
    const out = buffer.getChannelData(ear);

    ROOF_SLAPS.forEach(([at, size], i) => {
      out[Math.round((at + ear * 0.0006 * (i % 2 ? 1 : -1)) * rate)] += size;
    });

    for (let i = Math.round(0.012 * rate); i < length; i++) {
      const age = i / length;
      out[i] += (random.next() * 2 - 1) * 0.16 * Math.exp(-7 * age) * (1 - age);
    }
  }

  return buffer;
};

let woodsShape: AudioBuffer | null = null;
let roofShape: AudioBuffer | null = null;

export class Room {
  readonly input: GainNode;
  private readonly woods: GainNode;
  private readonly roof: GainNode;
  private readonly cliffs: GainNode[];
  private readonly slaps: DelayNode[];
  private readonly nodes: AudioNode[];

  constructor(private readonly context: BaseAudioContext, out: AudioNode) {
    woodsShape ??= makeWoods(context.sampleRate);
    this.input = new GainNode(context);
    this.woods = new GainNode(context, { gain: 0.3 });
    const scatter = new ConvolverNode(context, { buffer: woodsShape });
    const dull = new BiquadFilterNode(context, { type: 'lowpass', frequency: 1900, Q: 0.5 });
    this.input.connect(scatter).connect(this.woods).connect(out);
    this.input.connect(dull);
    roofShape ??= makeRoof(context.sampleRate);
    this.roof = new GainNode(context, { gain: 0 });
    const boards = new ConvolverNode(context, { buffer: roofShape, disableNormalization: true });
    this.input.connect(boards).connect(this.roof).connect(out);
    this.nodes = [this.input, this.woods, scatter, dull, boards, this.roof];
    this.cliffs = [];
    this.slaps = [];

    for (const side of [-1, 1]) {
      const slap = new DelayNode(context, { maxDelayTime: 0.3, delayTime: side < 0 ? 0.074 : 0.091 });
      const cliff = new GainNode(context, { gain: 0 });
      const place = new StereoPannerNode(context, { pan: side * 0.85 });
      dull.connect(slap).connect(cliff).connect(place).connect(out);
      this.slaps.push(slap);
      this.cliffs.push(cliff);
      this.nodes.push(slap, cliff, place);
    }
  }

  update(left: number, right: number, canopy: number, shelter: number): void {
    const now = this.context.currentTime;
    this.woods.gain.setTargetAtTime((0.16 + 0.54 * canopy) * (1 - 0.8 * shelter), now, 0.3);
    this.roof.gain.setTargetAtTime(0.85 * shelter, now, 0.2);
    this.cliffs[0].gain.setTargetAtTime(left * 1.1, now, 0.3);
    this.cliffs[1].gain.setTargetAtTime(right * 1.1, now, 0.3);
    this.slaps[0].delayTime.setTargetAtTime(0.096 - 0.044 * left, now, 0.8);
    this.slaps[1].delayTime.setTargetAtTime(0.112 - 0.05 * right, now, 0.8);
  }

  close(): void {
    for (const node of this.nodes) {
      node.disconnect();
    }
  }
}
