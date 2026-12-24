import { Control, Layer } from './controls';
import { Arrival, Drift, LayerBuffer, RATE, Random, Svf, TAU, Voices, clamp, easing, smooth } from './dsp';

const WET = 0.055;
const DRY = 0.03;
const MOUTH = 2.4;
const SHARE = [1, 0.58];
const SHADE = [1, 0.8];

class Wake {
  readonly body = new Svf(300, 0.8);
  readonly sheet = [new Svf(1800, 0.5), new Svf(1800, 0.5)];
  readonly plough = [new Svf(600, 0.6), new Svf(600, 0.6)];
  readonly veil = [0, 0];
  readonly lump: Drift;
  readonly ragged: Drift;
  inside = false;
  entering = false;
  top = 0;
  run = 0;
  contact = 0;
  away = 20;
  fresh = 1;
  hue: number;
  tone = 1;
  weight = 1;
  fall = 1;
  tear = 1;
  heft = 1;
  second = 0;
  secondWait = 0;
  pan = 0;
  thump = 0;
  burst = 0;
  mist = 0;
  drag = 0;
  bodyGain = 0;
  sheetGain = 0;
  ploughGain = 0;

  constructor(random: Random) {
    this.hue = random.next();
    this.lump = new Drift(random, 0.045);
    this.ragged = new Drift(random, 0.012);
  }

  get audible(): boolean {
    return this.burst > 0.0006 || this.thump > 0.0006 || this.drag > 0.0006 || this.sheetGain > 0.0002 || this.ploughGain > 0.0002;
  }
}

export class Water {
  private readonly wakes: Wake[];
  private readonly mist = [new Svf(5200, 0.6), new Svf(5200, 0.6)];
  private readonly spatter: Arrival;
  private readonly belly: Arrival;
  private mistGain = 0;
  private started = false;

  constructor(private readonly random: Random, private readonly voices: Voices) {
    this.wakes = [new Wake(random), new Wake(random)];
    this.spatter = new Arrival(random);
    this.belly = new Arrival(random);
  }

  private enter(wake: Wake): void {
    const random = this.random;
    wake.inside = true;
    wake.entering = true;
    wake.top = 0;
    wake.run = 0;
    wake.contact = 0;
    wake.fresh = 1 - 0.8 * Math.exp(-wake.away / 1.5);
    wake.hue = (wake.hue + random.range(0.28, 0.72)) % 1;
    wake.tone = 0.66 * Math.pow(2.4, wake.hue);
    wake.weight = random.range(0.55, 1.5);
    wake.fall = random.range(0.65, 1.5);
    wake.tear = random.range(0.35, 1.05);
    wake.heft = random.range(0.86, 1.12);
    wake.second = 0;
    wake.pan = random.bipolar() * 0.22;
  }

  private throwUp(wake: Wake, strike: number): void {
    const { random, voices } = this;
    const size = wake.top * strike * wake.fresh;
    const count = Math.min(9, Math.round(size * 7 + random.next()));
    wake.second = random.next() < 0.65 ? size * random.range(0.18, 0.75) : 0;
    wake.secondWait = random.range(0.02, 0.17);

    for (let i = 0; i < count; i++) {
      const delay = (0.015 + random.next() ** 1.5 * 0.2) * RATE;
      const pitch = random.range(320, 1250) * wake.tone * (1.25 - 0.4 * wake.top);
      voices.spawn(Layer.Splash, delay, pitch, random.range(0.004, 0.014), size * random.heavy() * 0.07, wake.pan + random.bipolar() * 0.6, 2.4, random.range(-5, 0));
    }
  }

  private step(wake: Wake, wheel: number, water: number, speed: number, seconds: number): void {
    const pace = speed / 14;
    const strike = (Math.pow(pace, 1.5) / (1 + 0.18 * pace * pace)) * SHARE[wheel];
    const wet = water > (wake.inside ? DRY : WET);

    if (!this.started) {
      wake.inside = wet;
      wake.top = water;
      wake.away = 0;
    } else if (wet && !wake.inside) {
      this.enter(wake);
    }

    if (!wet && wake.inside) {
      if (wake.entering) this.throwUp(wake, strike);

      wake.inside = false;
      wake.entering = false;
      wake.away = 0;
    }

    if (wake.inside) {
      wake.run += speed * seconds;
      wake.contact += seconds;
    } else {
      wake.away = Math.min(50, wake.away + speed * seconds);
    }

    const rise = wake.entering ? Math.max(0, water - wake.top) : 0;
    wake.top = wake.entering ? Math.max(wake.top, water) : wake.top;

    if (wake.entering && (wake.run > MOUTH || wake.contact > 0.32 || water < wake.top * 0.8)) {
      wake.entering = false;
      this.throwUp(wake, strike);
    }

    const slow = smooth(9, 3, speed);
    const quick = smooth(9, 28, speed);
    wake.secondWait -= seconds;
    const curtain = wake.secondWait < 0 ? wake.second * easing(seconds, 0.018) : 0;
    wake.second -= curtain;

    const energy = rise * strike * wake.fresh * wake.heft + curtain;
    const fall = (0.05 + 0.1 * wake.top) * wake.fall * (1 + 0.6 * slow + 0.3 * quick);
    wake.burst = Math.min(1.7, wake.burst * Math.exp(-seconds / fall) + energy);
    wake.thump = Math.min(1.7, wake.thump * Math.exp(-seconds / (0.03 + 0.03 * wake.top)) + energy * wake.top);
    wake.mist = Math.min(1.7, wake.mist * Math.exp(-seconds / ((0.12 + 0.28 * quick) * wake.fall)) + energy * (0.25 + 0.75 * quick) * (1 - 0.5 * wake.top));

    const depth = wake.inside ? water : 0;
    const settled = 0.6 + 0.4 * Math.exp(-wake.contact / 0.4);
    const target = depth * settled * Math.pow(pace, 1.25) * SHARE[wheel];
    wake.drag += (target - wake.drag) * easing(seconds, target > wake.drag ? 0.028 : 0.05);
  }

  private renderWake(wake: Wake, wheel: number, target: LayerBuffer, frames: number, whites: Float32Array[], speed: number, seconds: number): void {
    const lump = wake.lump.step(seconds, 0.4 + 0.5 * Math.min(1.6, speed / 14));
    const ragged = wake.ragged.step(seconds, 0.5 + 0.5 * Math.min(1.6, speed / 14));
    const shade = wake.tone * SHADE[wheel];
    const depth = clamp(wake.top, 0, 1);
    const spread = 0.8 + 0.45 * Math.min(1, wake.burst * 1.4);
    const tear = clamp(1 + (0.5 * lump + 0.4 * ragged) * wake.tear, 0.12, 2.1);
    const sheetTone = clamp((560 + 62 * speed) * shade * (1.4 - 0.72 * depth) * spread, 320, 5200);
    const veil = clamp(1 - Math.exp((-TAU * (1500 + 120 * speed) * shade * (1.5 - 0.8 * depth)) / RATE), 0.05, 0.9);
    const ploughTone = clamp((330 + 22 * speed) * Math.sqrt(shade) * (1.25 - 0.45 * depth) * (1 + 0.14 * lump), 180, 2400);
    wake.body.set((430 - 190 * depth) * Math.sqrt(shade), 0.75);

    const spreading = easing(seconds, 0.003 + 0.075 / (speed + 4));
    const settle = (gain: number, wanted: number): number => (wanted > gain ? gain + (wanted - gain) * spreading : wanted);
    const bodyWanted = settle(wake.bodyGain, wake.thump * wake.weight * 0.8);
    const sheetWanted = settle(wake.sheetGain, wake.burst * tear * 0.92);
    const ploughWanted = wake.drag * clamp(1 + 0.42 * lump + 0.24 * ragged, 0.2, 1.9) * 0.3;
    const bodyStep = (bodyWanted - wake.bodyGain) / frames;
    const sheetStep = (sheetWanted - wake.sheetGain) / frames;
    const ploughStep = (ploughWanted - wake.ploughGain) / frames;
    const low = whites[wheel === 0 ? 3 : 1];
    const { body } = wake;

    for (let ear = 0; ear < 2; ear++) {
      const sheet = wake.sheet[ear];
      const plough = wake.plough[ear];
      const white = whites[wheel * 2 + ear];
      const out = ear === 0 ? target.left : target.right;
      const lean = 1 + (ear === 0 ? -wake.pan : wake.pan);
      let bodyGain = wake.bodyGain;
      let sheetGain = wake.sheetGain;
      let ploughGain = wake.ploughGain;
      let mild = wake.veil[ear];
      sheet.set(sheetTone, 0.6);
      plough.set(ploughTone, 0.6);

      for (let i = 0; i < frames; i++) {
        bodyGain += bodyStep;
        sheetGain += sheetStep;
        ploughGain += ploughStep;
        mild += (white[i] - mild) * veil;
        sheet.tick(mild);
        plough.tick(mild);

        if (ear === 0) {
          body.tick(low[i]);
          target.right[i] += body.band * bodyGain;
          out[i] += body.band * bodyGain;
        }

        out[i] += (sheet.band * sheetGain + plough.band * ploughGain) * lean;
      }

      wake.veil[ear] = mild;
    }

    wake.bodyGain = bodyWanted;
    wake.sheetGain = sheetWanted;
    wake.ploughGain = ploughWanted;
  }

  private spray(c: Float32Array, target: LayerBuffer, frames: number, whites: Float32Array[], seconds: number, speed: number): void {
    const { random, voices } = this;
    const [front, rear] = this.wakes;
    const cloud = front.mist + rear.mist;
    const wanted = cloud * 0.07;
    const step = (wanted - this.mistGain) / frames;

    if (wanted > 0.0002 || this.mistGain > 0.0002) {
      target.active = true;

      for (let ear = 0; ear < 2; ear++) {
        const filter = this.mist[ear];
        const white = whites[3 - ear];
        const out = ear === 0 ? target.left : target.right;
        let gain = this.mistGain;
        filter.set(clamp(4300 * front.tone + 45 * speed, 2600, 8200), 0.55);

        for (let i = 0; i < frames; i++) {
          gain += step;
          filter.tick(white[i]);
          out[i] += filter.band * gain;
        }
      }
    }

    this.mistGain = wanted;
    this.spatter.add(cloud * (45 + 6 * speed) * seconds);

    while (this.spatter.take()) {
      const pitch = random.range(700, 3200) * front.tone;
      voices.spawn(Layer.Splash, random.next() * frames, pitch, random.range(0.002, 0.008), random.heavy() * 0.075, random.bipolar() * 0.9, 1, random.range(-6, 3));
    }

    this.belly.add(c[Control.Film] * c[Control.Tarmac] * smooth(7, 22, speed) * (10 + speed) * seconds);

    while (this.belly.take()) {
      voices.spawn(Layer.Splash, random.next() * frames, random.range(700, 1900), random.range(0.0015, 0.004), random.heavy() * 0.04, random.bipolar() * 0.5, 1.4);
    }
  }

  render(c: Float32Array, layers: LayerBuffer[], frames: number, whites: Float32Array[]): void {
    const seconds = frames / RATE;
    const speed = c[Control.Mode] > 0 ? 0 : c[Control.Speed];
    const target = layers[Layer.Splash];

    for (let wheel = 0; wheel < 2; wheel++) {
      const wake = this.wakes[wheel];
      this.step(wake, wheel, Math.pow(c[wheel === 0 ? Control.WaterFront : Control.WaterRear], 0.84), speed, seconds);

      if (!wake.audible) continue;

      target.active = true;
      this.renderWake(wake, wheel, target, frames, whites, speed, seconds);
    }

    this.started = true;
    this.spray(c, target, frames, whites, seconds, speed);
  }
}
