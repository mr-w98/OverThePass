import { Control, Layer } from './controls';
import { Drift, LayerBuffer, Pink, RATE, Random, Svf, clamp, easing, smooth } from './dsp';

const FAINT = 1e-7;

class Slope {
  readonly pink = new Pink();
  readonly moan = new Svf(170, 0.8);
  readonly sigh = new Svf(620, 0.6);
  readonly rustle = new Svf(3300, 0.55);
  readonly tick = new Svf(5400, 1.2);
  readonly wave: Drift;
  readonly shiver: Drift;
  gust = 0;
  sighGain = 0;
  rustleGain = 0;
  gap = 0;

  constructor(random: Random) {
    this.wave = new Drift(random, 0.42);
    this.shiver = new Drift(random, 0.055);
  }
}

export class Meadow {
  private readonly slopes: Slope[];
  private started = false;

  constructor(private readonly random: Random) {
    this.slopes = [new Slope(random), new Slope(random)];
  }

  render(c: Float32Array, layers: LayerBuffer[], frames: number, whites: Float32Array[]): void {
    const dusk = c[Control.Dusk];

    if (dusk < 0.004) return;

    const random = this.random;
    const seconds = frames / RATE;
    const target = layers[Layer.Meadow];
    const near = 1 - 0.55 * smooth(4, 18, c[Control.Speed]);
    const side = clamp(c[Control.AirLeft] / 4, -1, 1);
    target.active = true;

    for (let ear = 0; ear < 2; ear++) {
      const slope = this.slopes[ear];
      const windward = ear === 0 ? side : -side;
      const lead = 0.5 + 0.5 * windward;
      const coming = c[Control.Gust] + (c[Control.GustLead] - c[Control.Gust]) * lead;
      slope.gust = this.started ? slope.gust + (coming - slope.gust) * easing(seconds, coming > slope.gust ? 0.22 : 0.5) : coming;

      const wave = slope.wave.step(seconds, 0.7 + slope.gust);
      const shiver = slope.shiver.step(seconds, 0.6 + slope.gust);
      const swell = dusk * Math.pow(0.1 + 0.9 * slope.gust, 1.15) * clamp(1 + wave * 0.34, 0.3, 1.7) * (1 + 0.22 * windward);
      const sigh = swell * 0.2;
      const rustle = swell * near * clamp(1 + shiver * (0.3 + 0.35 * slope.gust), 0.15, 2) * 0.17;
      const ticking = swell * near * 0.42;
      const mean = RATE / Math.max(1, near * dusk * (14 + 330 * slope.gust * slope.gust));
      const sighStep = (sigh - slope.sighGain) / frames;
      const rustleStep = (rustle - slope.rustleGain) / frames;
      let { gap, sighGain, rustleGain } = slope;
      const white = whites[ear];
      const other = whites[2 + ear];
      const out = ear === 0 ? target.left : target.right;
      slope.moan.set(120 + 90 * slope.gust, 0.8);
      slope.sigh.set(430 + 420 * slope.gust + 70 * wave, 0.6);
      slope.rustle.set(2500 + 1500 * slope.gust + 260 * shiver, 0.55);

      for (let i = 0; i < frames; i++) {
        gap -= 1;
        let hit = 0;

        if (gap <= 0) {
          gap = random.wait(mean);
          hit = random.heavy() * random.sign();
        }

        const air = slope.pink.next(white[i]);
        sighGain += sighStep;
        rustleGain += rustleStep;
        slope.moan.tick(air);
        slope.sigh.tick(air);
        slope.rustle.tick(other[i]);
        slope.tick.tick(hit + air * FAINT);
        out[i] += (slope.sigh.band + slope.moan.band * 0.4) * sighGain + slope.rustle.band * rustleGain + slope.tick.band * ticking;
      }

      slope.gap = gap;
      slope.sighGain = sigh;
      slope.rustleGain = rustle;
    }

    this.started = true;
  }
}
