import { Control, Layer } from './controls';
import { Drift, LayerBuffer, Pink, RATE, Random, Svf, TAU, Trail, Voices, clamp, easing, smooth } from './dsp';

class Side {
  readonly pink = new Pink();
  readonly roll = new Svf(150, 0.9);
  readonly hum = new Svf(300, 6);
  readonly second = new Svf(600, 5);
  readonly hiss = new Svf(2500, 0.55);
  readonly spray = new Svf(4200, 0.6);
  readonly grain: Drift;

  constructor(random: Random) {
    this.grain = new Drift(random, 0.02);
  }
}

export class RoadBed {
  private readonly sides: Side[];
  private readonly texture: Trail;

  private readonly skidLow = new Svf(420, 1.2);
  private readonly skidA = new Svf(690, 12);
  private readonly skidB = new Svf(1040, 10);
  private readonly skidWash = new Svf(1500, 0.6);
  private readonly skidDrift: Drift;
  private readonly skidSlow: Drift;
  private skid = 0;
  private squeal = 0;

  private readonly pad = new Svf(1650, 4);
  private readonly groan = new Svf(330, 9);
  private readonly pump = new Svf(150, 1.4);
  private readonly brakeDrift: Drift;
  private discPhase = 0;
  private squealPhase = 0;
  private absPhase = 0;
  private chirp = 0;
  private chirpChance = 0;
  private wasFast = false;

  constructor(private readonly random: Random, private readonly voices: Voices) {
    this.sides = [new Side(random), new Side(random)];
    this.texture = new Trail(random, 0.42);
    this.skidDrift = new Drift(random, 0.028);
    this.skidSlow = new Drift(random, 0.3);
    this.brakeDrift = new Drift(random, 0.25);
  }

  render(c: Float32Array, layers: LayerBuffer[], frames: number, whites: Float32Array[]): void {
    const seconds = frames / RATE;
    const speed = c[Control.Mode] > 0 ? 0 : c[Control.Speed];
    const loose = c[Control.GravelFront] * 0.6 + c[Control.GravelRear] * 0.4;
    const hard = clamp(1 - 0.9 * loose, 0, 1) * c[Control.Tarmac];

    if (speed > 0.05 && c[Control.Tarmac] > 0.002) this.renderRolling(c, layers, frames, whites, seconds, speed);
    this.renderSkid(c, layers, frames, whites, seconds, speed, hard);
    this.renderBrakes(c, layers, frames, whites, seconds, speed);
  }

  private renderRolling(c: Float32Array, layers: LayerBuffer[], frames: number, whites: Float32Array[], seconds: number, speed: number): void {
    const pace = speed / 14;
    const film = c[Control.Film];
    const tarmac = c[Control.Tarmac] * (1 - c[Control.GravelFront] * 0.85);
    const texture = 1 + this.texture.step(speed * seconds) * 0.2;
    const wet = clamp(film * 0.75 + c[Control.WaterFront] * 0.22, 0, 1.1);
    const top = 1.13 / (1 + 0.31 * pace * pace);
    const easingOff = 1 - 0.24 * smooth(18, 32, speed);
    const hissLevel = Math.pow(pace, 1.6) * top * wet * tarmac * 0.165 * easingOff;
    const sprayLevel = Math.pow(pace, 2) * top * wet * tarmac * 0.034;
    const rollLevel = Math.pow(pace, 1.15) * 0.16 * c[Control.Tarmac] * easingOff;
    const humLevel = Math.pow(pace, 1.15) * tarmac * 0.1 * (1 - 0.45 * smooth(18, 34, speed));
    const tyre = layers[Layer.Tyre];
    tyre.active = true;

    for (let index = 0; index < 2; index++) {
      const side = this.sides[index];
      const white = whites[index];
      const other = whites[2 + index];
      const grain = texture * (1 + side.grain.step(seconds, 0.3 + pace) * 0.13);
      const out = index === 0 ? tyre.left : tyre.right;
      side.roll.set(120 + 40 * Math.min(2, pace), 0.85);
      side.hum.set(clamp(speed * 23.2, 40, 1400), 3.4);
      side.second.set(clamp(speed * 46.4, 80, 2800), 3);
      side.hiss.set(1700 + 850 * Math.min(2, pace), 0.55);

      for (let i = 0; i < frames; i++) {
        const rough = side.pink.next(white[i]);
        side.roll.tick(rough);
        side.hum.tick(rough);
        side.second.tick(rough);
        side.hiss.tick(other[i]);
        side.spray.tick(other[i]);
        out[i] += (side.roll.low * rollLevel + side.hum.band * humLevel + side.second.band * humLevel * 0.35 + side.hiss.band * hissLevel + side.spray.band * sprayLevel) * grain;
      }
    }
  }

  private renderSkid(c: Float32Array, layers: LayerBuffer[], frames: number, whites: Float32Array[], seconds: number, speed: number, hard: number): void {
    const rolling = smooth(0.8, 4, speed);
    const slip = Math.max(c[Control.SlipFront], c[Control.SlipRear]);
    const near = smooth(0.78, 1.04, c[Control.GripUse]) * 0.45;
    const locked = smooth(0.06, 0.45, slip);
    const target = Math.max(near, locked) * rolling;
    this.skid += (target - this.skid) * easing(seconds, target > this.skid ? 0.018 : 0.09);

    if (this.skid < 0.003) return;

    const chatter = this.skidDrift.step(seconds);
    const slow = this.skidSlow.step(seconds);
    const film = c[Control.Film];
    const wantSqueal = hard * (1 - 0.62 * film) * clamp(0.6 + slow * 0.7, 0, 1.3);
    this.squeal += (wantSqueal - this.squeal) * easing(seconds, 0.05);
    const pitch = 1 + 0.12 * slow + 0.16 * smooth(0.2, 0.9, slip) + 0.05 * chatter;
    this.skidA.set(655 * pitch, 13);
    this.skidB.set(1010 * pitch * (1 + chatter * 0.02), 11);
    this.skidLow.set(300 + speed * 9 + chatter * 40, 1.1);
    this.skidWash.set(900 + speed * 45, 0.6);

    const layer = layers[Layer.Skid];
    const level = this.skid * (1 + chatter * 0.34);
    const wash = this.skid * locked * hard * (0.35 + 0.65 * film) * 0.3;
    const drag = this.skid * locked * (0.25 + 0.6 * (1 - hard)) * 0.4;
    const pan = clamp((c[Control.SlipRear] - c[Control.SlipFront]) * 0.2, -0.1, 0.1);
    const white = whites[2];
    const other = whites[1];
    layer.active = true;

    for (let i = 0; i < frames; i++) {
      const friction = white[i] + Math.abs(other[i]) * 0.4;
      this.skidA.tick(friction);
      this.skidB.tick(friction);
      this.skidLow.tick(other[i]);
      this.skidWash.tick(white[i]);
      const tone = Math.tanh((this.skidA.band * 1.7 + this.skidB.band * 0.8) * this.squeal) * level * 0.46;
      const value = tone + this.skidWash.band * wash + this.skidLow.band * (drag + level * 0.1);
      layer.left[i] += value * (1 - pan);
      layer.right[i] += value * (1 + pan);
    }
  }

  private renderBrakes(c: Float32Array, layers: LayerBuffer[], frames: number, whites: Float32Array[], seconds: number, speed: number): void {
    const random = this.random;
    const pressure = Math.max(c[Control.BrakeFront], c[Control.BrakeRear] * 0.7);
    const abs = c[Control.Abs] * smooth(0.6, 2, speed);
    const layer = layers[Layer.Brake];

    if (speed > 5) this.wasFast = true;

    if (this.wasFast && speed < 3.4 && pressure > 0.25) {
      this.wasFast = false;
      this.chirpChance = random.next() < 0.55 ? random.range(0.4, 1) : 0;
    }

    const wantChirp = this.chirpChance * smooth(0.12, 0.5, speed) * smooth(3.4, 1.8, speed) * smooth(0.2, 0.5, pressure);
    this.chirp += (wantChirp - this.chirp) * easing(seconds, 0.06);

    const rub = pressure * smooth(0.5, 5, speed) * (1 - 0.6 * smooth(12, 25, speed)) * 0.055;
    const moan = pressure * smooth(0.25, 1.2, speed) * smooth(9, 3, speed) * 0.05;

    if (rub > 0.0005 || moan > 0.0005 || this.chirp > 0.004) {
      const drift = this.brakeDrift.step(seconds);
      const tone = 2380 + 70 * drift;
      const white = whites[3];
      this.groan.set(300 + speed * 16 + drift * 22, 8);
      layer.active = true;

      for (let i = 0; i < frames; i++) {
        this.discPhase += speed / 2.067 / RATE;
        if (this.discPhase >= 1) this.discPhase -= 1;
        const turn = 0.62 + 0.38 * Math.sin(this.discPhase * TAU);
        this.squealPhase += tone / RATE;
        if (this.squealPhase >= 1) this.squealPhase -= 1;
        this.pad.tick(white[i]);
        this.groan.tick(white[i]);
        const angle = this.squealPhase * TAU;
        const cry = (Math.sin(angle) + 0.28 * Math.sin(angle * 2.003)) * this.chirp * (0.7 + 0.3 * turn) * 0.021;
        const value = this.pad.band * rub * turn + this.groan.band * moan * turn + cry;
        layer.left[i] += value;
        layer.right[i] += value * 0.96;
      }
    }

    if (abs > 0.03) {
      const white = whites[0];
      layer.active = true;

      for (let i = 0; i < frames; i++) {
        this.absPhase += 15.5 / RATE;

        if (this.absPhase >= 1) {
          this.absPhase -= 1;
          this.voices.spawn(Layer.Brake, i, random.range(86, 100), 0.016, 0.2 * abs, 0.05, 0.4);
          this.voices.spawn(Layer.Brake, i, random.range(560, 700), 0.007, 0.1 * abs, 0.12, 0.7);
          this.voices.spawn(Layer.Brake, i + 40, random.range(1700, 2300), 0.004, 0.04 * abs, 0.12, 0.8);
        }

        this.pump.tick(white[i]);
        const buzz = this.pump.band * 0.07 * abs * (0.55 + 0.45 * Math.sin(this.absPhase * TAU));
        layer.left[i] += buzz;
        layer.right[i] += buzz;
      }
    }
  }
}
