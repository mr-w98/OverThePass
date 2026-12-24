import { Control, Layer } from './controls';
import { Arrival, Drift, LayerBuffer, Pink, RATE, Random, Svf, Trail, Voices, clamp, smooth } from './dsp';

const FAINT = 1e-7;

class Track {
  readonly pink = new Pink();
  readonly roll = new Svf(130, 0.8);
  readonly tread = new Svf(220, 3);
  readonly clod = new Svf(560, 0.9);
  readonly crumb = new Svf(1350, 0.9);
  readonly crunch = new Svf(520, 0.7);
  readonly stoneA = new Svf(1180, 2.4);
  readonly stoneB = new Svf(2650, 2);
  readonly swish = new Svf(2600, 0.55);
  readonly hush = new Svf(780, 0.6);
  readonly stem = new Svf(2300, 1.1);
  readonly blade = new Svf(5200, 1);
  readonly grain: Drift;
  readonly rut: Trail;
  readonly tuft: Trail;
  stoneGap = 0;
  clodGap = 0;
  stemGap = 0;

  constructor(random: Random) {
    this.grain = new Drift(random, 0.02);
    this.rut = new Trail(random, 0.34);
    this.tuft = new Trail(random, 0.85, 0.1);
  }
}

export class Ground {
  private readonly tracks: Track[];
  private readonly kicks: Arrival;
  private readonly clacks: Arrival;

  constructor(private readonly random: Random, private readonly voices: Voices) {
    this.tracks = [new Track(random), new Track(random)];
    this.kicks = new Arrival(random);
    this.clacks = new Arrival(random);
  }

  private kick(frames: number): void {
    const { random, voices } = this;
    const start = random.next() * frames;
    const pan = random.bipolar() * 0.6;
    const size = random.heavy();
    const kind = random.next();

    if (kind < 0.42) {
      const pitch = random.range(1050, 2900);
      voices.spawn(Layer.Gravel, start, pitch, random.range(0.004, 0.013), size * 0.13, pan, 0.4);
      voices.spawn(Layer.Gravel, start, pitch * random.range(1.5, 1.9), random.range(0.002, 0.006), size * 0.065, pan, 0.5);
      voices.spawn(Layer.Gravel, start, random.range(340, 640), random.range(0.004, 0.011), size * 0.11, pan, 0.6);
    } else if (kind < 0.8) {
      voices.spawn(Layer.Gravel, start, random.range(420, 820), random.range(0.004, 0.01), size * 0.14, pan, 1.2);
      voices.spawn(Layer.Gravel, start, random.range(1200, 2100), random.range(0.002, 0.005), size * 0.085, pan, 1.4);
    } else {
      voices.spawn(Layer.Gravel, start, random.range(130, 230), random.range(0.006, 0.013), size * 0.17, pan * 0.5, 0.9);
      voices.spawn(Layer.Gravel, start + 30, random.range(2200, 4200), random.range(0.0015, 0.004), size * 0.065, pan, 1);
    }
  }

  private clack(frames: number, speed: number): void {
    const { random, voices } = this;
    const start = random.next() * frames;
    const pan = random.bipolar() * 0.35;
    const size = random.heavy() * (0.55 + 0.45 * smooth(2, 12, speed));
    voices.spawn(Layer.Soil, start, random.range(150, 330), random.range(0.007, 0.016), size * 0.22, pan, 0.8);
    voices.spawn(Layer.Soil, start, random.range(620, 1250), random.range(0.004, 0.009), size * 0.17, pan, 0.6);
    voices.spawn(Layer.Soil, start, random.range(1700, 3000), random.range(0.002, 0.005), size * 0.09, pan, 0.7);
  }

  private renderSoil(track: Track, out: Float32Array, frames: number, white: Float32Array, other: Float32Array, soil: number, stone: number, dust: number, packed: number, speed: number, rut: number): void {
    const random = this.random;
    const pace = speed / 14;
    const rolling = smooth(0.15, 2.5, speed);
    const crumbling = 1 - 0.72 * packed;
    const roll = (soil * (0.14 + 0.03 * packed) + stone * 0.12) * Math.pow(pace, 1.05) * clamp(1 + rut * (0.42 - 0.24 * packed), 0.25, 1.9);
    const hum = soil * packed * Math.pow(pace, 1.1) * 0.13 * clamp(1 + rut * 0.2, 0.5, 1.5);
    const clods = soil * crumbling * rolling * (0.13 + 0.2 * Math.min(1.6, pace)) * clamp(1 + rut * 0.5, 0.2, 2);
    const crisp = 0.35 + 0.65 * dust;
    const hiss = soil * dust * Math.pow(pace, 1.3) * (0.06 - 0.02 * packed);
    const grit = clods * crisp * 0.55 + hiss;
    const mean = RATE / Math.max(1, (soil * crumbling + stone * 0.5) * rolling * (70 + speed * 95));
    track.roll.set(105 + 10 * speed, 0.7);
    track.clod.set(430 + 16 * speed + 60 * rut, 0.85);
    track.tread.set(clamp(speed * 19.5, 50, 900), 2.6);
    let gap = track.clodGap;

    for (let i = 0; i < frames; i++) {
      gap -= 1;
      let hit = 0;

      if (gap <= 0) {
        gap = random.wait(mean);
        hit = random.heavy() * random.sign();
      }

      const rough = track.pink.next(white[i]);
      track.roll.tick(rough);
      track.tread.tick(rough);
      track.clod.tick(hit * 1.6 + other[i] * 0.16);
      track.crumb.tick(hit + other[i] * 0.05);
      out[i] += track.roll.low * roll + track.tread.band * hum + track.clod.band * clods + track.crumb.band * grit;
    }

    track.clodGap = gap;
  }

  private renderStones(track: Track, out: Float32Array, frames: number, white: Float32Array, loose: number, dry: number, speed: number, rut: number): void {
    const random = this.random;
    const rolling = smooth(0.15, 2, speed);
    const level = loose * rolling * 1.55 * (0.62 + 0.55 * Math.min(1.7, speed / 14)) * (0.8 + 0.5 * dry) * clamp(1 + rut * 0.32, 0.3, 1.8);
    const mean = RATE / Math.max(1, loose * rolling * (240 + speed * 210));
    let gap = track.stoneGap;

    for (let i = 0; i < frames; i++) {
      gap -= 1;
      let hit = 0;

      if (gap <= 0) {
        gap = random.wait(mean);
        hit = random.heavy() * random.sign();
      }

      const chip = hit + white[i] * FAINT;
      track.stoneA.tick(chip);
      track.stoneB.tick(chip);
      track.crunch.tick(white[i]);
      out[i] += (track.stoneA.band * 0.5 + track.stoneB.band * 0.32 + track.crunch.band * 0.13) * level;
    }

    track.stoneGap = gap;
  }

  private renderGrass(track: Track, out: Float32Array, frames: number, white: Float32Array, other: Float32Array, grass: number, dry: number, speed: number, seconds: number): void {
    const random = this.random;
    const pace = speed / 14;
    const tuft = track.tuft.step(speed * seconds);
    const clump = clamp(1 + tuft * 0.95, 0.08, 2.4);
    const sweep = grass * Math.pow(pace, 0.85) * clump;
    const swish = sweep * (0.075 - 0.035 * dry);
    const hush = sweep * 0.08;
    const stems = grass * smooth(0.3, 5, speed) * clump * (0.24 + 0.56 * dry);
    const mean = RATE / Math.max(1, grass * speed * (24 + 22 * dry) * clump);
    track.swish.set((1750 - 350 * dry) * (0.9 + 0.25 * Math.min(1.6, pace)) * (1 + 0.12 * tuft), 0.55);
    track.hush.set(620 + 190 * Math.min(2, pace), 0.6);
    track.stem.set((1500 + 350 * dry) * (1 + 0.16 * tuft), 0.9);
    let gap = track.stemGap;

    for (let i = 0; i < frames; i++) {
      gap -= 1;
      let hit = 0;

      if (gap <= 0) {
        gap = random.wait(mean);
        hit = random.heavy() * random.sign();
      }

      track.swish.tick(other[i]);
      track.hush.tick(white[i]);
      const flick = hit + white[i] * FAINT;
      track.stem.tick(flick);
      track.blade.tick(flick * dry);
      out[i] += track.swish.band * swish + track.hush.band * hush + (track.stem.band + track.blade.band * 0.34) * stems;
    }

    track.stemGap = gap;
  }

  render(c: Float32Array, layers: LayerBuffer[], frames: number, whites: Float32Array[]): void {
    const speed = c[Control.Mode] > 0 ? 0 : c[Control.Speed];
    const soil = c[Control.Soil];
    const stone = c[Control.Stone];
    const grass = c[Control.Grass];
    const loose = c[Control.GravelFront] * 0.6 + c[Control.GravelRear] * 0.4;

    if (speed < 0.05 || soil + stone + grass + loose < 0.002) return;

    const seconds = frames / RATE;
    const dry = 1 - 0.8 * c[Control.Film];
    this.kicks.add(clamp(loose + stone * 0.25, 0, 1.1) * smooth(1.5, 14, speed) * (0.35 + 0.65 * smooth(5, 18, speed)) * 14 * seconds);

    while (this.kicks.take()) {
      this.kick(frames);
    }

    this.clacks.add(stone * smooth(0.4, 3, speed) * (3 + speed * 1.5) * seconds);

    while (this.clacks.take()) {
      this.clack(frames, speed);
    }

    for (let ear = 0; ear < 2; ear++) {
      const track = this.tracks[ear];
      const white = whites[ear];
      const other = whites[2 + ear];
      const pick = (layer: Layer): Float32Array => {
        layers[layer].active = true;

        return ear === 0 ? layers[layer].left : layers[layer].right;
      };
      const rut = track.rut.step(speed * seconds) + track.grain.step(seconds, 0.3 + speed / 14) * 0.2;

      if (soil + stone > 0.002) this.renderSoil(track, pick(Layer.Soil), frames, white, other, soil, stone, c[Control.Dust], c[Control.Packed], speed, rut);
      if (loose > 0.015) this.renderStones(track, pick(Layer.Gravel), frames, white, loose, dry, speed, rut);
      if (grass > 0.015) this.renderGrass(track, pick(Layer.Brush), frames, white, other, grass, dry, speed, seconds);
    }
  }
}
