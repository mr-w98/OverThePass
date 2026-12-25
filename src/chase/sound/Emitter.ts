import { Vector3 } from 'three';
import { clamp, damp } from '../../core/math';
import type { Room } from './Room';

const TURN = 16;
const LEAP = 7;
const FOLLOW = 0.045;
const SHADOW = 4.5;
const OPEN_EAR = 1.5;
const EAR_HEIGHT = 1.45;
const SOUND_SPEED = 343;
const WET_ROAD = 0.55;

export interface EmitterShape {
  shadow?: number;
  height?: number;
  floor?: number;
}

export class Emitter {
  readonly input: GainNode;
  readonly local = new Vector3(0, 0, 1);
  private readonly rumble: BiquadFilterNode;
  private readonly shade: BiquadFilterNode;
  private readonly helmet: BiquadFilterNode;
  private readonly direct: GainNode;
  private readonly panner: PannerNode;
  private readonly bounce: GainNode;
  private readonly road: DelayNode;
  private readonly sheen: BiquadFilterNode;
  private readonly wet: GainNode;
  private readonly heading = new Vector3(0, 0, 1);
  private readonly sent = new Vector3();
  private readonly shadow: number;
  private readonly height: number;
  private settled = false;

  constructor(private readonly context: BaseAudioContext, out: AudioNode, room: Room, { shadow = 1, height = 0, floor = 20 }: EmitterShape = {}) {
    this.shadow = shadow;
    this.height = height;
    this.input = new GainNode(context);
    this.rumble = new BiquadFilterNode(context, { type: 'highpass', frequency: floor, Q: 0.6 });
    this.shade = new BiquadFilterNode(context, { type: 'lowpass', frequency: 12000, Q: 0.4 });
    this.helmet = new BiquadFilterNode(context, { type: 'highshelf', frequency: 2700, gain: 0 });
    this.direct = new GainNode(context, { gain: 0 });
    this.bounce = new GainNode(context, { gain: 0 });
    this.road = new DelayNode(context, { maxDelayTime: 0.02, delayTime: 0.003 });
    this.sheen = new BiquadFilterNode(context, { type: 'lowpass', frequency: 2600, Q: 0.4 });
    this.panner = new PannerNode(context, { panningModel: 'HRTF', distanceModel: 'linear', rolloffFactor: 0, positionX: 0, positionY: 0, positionZ: 1 });
    this.input.connect(this.rumble).connect(this.shade).connect(this.helmet).connect(this.direct).connect(this.panner).connect(out);
    this.shade.connect(this.bounce).connect(room.input);

    this.wet = new GainNode(context, { gain: WET_ROAD });
    if (height > 0) this.direct.connect(this.road).connect(this.sheen).connect(this.wet).connect(this.panner);
  }

  aim(local: Vector3, dt: number): void {
    const { heading, panner, sent } = this;
    if (local.distanceToSquared(this.local) > LEAP * LEAP) this.settled = false;
    this.local.copy(local);

    const size = Math.max(0.001, local.length());
    const pace = this.settled ? TURN : 1e6;
    heading.x = damp(heading.x, local.x / size, pace, dt);
    heading.y = damp(heading.y, local.y / size, pace, dt);
    heading.z = damp(heading.z, local.z / size, pace, dt);
    this.settled ||= dt > 0;
    if (this.height > 0) this.road.delayTime.setTargetAtTime(clamp((2 * this.height * EAR_HEIGHT) / (Math.max(size, 1.5) * SOUND_SPEED), 0.0001, 0.018), this.context.currentTime, FOLLOW * 2);
    if (heading.distanceToSquared(sent) < 0.0001) return;

    sent.copy(heading);
    panner.positionX.value = heading.x;
    panner.positionY.value = heading.y;
    panner.positionZ.value = heading.z;
    this.helmet.gain.setTargetAtTime(heading.z * -(heading.z > 0 ? SHADOW : OPEN_EAR) * this.shadow, this.context.currentTime, FOLLOW);
  }

  set(level: number, cutoff: number, echo: number, follow = FOLLOW): void {
    const now = this.context.currentTime;
    this.direct.gain.setTargetAtTime(level, now, follow);
    this.shade.frequency.setTargetAtTime(clamp(cutoff, 350, 18000), now, follow);
    this.bounce.gain.setTargetAtTime(level * echo, now, follow);
  }

  forget(): void {
    this.settled = false;
  }

  close(): void {
    for (const node of [this.input, this.rumble, this.shade, this.helmet, this.direct, this.panner, this.bounce, this.road, this.sheen, this.wet]) {
      node.disconnect();
    }
  }
}
