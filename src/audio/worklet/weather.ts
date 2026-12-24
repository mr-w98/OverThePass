import { Clip, type ClipData, Control, Layer } from './controls';
import { Arrival, Drift, LayerBuffer, MAX_FRAMES, Pink, RATE, Random, Svf, Voices, clamp, easing, smooth } from './dsp';

class Pour {
  private gap = 0;

  constructor(private readonly random: Random) {}

  fill(out: Float32Array, frames: number, perSecond: number, level: number): boolean {
    out.fill(0, 0, frames);

    if (perSecond < 0.5) return false;

    const mean = RATE / perSecond;
    this.gap = Math.min(this.gap, mean * 8);

    while (this.gap < frames) {
      out[Math.floor(this.gap)] += this.random.heavy() * this.random.sign() * level;
      this.gap += this.random.wait(mean);
    }

    this.gap -= frames;

    return true;
  }
}

class Ear {
  readonly bedPink = new Pink();
  readonly bedLow = new Svf(3400, 0.55);
  readonly bedFloor = new Svf(230, 0.7);
  readonly sizzle = new Svf(5600, 0.7);
  readonly patter: Pour;
  readonly patterA = new Svf(1550, 1.3);
  readonly patterB = new Svf(3700, 1.1);
  readonly slow: Drift;
  readonly sheet: Drift;

  readonly taps: Pour;
  readonly shell = new Svf(430, 1);
  readonly liner = new Svf(940, 0.8);
  readonly visor = new Svf(2600, 0.8);
  readonly cloth: Pour;
  readonly weave = new Svf(560, 0.5);

  readonly leaves: Pour;
  readonly leafA = new Svf(780, 1.4);
  readonly leafB = new Svf(1900, 1.1);
  readonly leafPink = new Pink();
  readonly leafBand = new Svf(1500, 0.55);
  readonly rustle = new Svf(2900, 0.7);

  readonly drum: Pour;
  readonly roofA = new Svf(340, 0.75);
  readonly roofB = new Svf(790, 0.85);
  readonly roofC = new Svf(1650, 0.9);
  readonly roofD = new Svf(3300, 0.9);
  readonly roofPink = new Pink();
  readonly roofBand = new Svf(880, 0.5);
  readonly fringe: Pour;
  readonly fringeA = new Svf(1500, 0.8);
  readonly fringeB = new Svf(3900, 0.8);

  readonly windPink = new Pink();
  readonly windDeep = new Svf(80, 0.7);
  readonly windBody = new Svf(230, 0.8);
  readonly windShell = new Svf(410, 2.2);
  readonly windRush = new Svf(1300, 0.6);
  readonly windEdge = new Svf(2100, 14);
  readonly flutter: Drift;
  readonly buffet: Drift;
  readonly swirl: Drift;
  windGain = 0;
  rushGain = 0;

  constructor(random: Random) {
    this.patter = new Pour(random);
    this.taps = new Pour(random);
    this.cloth = new Pour(random);
    this.leaves = new Pour(random);
    this.drum = new Pour(random);
    this.fringe = new Pour(random);
    this.slow = new Drift(random, 2.4);
    this.sheet = new Drift(random, 0.24);
    this.flutter = new Drift(random, 0.016);
    this.buffet = new Drift(random, 0.085);
    this.swirl = new Drift(random, 0.6);
  }
}

class Player {
  private position = -1;
  private end = 0;
  private rate = 1;
  private left = 0;
  private right = 0;
  private soft = 1;
  private state = 0;
  private state2 = 0;

  get busy(): boolean {
    return this.position >= 0;
  }

  play(clip: ClipData, from: number, to: number, rate: number, gain: number, pan: number, soft: number): void {
    this.position = from;
    this.end = Math.min(to, clip.data.length - 2);
    this.rate = (rate * clip.rate) / RATE;
    this.left = Math.cos((pan + 1) * Math.PI * 0.25) * gain * 1.2;
    this.right = Math.sin((pan + 1) * Math.PI * 0.25) * gain * 1.2;
    this.soft = soft;
    this.state = 0;
    this.state2 = 0;
  }

  render(clip: ClipData, target: LayerBuffer, frames: number, level: number): void {
    const data = clip.data;
    target.active = true;

    for (let i = 0; i < frames; i++) {
      if (this.position >= this.end) {
        this.position = -1;

        return;
      }

      const whole = Math.floor(this.position);
      const part = this.position - whole;
      const raw = data[whole] + (data[whole + 1] - data[whole]) * part;
      this.state += (raw - this.state) * this.soft;
      this.state2 += (this.state - this.state2) * this.soft;
      target.left[i] += this.state2 * this.left * level;
      target.right[i] += this.state2 * this.right * level;
      this.position += this.rate;
    }
  }
}

class Brook {
  private readonly at = [0, 0];
  private readonly fade = [0, 0.5];

  render(clip: ClipData, target: LayerBuffer, frames: number, gain: number, pan: number, random: Random): void {
    const data = clip.data;
    const span = data.length - 4;
    const grain = 1.7 * clip.rate;
    const step = clip.rate / RATE;
    const left = Math.cos((pan + 1) * Math.PI * 0.25) * gain;
    const right = Math.sin((pan + 1) * Math.PI * 0.25) * gain;
    target.active = true;

    for (let i = 0; i < frames; i++) {
      let value = 0;

      for (let g = 0; g < 2; g++) {
        const whole = Math.floor(this.at[g]);
        const part = this.at[g] - whole;
        const window = Math.sin(Math.PI * this.fade[g]);
        value += (data[whole] + (data[whole + 1] - data[whole]) * part) * window;
        this.at[g] += step;
        this.fade[g] += step / grain;

        if (this.fade[g] >= 1) {
          this.fade[g] -= 1;
          this.at[g] = random.next() * Math.max(1, span - grain - 4);
        }
      }

      target.left[i] += value * left;
      target.right[i] += value * right;
    }
  }
}

export class WeatherBed {
  private readonly ears: Ear[];
  private readonly thunder = new Player();
  private readonly echo = new Player();
  private readonly raven = new Player();
  private readonly brook = new Brook();
  private thunderClip: ClipData | null = null;
  private thunderWait: number;
  private ravenWait: number;
  private ravenLeft = 0;
  private ravenPan = 0;
  private ravenGain = 0;
  private readonly pour = new Float32Array(MAX_FRAMES);
  private readonly shellHits: Arrival;
  private readonly visorHits: Arrival;
  private readonly jacketHits: Arrival;
  private readonly bubbles: Arrival;
  private readonly leafDrops: Arrival;
  private readonly tankDrops: Arrival;
  private dripWait: number;
  private soaked = 0;

  constructor(private readonly random: Random, private readonly voices: Voices, private readonly clips: ReadonlyMap<Clip, ClipData>) {
    this.ears = [new Ear(random), new Ear(random)];
    this.thunderWait = random.range(30, 80);
    this.ravenWait = random.range(18, 45);
    this.shellHits = new Arrival(random);
    this.visorHits = new Arrival(random);
    this.jacketHits = new Arrival(random);
    this.bubbles = new Arrival(random);
    this.leafDrops = new Arrival(random);
    this.tankDrops = new Arrival(random);
    this.dripWait = random.range(0.4, 1.6);
  }

  private at(frames: number): number {
    return this.random.next() * frames;
  }

  private spawnDrops(c: Float32Array, frames: number, seconds: number, flux: number): void {
    const { random, voices } = this;
    const speed = c[Control.Speed];
    const rain = c[Control.Rain];
    const canopy = c[Control.Canopy];
    const shelter = c[Control.Shelter];
    const outdoors = (1 - shelter) * (1 - shelter);
    const force = clamp(0.62 + flux * 0.021, 0.6, 1.45);
    const open = outdoors * (1 - canopy * 0.4);

    this.shellHits.add(Math.pow(rain, 0.6) * open * (4.5 + flux * 0.26) * seconds);

    while (this.shellHits.take()) {
      this.tapShell(Math.min(0.85, random.heavy() * (0.8 + canopy * 0.3)) * force, this.at(frames), random.bipolar() * 0.5);
    }

    this.visorHits.add(rain * open * (2.5 + flux * 0.5) * smooth(1, 9, flux) * seconds);

    while (this.visorHits.take()) {
      const size = random.heavy() * force;
      voices.spawn(Layer.Helmet, this.at(frames), random.range(1500, 3700), random.range(0.0007, 0.0018), size * 0.036, random.bipolar() * 0.3, 2.6);
    }

    this.jacketHits.add(rain * open * 5.5 * (1 - 0.55 * smooth(14, 30, speed)) * seconds);

    while (this.jacketHits.take()) {
      const size = random.heavy() * force;
      voices.spawn(Layer.Drips, this.at(frames), random.range(230, 560), random.range(0.0025, 0.0055), size * 0.05, random.bipolar() * 0.4, 2.3);
    }

    this.bubbles.add(rain * outdoors * c[Control.Film] * (1 - 0.85 * smooth(3, 13, speed)) * 9 * seconds);

    while (this.bubbles.take()) {
      voices.spawn(Layer.Rain, this.at(frames), random.range(800, 2900), random.range(0.002, 0.006), random.heavy() * 0.034, random.bipolar() * 0.8, 1.5, random.range(-4, 4));
    }

    this.leafDrops.add(canopy * smooth(0.02, 0.2, rain + c[Control.Film]) * (0.35 + rain) * outdoors * 11 * seconds);

    while (this.leafDrops.take()) {
      const size = random.heavy() * force;
      const pan = random.bipolar() * 0.8;
      const start = this.at(frames);
      const bough = random.next();
      voices.spawn(Layer.Foliage, start, 260 + 620 * bough, random.range(0.004, 0.01), size * random.range(0.05, 0.1), pan, 1.6);
      voices.spawn(Layer.Foliage, start, random.range(1050, 2800), random.range(0.0014, 0.0034), size * random.range(0.025, 0.06), pan, 2.2);
    }

    const still = 1 - smooth(1.5, 9, speed);
    this.tankDrops.add(still * rain * outdoors * 2.4 * seconds);

    while (this.tankDrops.take()) {
      this.tapTank(Math.min(1.1, random.heavy()), this.at(frames), random.bipolar() * 0.3);
    }

    const falling = rain * outdoors;
    this.soaked += (Math.max(falling, shelter * rain * 0.45) - this.soaked) * easing(seconds, falling > this.soaked ? 3 : 9);
    this.dripWait -= seconds * (shelter * (0.2 + 0.8 * this.soaked) + 0.35 * still * smooth(0.1, 0.4, c[Control.Film]));
    if (this.dripWait > 0) return;

    this.dripWait = 0.18 + random.wait(1.15);

    if (random.next() < 0.3 * still) {
      this.tapTank(random.range(0.3, 0.7), this.at(frames), random.bipolar() * 0.3);
    } else {
      this.dripEaves(shelter * random.heavy() * random.range(0.35, 1), this.at(frames), random.range(-0.75, -0.05));
    }
  }

  private tapShell(size: number, start: number, pan: number): void {
    const { random, voices } = this;
    const place = 390 * Math.pow(2, random.bipolar() * 0.8);
    voices.spawn(Layer.Helmet, start, place, random.range(0.0022, 0.0048), size * random.range(0.05, 0.095), pan, 1.3);
    voices.spawn(Layer.Helmet, start, place * random.range(1.8, 3.3), random.range(0.0013, 0.003), size * random.range(0.015, 0.05), pan, 1.8);
    if (size > 0.45) voices.spawn(Layer.Helmet, start, random.range(2300, 4400), random.range(0.0006, 0.0014), size * 0.045, pan, 2.8);
  }

  private dripEaves(size: number, start: number, pan: number): void {
    const { random, voices } = this;
    const crumbs = Math.floor(random.next() * 3.4);
    voices.spawn(Layer.Roof, start, random.range(520, 1700), random.range(0.0018, 0.0042), size * 0.12, pan, 2.4);
    voices.spawn(Layer.Roof, start, random.range(2300, 4600), random.range(0.0009, 0.0022), size * 0.05, pan, 2.4);

    for (let i = 0; i < crumbs; i++) {
      voices.spawn(Layer.Roof, start + random.range(0.012, 0.07) * RATE, random.range(1100, 3600), random.range(0.0008, 0.002), size * random.range(0.015, 0.045), pan + random.bipolar() * 0.15, 2);
    }
  }

  private tapTank(size: number, start: number, pan: number): void {
    const { random, voices } = this;

    const skin = 205 * Math.pow(2, random.bipolar() * 0.55);
    voices.spawn(Layer.Drips, start, skin, random.range(0.005, 0.011), size * random.range(0.05, 0.1), pan, 1.1);
    voices.spawn(Layer.Drips, start, skin * random.range(2.1, 3), random.range(0.004, 0.009), size * random.range(0.03, 0.08), pan, 0.8);
    voices.spawn(Layer.Drips, start, skin * random.range(4.3, 7.4), random.range(0.002, 0.006), size * random.range(0.015, 0.05), pan, 1);
    voices.spawn(Layer.Drips, start, random.range(2600, 5000), random.range(0.0006, 0.0014), size * 0.03, pan, 2.6);
  }

  private stepNature(c: Float32Array, layers: LayerBuffer[], frames: number, seconds: number): void {
    const random = this.random;
    const wild = 1 - c[Control.Dusk];
    const outdoors = (1 - 0.75 * c[Control.Shelter]) * wild;

    if (!this.thunder.busy && !this.echo.busy) {
      if (c[Control.Storm] > 0.42 && wild > 0.5) this.thunderWait -= seconds * smooth(0.42, 0.85, c[Control.Storm]);

      if (this.thunderWait <= 0) {
        const pick = [Clip.ThunderNear, Clip.ThunderFar, Clip.ThunderLong][Math.floor(random.next() * 3)];
        this.thunderClip = this.clips.get(pick) ?? null;
        this.thunderWait = random.range(38, 120);

        if (this.thunderClip) {
          const distance = random.next();
          const pan = random.bipolar() * 0.6;
          const pitch = random.range(0.8, 1.06);
          const gain = 0.95 - 0.55 * distance;
          const soft = 0.24 - 0.19 * distance;
          this.thunder.play(this.thunderClip, 0, Infinity, pitch, gain, pan, soft);
          this.echo.play(this.thunderClip, 0, Infinity, pitch * 0.985, gain * 0.55, -pan * 0.8, soft * 0.6);
        }
      }
    }

    if (this.thunderClip) {
      if (this.thunder.busy) this.thunder.render(this.thunderClip, layers[Layer.Thunder], frames, outdoors);
      if (this.echo.busy) this.echo.render(this.thunderClip, layers[Layer.Thunder], frames, outdoors);
    }

    const raven = this.clips.get(Clip.Raven);
    const calm = smooth(0.55, 0.2, c[Control.Rain]) * smooth(0.6, 0.3, c[Control.Storm]) * (0.4 + 0.6 * smooth(20, 6, c[Control.Speed])) * outdoors;

    if (raven && !this.raven.busy) {
      if (this.ravenLeft > 0) {
        this.ravenWait -= seconds;

        if (this.ravenWait <= 0) {
          const call = Math.floor(random.next() * (raven.marks.length / 2));
          this.raven.play(raven, raven.marks[call * 2], raven.marks[call * 2 + 1], random.range(0.95, 1.04), this.ravenGain, this.ravenPan, 0.42);
          this.ravenLeft--;
          this.ravenWait = this.ravenLeft > 0 ? random.range(0.5, 1.15) : random.range(35, 110);
        }
      } else if (calm > 0.12) {
        this.ravenWait -= seconds * (1 + c[Control.Clearing]);

        if (this.ravenWait <= 0) {
          this.ravenLeft = 2 + Math.floor(random.next() * 3);
          this.ravenPan = random.bipolar() * 0.9;
          this.ravenGain = random.range(0.3, 1);
          this.ravenWait = 0;
        }
      }
    }

    if (raven && this.raven.busy) this.raven.render(raven, layers[Layer.Nature], frames, calm * 0.3);

    const stream = this.clips.get(Clip.Stream);
    const flow = c[Control.Stream] * outdoors;
    if (stream && flow > 0.004) this.brook.render(stream, layers[Layer.Nature], frames, flow * 0.5, c[Control.StreamPan], random);
  }

  private drum(ear: Ear, index: number, layers: LayerBuffer[], frames: number, falling: number, flux: number, speed: number, swell: number): void {
    if (falling < 0.004) return;

    const { pour } = this;
    const force = clamp(0.62 + flux * 0.021, 0.6, 1.45) * Math.max(0.4, swell);
    const share = 0.36;

    if (ear.taps.fill(pour, frames, Math.pow(falling, 1.15) * (90 + flux * 24), 1.02 * force)) {
      const helmet = layers[Layer.Helmet];
      const near = index === 0 ? helmet.left : helmet.right;
      const far = index === 0 ? helmet.right : helmet.left;
      const glass = 0.08 + 0.15 * smooth(9, 28, flux);
      helmet.active = true;

      for (let i = 0; i < frames; i++) {
        ear.shell.tick(pour[i]);
        ear.liner.tick(pour[i]);
        ear.visor.tick(pour[i]);
        const value = ear.shell.band * 1.75 + ear.liner.band * 0.95 + ear.visor.band * glass;
        near[i] += value;
        far[i] += value * share;
      }
    }

    if (ear.cloth.fill(pour, frames, falling * (60 + flux * 7) * (1 - 0.55 * smooth(14, 30, speed)), 0.88 * force)) {
      const drips = layers[Layer.Drips];
      const near = index === 0 ? drips.left : drips.right;
      const far = index === 0 ? drips.right : drips.left;
      drips.active = true;

      for (let i = 0; i < frames; i++) {
        ear.weave.tick(pour[i]);
        const value = ear.weave.band + ear.weave.low * 0.3;
        near[i] += value;
        far[i] += value * share;
      }
    }
  }

  render(c: Float32Array, layers: LayerBuffer[], frames: number, whites: Float32Array[]): void {
    const seconds = frames / RATE;
    const speed = c[Control.Speed];
    const rain = c[Control.Rain];
    const canopy = c[Control.Canopy];
    const shelter = c[Control.Shelter];
    const outdoors = 1 - shelter;
    const forward = c[Control.AirForward];
    const side = c[Control.AirLeft];
    const airflow = Math.hypot(forward, side);
    const flux = Math.hypot(8.5, airflow);

    this.spawnDrops(c, frames, seconds, flux);
    this.stepNature(c, layers, frames, seconds);

    const yaw = Math.atan2(side, Math.max(2, forward)) - c[Control.HeadYaw];
    const turn = clamp(Math.sin(yaw) * smooth(1, 7, airflow), -1, 1);
    const tuck = c[Control.Tuck];
    const gust = c[Control.Gust];
    const facing = airflow * (1 - 0.65 * shelter) * (1 - 0.1 * tuck);
    const pace = facing / 14;
    const windLevel = (0.42 * Math.pow(pace, 2.1)) / (1 + 0.27 * pace * pace + 0.03 * Math.pow(pace, 3.5));
    const deepLevel = windLevel * (1 - 0.48 * tuck);
    const effort = c[Control.Mode] > 0 ? 0 : clamp(0.6 * c[Control.Throttle] + 0.4 * Math.max(0, c[Control.Load]), 0, 1);
    const parted = smooth(14, 32, facing) * (0.26 + 0.24 * effort);
    const bodyLevel = 0.44 * (1 - parted);
    const shellLevel = 0.2 * (1 - 1.3 * parted);
    const whistle = smooth(0.24, 0.62, Math.abs(turn)) * smooth(15, 32, facing) * 0.06;

    const rainLevel = Math.pow(rain, 0.72) * (1 - 0.6 * shelter);
    const leafOn = canopy * outdoors;
    const rustling = (0.2 + 0.8 * canopy) * smooth(0.1, 1, c[Control.GustLead]) * outdoors * 0.1 * (1 - c[Control.Dusk]);
    const wetPatter = Math.pow(rain, 1.05) * outdoors * outdoors * (1 - 0.55 * canopy);
    const raining = rain > 0.0005;

    for (let index = 0; index < 2; index++) {
      const ear = this.ears[index];
      const windward = index === 0 ? turn : -turn;
      const white = whites[index];
      const other = whites[2 + index];
      const pick = (layer: Layer): Float32Array => (index === 0 ? layers[layer].left : layers[layer].right);

      const slow = ear.slow.step(seconds);
      const sheet = ear.sheet.step(seconds);
      const bed = rainLevel * Math.max(0.3, 1 + slow * 0.17 + sheet * 0.11 + c[Control.GustLead] * 0.2 + windward * 0.14 * outdoors);
      ear.bedLow.set((1650 + 1750 * outdoors + 700 * rain * outdoors) * (1 + sheet * 0.07 + slow * 0.05 + windward * 0.08), 0.55);
      const sizzle = bed * outdoors * (0.25 + 0.75 * c[Control.Film]) * 0.045;
      const dense = 0.42 + 2 * wetPatter;
      const poured = ear.patter.fill(this.pour, frames, wetPatter * 1150 * dense, (0.29 / Math.sqrt(dense)) * (1 - 0.4 * smooth(8, 24, speed)) * (1 + slow * 0.16 + sheet * 0.08 + windward * 0.1));

      const rainOut = pick(Layer.Rain);

      if (raining) {
        layers[Layer.Rain].active = true;

        for (let i = 0; i < frames; i++) {
          ear.bedFloor.tick(ear.bedPink.next(white[i]));
          ear.bedLow.tick(ear.bedFloor.high);
          ear.sizzle.tick(other[i]);
          rainOut[i] += ear.bedLow.low * bed * 0.185 + ear.sizzle.band * sizzle;
        }
      }

      if (poured) {
        const pour = this.pour;
        layers[Layer.Rain].active = true;

        for (let i = 0; i < frames; i++) {
          ear.patterA.tick(pour[i]);
          ear.patterB.tick(pour[i]);
          rainOut[i] += ear.patterA.band * 0.92 + ear.patterB.band * 0.62;
        }
      }

      this.drum(ear, index, layers, frames, rain * outdoors * outdoors * (1 - canopy * 0.4), flux, speed, 1 + slow * 0.14 + sheet * 0.12 + windward * 0.18);

      const flutter = ear.flutter.step(seconds, 0.5 + pace * 0.9);
      const buffet = ear.buffet.step(seconds, 0.6 + pace * 0.5);
      const swirl = ear.swirl.step(seconds, 1 + gust);
      const rough = clamp(0.1 + 0.2 * smooth(8, 26, facing) + 0.24 * gust + 0.22 * Math.max(0, windward) - 0.12 * tuck, 0.04, 0.6);
      const swell = Math.exp(clamp(buffet * rough * 1.3 + flutter * rough * 0.62 + swirl * 0.22, -1.6, 0.95));
      const windTarget = deepLevel * swell * (1 + 0.48 * windward);
      const rushTarget = windLevel * Math.pow(Math.max(0.05, pace), 0.75) * Math.sqrt(swell) * (1 + 0.6 * windward) * 0.105 * (1 + 0.12 * tuck);
      ear.windDeep.set(58 + facing * 3.2, 0.72);
      ear.windBody.set(170 + facing * 9 + swirl * 26, 0.75);
      ear.windShell.set(372 + facing * 3.4 + swirl * 14, 2);
      ear.windRush.set(900 + facing * 38 + swirl * 120, 0.6);
      ear.windEdge.set(1750 + facing * 13 + swirl * 170 + flutter * 40, 17);
      const windStep = (windTarget - ear.windGain) / frames;
      const rushStep = (rushTarget - ear.rushGain) / frames;
      const windOut = pick(Layer.Wind);
      layers[Layer.Wind].active = true;

      for (let i = 0; i < frames; i++) {
        const air = ear.windPink.next(other[i]);
        ear.windGain += windStep;
        ear.rushGain += rushStep;
        ear.windDeep.tick(air);
        ear.windBody.tick(air);
        ear.windShell.tick(air);
        ear.windRush.tick(white[i]);
        windOut[i] += (ear.windBody.band * bodyLevel - ear.windDeep.low * 0.52 + ear.windShell.band * shellLevel) * ear.windGain * 0.56 + ear.windRush.band * ear.rushGain;
      }

      if (whistle * (1 + windward) > 0.002) {
        const level = whistle * (0.6 + 0.6 * windward) * (0.75 + 0.35 * flutter);

        for (let i = 0; i < frames; i++) {
          ear.windEdge.tick(white[i]);
          windOut[i] += ear.windEdge.band * level;
        }
      }

      if (leafOn > 0.004 || rustling > 0.002) {
        const leafOut = pick(Layer.Foliage);
        const leafLevel = leafOn * (0.3 + 0.7 * rain) * 0.15;
        const rustle = rustling * (1 + swirl * 0.4);
        layers[Layer.Foliage].active = true;
        ear.leaves.fill(this.pour, frames, leafOn * (0.25 + 0.75 * rain) * 1100, 0.135);
        const pour = this.pour;

        for (let i = 0; i < frames; i++) {
          ear.leafBand.tick(ear.leafPink.next(white[i]));
          ear.rustle.tick(other[i]);
          ear.leafA.tick(pour[i]);
          ear.leafB.tick(pour[i]);
          leafOut[i] += ear.leafBand.band * leafLevel + ear.rustle.band * rustle + ear.leafA.band * 0.9 + ear.leafB.band * 0.6;
        }
      }

      if (shelter > 0.004 && raining) {
        const roofOut = pick(Layer.Roof);
        const drumming = shelter * Math.pow(rain, 0.7);
        const squall = clamp(1 + slow * 0.14 + sheet * 0.16 + 0.22 * c[Control.GustLead], 0.5, 1.6);
        const { pour } = this;
        layers[Layer.Roof].active = true;
        ear.drum.fill(pour, frames, drumming * 1500, 0.34 * shelter * squall);

        for (let i = 0; i < frames; i++) {
          const hit = pour[i];
          ear.roofA.tick(hit);
          ear.roofB.tick(hit);
          ear.roofC.tick(hit);
          ear.roofD.tick(hit);
          ear.roofBand.tick(ear.roofPink.next(white[i]));
          roofOut[i] += ear.roofA.band * 0.52 + ear.roofB.band * 0.62 + ear.roofC.band * 0.5 + ear.roofD.band * 0.24 + ear.roofBand.band * drumming * squall * 0.1;
        }

        const side = index === 0 ? 1 : 0.42;
        ear.fringe.fill(pour, frames, shelter * (0.35 + 0.65 * rain) * 110, 0.13 * side * shelter);

        for (let i = 0; i < frames; i++) {
          ear.fringeA.tick(pour[i]);
          ear.fringeB.tick(pour[i]);
          roofOut[i] += ear.fringeA.band * 0.7 + ear.fringeB.band * 0.8;
        }
      }
    }
  }
}
