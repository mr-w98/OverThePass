import { Control, Layer } from './controls';
import { Drift, LayerBuffer, RATE, Random, Svf, Voices, clamp, easing, smooth } from './dsp';

type Mode = readonly [frequency: number, decay: number, gain: number];

const FRAME: readonly Mode[] = [
  [148, 0.085, 0.8],
  [236, 0.07, 0.9],
  [409, 0.1, 0.75],
  [655, 0.082, 0.7],
  [1013, 0.07, 0.6],
  [1587, 0.052, 0.5],
  [2360, 0.043, 0.4],
  [3480, 0.03, 0.3],
  [5150, 0.02, 0.2],
];

const RAIL: readonly Mode[] = [
  [186, 0.16, 0.6],
  [334, 0.27, 0.8],
  [893, 0.32, 0.6],
  [1741, 0.24, 0.5],
  [2873, 0.17, 0.35],
  [4290, 0.11, 0.25],
];

const WOOD: readonly Mode[] = [
  [128, 0.03, 0.9],
  [214, 0.03, 1],
  [372, 0.024, 0.8],
  [618, 0.018, 0.6],
  [1040, 0.012, 0.4],
];

const BODY: readonly Mode[] = [
  [54, 0.062, 1],
  [87, 0.05, 0.9],
  [141, 0.034, 0.55],
  [233, 0.02, 0.3],
];

const PLASTIC: readonly Mode[] = [
  [540, 0.014, 0.7],
  [980, 0.011, 0.8],
  [1760, 0.009, 0.6],
  [3050, 0.006, 0.45],
];

export class Grinder {
  private readonly modes: Svf[];
  private readonly grit = new Svf(3100, 0.6);
  private readonly bulk = new Svf(260, 0.8);
  private readonly brush = new Svf(900, 0.6);
  private readonly drift: Drift;
  private readonly rattle: Drift;
  private gap = 0;
  private level = 0;
  private snapWait = 0;

  constructor(private readonly random: Random, private readonly voices: Voices, private readonly layer: Layer, private readonly scale: number) {
    this.modes = [new Svf(610 * scale, 18), new Svf(1490 * scale, 26), new Svf(2720 * scale, 30), new Svf(4350 * scale, 24)];
    this.drift = new Drift(random, 0.07);
    this.rattle = new Drift(random, 0.02);
  }

  private snapTwigs(soft: number, seconds: number, pan: number): void {
    this.snapWait -= seconds;

    if (this.snapWait > 0) return;

    const random = this.random;
    this.snapWait = random.wait(0.028);
    const size = this.level * soft * random.heavy() * 0.22;
    this.voices.spawn(this.layer, 0, random.range(900, 3400), random.range(0.0015, 0.005), size, pan + random.bipolar() * 0.3, 1.5);
    this.voices.spawn(this.layer, 0, random.range(300, 620), random.range(0.004, 0.009), size * 0.7, pan, 0.6);
  }

  render(target: LayerBuffer, frames: number, white: Float32Array, wanted: number, hardness: number, speed: number, pan: number): void {
    const seconds = frames / RATE;
    this.level += (wanted - this.level) * easing(seconds, wanted > this.level ? 0.008 : 0.05);

    if (this.level < 0.002) return;

    const random = this.random;
    const drift = this.drift.step(seconds);
    const rattle = this.rattle.step(seconds);
    const pace = clamp(speed / 14, 0.08, 2);
    const metal = smooth(0.3, 0.8, hardness);
    const rail = smooth(0.9, 0.99, hardness);
    const soft = 1 - smooth(0.12, 0.5, hardness);
    const wood = 1 - Math.max(metal, soft);
    const tune = this.scale * (1 - 0.22 * rail) * (0.93 + 0.12 * Math.min(1.4, pace)) * (1 + drift * 0.03);
    const focus = 1 + rail * 0.9;
    this.modes[0].set(610 * tune, 16 * focus);
    this.modes[1].set(1490 * tune * (1 + rattle * 0.01), 24 * focus);
    this.modes[2].set(2720 * tune * (1 - drift * 0.018), 28 * focus);
    this.modes[3].set(4350 * tune, 20 * focus);
    this.bulk.set(190 + 110 * metal + 60 * pace, 0.8);
    this.brush.set(480 * wood + 2300 * soft + 700 * metal + 420 * pace * soft, 0.65);

    if (soft > 0.2) this.snapTwigs(soft, seconds, pan);

    const [first, second, third, fourth] = this.modes;
    const swell = this.level * clamp(1 + drift * 0.34 + rattle * 0.42, 0.08, 2) * Math.pow(pace, 0.45);
    const mean = RATE / (180 + 1100 * pace);
    const ring = swell * (metal + wood * 0.12) * 1.9 * Math.sqrt(focus);
    const grind = swell * (0.04 + 0.2 * metal);
    const rumble = swell * (0.1 + 0.36 * metal + 0.75 * wood) * (1 - 0.35 * rail);
    const sweep = swell * (0.24 * soft + 0.55 * wood + 0.1 * metal);
    const left = Math.cos((clamp(pan, -1, 1) + 1) * Math.PI * 0.25) * 1.2;
    const right = Math.sin((clamp(pan, -1, 1) + 1) * Math.PI * 0.25) * 1.2;
    target.active = true;

    for (let i = 0; i < frames; i++) {
      this.gap -= 1;
      let bite = 0;

      if (this.gap <= 0) {
        this.gap = random.wait(mean);
        bite = random.heavy() * random.sign() * 6;
      }

      const noise = white[i];
      const push = noise * 0.4 + bite;
      first.tick(push);
      second.tick(push);
      third.tick(push);
      fourth.tick(push);
      this.grit.tick(noise * 0.7 + bite * 0.5);
      this.bulk.tick(noise + bite * 0.6);
      this.brush.tick(noise + bite * 0.25);
      const value = (first.band * 0.62 + second.band * 0.72 + third.band * 0.6 + fourth.band * 0.36) * ring + this.grit.band * grind + this.bulk.band * rumble + this.brush.band * sweep;
      const shaped = Math.tanh(value * 1.1) * 0.6;
      target.left[i] += shaped * left;
      target.right[i] += shaped * right;
    }
  }
}

export class Impacts {
  private readonly hold = [0, 0];
  private readonly peak = [0, 0];
  private readonly previousImpact = [0, 0];
  private readonly usual = [0, 0];
  private previousGear = -1;
  private previousLoad = 0;
  private lashHold = 0;
  private scrapePrevious = 0;
  private scrapeHold = 0;
  private crashPrevious = 0;
  private crashHold = 0;
  private modePrevious = -1;
  private glassPrevious = -1;
  private plasticPrevious = -1;
  private rattleWait = 0;
  private readonly grinder: Grinder;
  private readonly wreck: Grinder;
  private readonly cloth = new Svf(820, 0.6);
  private readonly clothLow = new Svf(210, 0.8);
  private readonly clothDrift: Drift;
  private clothLevel = 0;

  constructor(private readonly random: Random, private readonly voices: Voices) {
    this.grinder = new Grinder(random, voices, Layer.Scrape, 1);
    this.wreck = new Grinder(random, voices, Layer.Crash, 0.86);
    this.clothDrift = new Drift(random, 0.03);
  }

  private strike(layer: Layer, modes: readonly Mode[], force: number, pan: number, delay = 0, stretch = 1): void {
    const { random, voices } = this;
    const bright = clamp(0.25 + force * 0.8, 0.2, 1.15);

    for (let i = 0; i < modes.length; i++) {
      const [frequency, decay, gain] = modes[i];
      const height = i / modes.length;
      const amplitude = force * gain * Math.pow(bright, height * 2.4) * random.range(0.55, 1.2) * 0.3;
      voices.spawn(layer, delay + random.next() * 14, frequency * random.range(0.93, 1.07), decay * stretch * random.range(0.75, 1.2), amplitude, pan + random.bipolar() * 0.12, 0.22);
    }
  }

  private dust(layer: Layer, force: number, frequency: number, decay: number, pan: number, delay = 0): void {
    this.voices.spawn(layer, delay, frequency, decay, force * 0.16, pan, 3.2);
  }

  snap(strength: number, hardness: number, pan: number): void {
    const { random, voices } = this;
    const force = clamp(strength, 0.15, 1.2) * 0.7;
    const splits = 4 + Math.floor(random.next() * 4);
    this.strike(Layer.Scrape, WOOD, force * 1.25, pan);
    this.strike(Layer.Scrape, BODY, force * 0.7, pan * 0.4);

    for (let i = 0; i < splits; i++) {
      const delay = random.next() ** 1.6 * 0.075 * RATE;
      const size = force * random.range(0.35, 1);
      voices.spawn(Layer.Scrape, delay, random.range(1100, 2900), random.range(0.002, 0.005), size * 0.24, pan, 1.6);
      voices.spawn(Layer.Scrape, delay, random.range(420, 900), random.range(0.006, 0.014), size * 0.2, pan, 0.6);
    }

    if (hardness > 0.7) this.strike(Layer.Scrape, RAIL, force * 0.5, pan, 0, 0.6);

    for (let i = 0; i < 6; i++) {
      const delay = (0.18 + random.next() * 0.75) * RATE;
      voices.spawn(Layer.Scrape, delay, random.range(260, 1300), random.range(0.006, 0.018), force * random.heavy() * 0.09, pan + random.bipolar() * 0.5, 0.5);
    }
  }

  private shatter(force: number, pan: number): void {
    const { random, voices } = this;
    this.dust(Layer.Crash, force, 4200, 0.012, pan);

    for (let i = 0; i < 26; i++) {
      const first = i < 15;
      const delay = (first ? random.next() ** 2 * 0.06 : 0.12 + random.next() ** 1.4 * 0.6) * RATE;
      const pitch = random.range(2600, 8800);
      voices.spawn(Layer.Crash, delay, pitch, random.range(0.008, 0.05), force * random.heavy() * (first ? 0.12 : 0.06), pan + random.bipolar() * 0.45);
    }
  }

  private stepWheels(c: Float32Array, seconds: number): void {
    const { random, voices } = this;
    const worn = c[Control.Damage];
    const earth = 0.1 + 0.4 * c[Control.Soil];
    const calming = Math.exp(-seconds / 0.9);

    for (let wheel = 0; wheel < 2; wheel++) {
      const impact = c[wheel === 0 ? Control.ImpactFront : Control.ImpactRear];
      const rise = impact - this.previousImpact[wheel];
      this.previousImpact[wheel] += (impact - this.previousImpact[wheel]) * (rise > 0 ? easing(seconds, 0.02) : 1);
      this.hold[wheel] = Math.max(0, this.hold[wheel] - seconds);
      this.usual[wheel] *= calming;

      const stronger = impact > this.peak[wheel] * 1.5 + 0.1;
      if (rise <= 0.05 || (this.hold[wheel] > 0 && !stronger)) continue;

      const stands = smooth(1.05, 2.4, impact / (this.usual[wheel] + 0.06));
      const force = clamp(impact, 0.05, 1) ** 1.5 * 0.68 * (0.3 + 0.7 * stands) * random.range(0.82, 1.12);
      this.peak[wheel] = impact;
      this.hold[wheel] = 0.07 + 0.16 * smooth(0.04, 0.3, this.usual[wheel]) * random.range(0.6, 1.4);
      this.usual[wheel] += (impact - this.usual[wheel]) * 0.3;
      const deep = (wheel === 0 ? 72 : 60) * random.range(0.86, 1.2);
      const body = (wheel === 0 ? 166 : 136) * random.range(0.86, 1.18);
      voices.spawn(Layer.Knock, 0, deep, 0.046 * random.range(0.65, 1.15), force * 0.62 * (0.3 + 0.7 * stands), 0, earth, -7);
      voices.spawn(Layer.Knock, 0, body, 0.02 * random.range(0.7, 1.2), force * 0.3 * (0.55 + 0.45 * stands), wheel === 0 ? -0.08 : 0.08, 0.4 + earth);
      voices.spawn(Layer.Knock, 60, random.range(1250, 1700), 0.009, force * 0.05, random.bipolar() * 0.5, 0.8);
      voices.spawn(Layer.Knock, 110, random.range(2300, 3100), 0.006, force * 0.032, random.bipolar() * 0.5, 0.8);

      if (worn > 0.08) {
        for (let i = 0; i < 3; i++) {
          voices.spawn(Layer.Knock, (0.01 + random.next() * 0.09) * RATE, random.range(700, 2600), random.range(0.008, 0.02), force * worn * 0.16, random.bipolar() * 0.6, 0.3);
        }
      }
    }
  }

  private stepDrivetrain(c: Float32Array, seconds: number): void {
    const { random, voices } = this;
    const engaged = Math.round(c[Control.Gear]);

    if (engaged !== this.previousGear && this.previousGear >= 0 && c[Control.Mode] === 0) {
      const down = engaged < this.previousGear;
      const strain = 0.62 + 0.5 * Math.min(1, Math.abs(c[Control.Load])) + 0.18 * (1 - smooth(3, 16, c[Control.Speed]));
      const heavy = (this.previousGear === 0 ? 1.25 : engaged === 0 ? 0.65 : strain) * random.range(0.8, 1.12);
      const size = random.range(0.9, 1.12) * (down ? 0.92 : 1.04);
      const pan = 0.05 + random.bipolar() * 0.03;
      voices.spawn(Layer.Knock, 0, 164 * size, random.range(0.014, 0.022), 0.2 * heavy, pan, 0.6, -4);
      voices.spawn(Layer.Knock, random.range(12, 60), 415 * size * random.range(0.92, 1.1), random.range(0.009, 0.015), 0.14 * heavy, pan, 0.8);
      voices.spawn(Layer.Knock, random.range(20, 90), random.range(880, 1350), random.range(0.005, 0.01), 0.07 * heavy, pan, 0.9);
      voices.spawn(Layer.Knock, random.range(30, 130), random.range(1900, 2900), random.range(0.002, 0.005), 0.04 * heavy, pan, 1.2);
    }

    this.previousGear = engaged;
    this.lashHold = Math.max(0, this.lashHold - seconds);
    const load = c[Control.Load];

    if (engaged > 0 && c[Control.Speed] > 1.5 && this.lashHold === 0 && load * this.previousLoad < 0 && Math.abs(load) > 0.04) {
      this.lashHold = 0.28;
      const size = 0.05 + 0.05 * (1 - smooth(4, 16, c[Control.Speed]));
      voices.spawn(Layer.Knock, 0, 118, 0.016, size, 0.08, 0.4);
      voices.spawn(Layer.Knock, 30, 690, 0.008, size * 0.55, 0.08, 0.6);
    }

    if (Math.abs(load) > 0.02) this.previousLoad = load;
  }

  private stepRattle(c: Float32Array, seconds: number): void {
    const loose = clamp(c[Control.Damage] * 0.7 + c[Control.Wobble] * 0.9, 0, 1.2);
    const active = loose * smooth(0.5, 8, c[Control.Speed]);
    this.rattleWait -= seconds;

    if (active < 0.05 || this.rattleWait > 0) return;

    const { random, voices } = this;
    this.rattleWait = random.wait(0.16 / active);
    const pan = random.bipolar() * 0.5;
    const size = active * random.heavy() * 0.055;
    voices.spawn(Layer.Knock, 0, random.range(620, 1100), random.range(0.006, 0.014), size, pan, 0.4);
    voices.spawn(Layer.Knock, 0, random.range(1900, 3300), random.range(0.004, 0.01), size * 0.6, pan, 0.3);
  }

  private stepContact(c: Float32Array, seconds: number): void {
    const impulse = c[Control.ScrapeImpulse];
    const rise = impulse - this.scrapePrevious;
    this.scrapePrevious += (impulse - this.scrapePrevious) * (rise > 0 ? 1 : easing(seconds, 0.05));
    this.scrapeHold = Math.max(0, this.scrapeHold - seconds);

    if (c[Control.Mode] !== 0 || rise < 0.03 || (this.scrapeHold > 0 && rise < 0.3)) return;

    const force = clamp(impulse, 0.05, 1.4);
    const hardness = c[Control.ScrapeHardness];
    const pan = c[Control.ScrapePan];
    this.scrapeHold = 0.06;
    this.strike(Layer.Scrape, BODY, force * 0.9, pan * 0.5);

    const metal = smooth(0.35, 0.85, hardness);
    this.strike(Layer.Scrape, WOOD, force * 0.8 * (1 - metal), pan);
    this.dust(Layer.Scrape, force * (1 - metal), 700, 0.016, pan);

    if (metal > 0.02) {
      this.strike(Layer.Scrape, hardness > 0.95 ? RAIL : FRAME, force * 0.85 * metal, pan);
      this.dust(Layer.Scrape, force * metal, 2100, 0.008, pan);
    }
  }

  private stepCrash(c: Float32Array, seconds: number): void {
    const { random } = this;
    const mode = c[Control.Mode];
    const near = 1 / (1 + c[Control.BikeDistance] * 0.16);
    const pan = c[Control.BikePan];

    if (mode > 0 && this.modePrevious === 0) {
      const force = 0.3 + 0.34 * c[Control.CrashSeverity];
      this.strike(Layer.Crash, FRAME, force * 1.25, 0);
      this.strike(Layer.Crash, BODY, force * 1.2, 0);
      this.dust(Layer.Crash, force * 1.3, 1500, 0.02, 0);
      this.dust(Layer.Crash, force, 380, 0.034, 0);
      this.strike(Layer.Crash, PLASTIC, force * 0.8, random.bipolar() * 0.4, 0.012 * RATE);
    }

    this.modePrevious = mode;
    const impact = c[Control.CrashImpact];
    const rise = impact - this.crashPrevious;
    this.crashPrevious += (impact - this.crashPrevious) * (rise > 0 ? 1 : easing(seconds, 0.06));
    this.crashHold = Math.max(0, this.crashHold - seconds);

    if (mode === 0 || rise < 0.05 || (this.crashHold > 0 && rise < 0.35)) return;

    const force = clamp(impact, 0.06, 1.3) * 0.72;
    this.crashHold = 0.055;

    if (random.next() < 0.68) {
      this.strike(Layer.Crash, random.next() < 0.3 ? RAIL : FRAME, force * near * (0.3 + 0.75 * c[Control.ScrapeHardness]), pan, random.next() * 200, 0.9);
      this.dust(Layer.Crash, force * near, random.range(900, 2400), 0.012, pan);
      if (random.next() < 0.5) this.strike(Layer.Crash, PLASTIC, force * near * 0.6, pan, random.next() * 0.03 * RATE);
    }

    if (random.next() < 0.6) {
      this.strike(Layer.Crash, BODY, force * 1.1, random.bipolar() * 0.3, random.next() * 0.02 * RATE);
      this.dust(Layer.Crash, force, 330, 0.02, 0, 60);
      this.voices.spawn(Layer.Crash, 40, 312, 0.014, force * 0.18, random.bipolar() * 0.6, 0.3);
      this.voices.spawn(Layer.Crash, 40, 776, 0.008, force * 0.13, random.bipolar() * 0.6, 0.4);
    }
  }

  private stepBreakage(c: Float32Array): void {
    const glass = c[Control.Glass];
    const plastic = c[Control.Plastic];
    const pan = c[Control.Mode] > 0 ? c[Control.BikePan] : 0;
    const near = c[Control.Mode] > 0 ? 1 / (1 + c[Control.BikeDistance] * 0.12) : 1;

    if (this.glassPrevious >= 0 && glass - this.glassPrevious > 0.08) this.shatter(clamp(0.4 + (glass - this.glassPrevious) * 0.7, 0, 1) * near, pan);
    if (this.plasticPrevious >= 0 && plastic - this.plasticPrevious > 0.2) this.strike(Layer.Crash, PLASTIC, 0.85 * near, pan);

    this.glassPrevious = glass;
    this.plasticPrevious = plastic;
  }

  private settle(c: Float32Array): void {
    this.modePrevious = c[Control.Mode];
    this.scrapePrevious = c[Control.ScrapeImpulse];
    this.crashPrevious = c[Control.CrashImpact];
    this.previousImpact[0] = c[Control.ImpactFront];
    this.previousImpact[1] = c[Control.ImpactRear];
  }

  render(c: Float32Array, layers: LayerBuffer[], frames: number, whites: Float32Array[]): void {
    const seconds = frames / RATE;
    const riding = c[Control.Mode] === 0;

    if (this.modePrevious < 0) this.settle(c);


    if (riding) this.stepWheels(c, seconds);
    this.stepDrivetrain(c, seconds);
    if (riding) this.stepRattle(c, seconds);
    this.stepBreakage(c);
    this.stepContact(c, seconds);
    this.stepCrash(c, seconds);

    const near = 1 / (1 + c[Control.BikeDistance] * 0.16);
    this.grinder.render(layers[Layer.Scrape], frames, whites[0], riding ? c[Control.Scrape] : 0, c[Control.ScrapeHardness], c[Control.ScrapeSpeed], c[Control.ScrapePan]);
    this.wreck.render(layers[Layer.Crash], frames, whites[1], riding ? 0 : c[Control.BikeScrape] * near, 0.92 * c[Control.ScrapeHardness], 4 + 12 * c[Control.BikeScrape], c[Control.BikePan]);

    const wanted = riding ? 0 : c[Control.RiderScrape];
    this.clothLevel += (wanted - this.clothLevel) * easing(seconds, wanted > this.clothLevel ? 0.02 : 0.08);

    if (this.clothLevel > 0.004) {
      const layer = layers[Layer.Crash];
      const rough = this.clothLevel * clamp(1 + this.clothDrift.step(seconds) * 0.55, 0.15, 2);
      const white = whites[2];
      const other = whites[3];
      layer.active = true;
      this.cloth.set(560 + 620 * this.clothLevel, 0.6);

      for (let i = 0; i < frames; i++) {
        this.cloth.tick(white[i]);
        this.clothLow.tick(other[i]);
        const value = (this.cloth.band * 0.34 + this.clothLow.band * 0.42) * rough;
        layer.left[i] += value;
        layer.right[i] += value * 0.92 + this.cloth.band * 0.03 * rough;
      }
    }
  }
}
