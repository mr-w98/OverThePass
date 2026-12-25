import { lerp } from '../../core/math';
import { Attack, BikePiece, type Blow, Struck } from '../hunt/types';
import type { Sound } from './clips';
import type { SoundGraph } from './SoundGraph';
import { Group } from './Voices';

const PIECES: Readonly<Record<BikePiece, readonly (readonly [Sound, number, number, number])[]>> = {
  [BikePiece.None]: [['shell', 1, 1, 0]],
  [BikePiece.MirrorLeft]: [['shell', 0.7, 1, 0], ['glass', 1, 1, 0.012]],
  [BikePiece.MirrorRight]: [['shell', 0.7, 1.04, 0], ['glass', 1, 0.97, 0.012]],
  [BikePiece.LeverLeft]: [['lever', 1, 1, 0]],
  [BikePiece.LeverRight]: [['lever', 1, 0.95, 0]],
  [BikePiece.Gauge]: [['shell', 0.9, 0.85, 0], ['glass', 0.55, 1.25, 0.02]],
  [BikePiece.Tail]: [['shell', 1.1, 0.8, 0], ['thock', 0.8, 0.8, 0]],
};

export const FINGERTIP = 0.2;

export class BlowVoice {
  private readonly place: StereoPannerNode;

  constructor(private readonly graph: SoundGraph) {
    this.place = new StereoPannerNode(graph.context);
    this.place.connect(graph.bus);
  }

  strike(blow: Readonly<Blow>): void {
    const { voices, random, shade, skull } = this.graph;
    const { struck, power, side, attack, piece } = blow;
    const options = { group: Group.Blow, vital: true, rate: random.range(0.96, 1.04) };
    this.place.pan.value = -side * (struck === Struck.Body ? 0.35 : 0.6);

    if (struck === Struck.Graze && power < FINGERTIP) {
      shade.pulse('still', 0.4, 0.16);
      voices.play('finger', this.place, { ...options, level: 1.1 });
      voices.play('graze', this.place, { ...options, level: 0.32, rate: 0.8, delay: 0.03 });

      return;
    }

    if (struck === Struck.Graze) {
      voices.play('graze', this.place, { ...options, level: lerp(0.8, 1.15, power) });

      return;
    }

    shade.pulse('part', struck === Struck.Body ? 0.7 : 0.45, struck === Struck.Body ? 0.2 : 0.12);

    if (struck === Struck.Body) {
      shade.pulse('still', 0.35, 0.09);
      voices.play('body', this.place, { ...options, level: lerp(0.75, 1.1, power) });
      if (attack === Attack.Swipe) voices.play('palm', this.place, { ...options, level: lerp(0.7, 1, power) });
      voices.play('thock', skull, { ...options, level: 0.45 * power, delay: 0.018 });
      if (attack === Attack.Throw) voices.play('lever', this.place, { ...options, level: 0.45, rate: 0.72 });

      return;
    }

    for (const [sound, level, rate, delay] of PIECES[piece]) {
      voices.play(sound, this.place, { ...options, level: level * lerp(0.75, 1.1, power), rate: rate * options.rate, delay });
    }
  }

  close(): void {
    this.place.disconnect();
  }
}
