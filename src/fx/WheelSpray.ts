import { BIKE } from '../bike/dimensions';
import { Random, saturate } from '../core/math';
import { type RideState, SurfaceKind, type WeatherState, type WheelContact } from '../core/types';
import { type BallisticPool, ParticleKind } from './BallisticPool';

const PUDDLE_EDGE = 0.3;
const HALF_BASE = BIKE.wheelbase / 2;

export class WheelSpray {
  splash = 0;
  share = 1;

  private readonly random = new Random(8181);
  private frontWater = 0;
  private rearWater = 0;
  private surge = 0;
  private dropletDebt = 0;
  private mistDebt = 0;
  private sheetDebt = 0;
  private stoneDebt = 0;
  private strawDebt = 0;
  private dustDebt = 0;
  private rearDebt = 0;
  private tailDebt = 0;
  private sin = 0;
  private cos = 1;
  private parched = false;

  constructor(private readonly pool: BallisticPool) {}

  update(state: RideState, weather: WeatherState, dt: number): void {
    this.splash = 0;

    if (dt <= 0) return;

    this.sin = Math.sin(state.yaw);
    this.cos = Math.cos(state.yaw);
    this.parched = weather.dusk > 0.5;
    this.front(state, weather, dt);
    this.rear(state, weather, dt);
  }

  private front(state: RideState, weather: WeatherState, dt: number): void {
    const { surface } = state.front;
    const speed = Math.max(0, state.speed);
    const paved = surface.kind === SurfaceKind.Asphalt;
    const pace = saturate((speed - 2.5) / 15);
    const water = surface.water;

    if (water > PUDDLE_EDGE && this.frontWater <= PUDDLE_EDGE && speed > 1.6) {
      this.splash = saturate((speed - 1) / 13) * saturate(water * 1.6 + 0.25);
      this.surge = this.splash;
      this.burst(state, state.front, this.splash);
    }

    this.frontWater = water;

    const film = paved ? weather.film * 0.55 + water * 1.7 : water * 0.8;
    const lock = saturate(state.front.slip * 3) * 0.8;
    this.surge = water > 0.12 ? this.surge * Math.exp(-dt * 5.5) : this.surge * Math.exp(-dt * 16);
    this.dropletDebt += (film * pace * (100 + 260 * pace) + this.surge * 1500) * this.share * dt;
    this.mistDebt += (film * (pace * pace + lock) * 46 + this.surge * 90) * this.share * dt;
    this.sheetDebt += (water * pace * 46 + this.surge * 130) * this.share * dt;

    while (this.dropletDebt >= 1) {
      this.dropletDebt--;
      this.droplet(state, -HALF_BASE, speed, 0.55 + water * 0.6 + this.surge * 0.9);
    }

    while (this.mistDebt >= 1) {
      this.mistDebt--;
      this.mist(state, -HALF_BASE, speed, 0.13 + 0.12 * water);
    }

    while (this.sheetDebt >= 1) {
      this.sheetDebt--;
      this.sheet(state, 0.2 + 0.3 * pace + this.surge * 0.75, speed);
    }

    if (!paved && speed > 1.5) this.loose(state, state.front, -HALF_BASE, speed, dt);
  }

  private rear(state: RideState, weather: WeatherState, dt: number): void {
    const { surface, slip } = state.rear;
    const speed = Math.max(0, state.speed);
    const pace = saturate((speed - 2.5) / 15);
    const water = surface.water;
    const spin = saturate(Math.abs(slip) * 3);

    if (water > PUDDLE_EDGE && this.rearWater <= PUDDLE_EDGE && speed > 1.6) this.tailDebt += 16 * this.share * pace;

    this.rearWater = water;
    this.rearDebt += (weather.film * 0.6 + water) * (pace + spin) * 20 * this.share * dt;
    this.tailDebt += (weather.film * 0.5 + water) * saturate((speed - 11) / 17) * 46 * this.share * dt;

    while (this.rearDebt >= 1) {
      this.rearDebt--;
      this.mist(state, HALF_BASE, speed, 0.14);
    }

    while (this.tailDebt >= 1) {
      this.tailDebt--;
      this.roosterTail(state, speed);
    }

    if (surface.kind !== SurfaceKind.Asphalt && (speed > 1.5 || spin > 0.2)) this.loose(state, state.rear, HALF_BASE, Math.max(speed, spin * 6), dt);
  }

  private spawn(kind: ParticleKind, state: RideState, ahead: number, across: number, up: number, forward: number, lateral: number, rise: number, size: number, alpha: number, life: number, grow = 0, tint = 0): void {
    const { sin, cos } = this;
    const ground = state.position.y - ahead * Math.sin(state.pitch);
    const x = state.position.x + sin * ahead - cos * across;
    const z = state.position.z + cos * ahead + sin * across;
    this.pool.spawn(kind, x, ground + up, z, -sin * forward - cos * lateral, rise, -cos * forward + sin * lateral, ground, size, alpha, life, grow, tint);
  }

  private side(): number {
    return this.random.next() < 0.5 ? -1 : 1;
  }

  private droplet(state: RideState, ahead: number, speed: number, strength: number): void {
    const { random } = this;
    const side = this.side();
    const spread = random.next();
    const forward = speed * random.range(0.55, 1.12 + this.surge * 0.16);
    const lateral = side * (0.5 + spread * (2.4 + this.surge * 1.8)) * (0.4 + speed * 0.055);
    const rise = random.range(0.6, 2.1 + speed * 0.11) * strength + 0.3;
    this.spawn(ParticleKind.Droplet, state, ahead + random.range(-0.1, 0.22), side * random.range(0.04, 0.09), random.range(0.02, 0.12), forward, lateral, rise, random.range(0.0013, 0.004), random.range(0.35, 0.7), random.range(0.25, 0.7));
  }

  private mist(state: RideState, ahead: number, speed: number, alpha: number): void {
    const { random } = this;
    const side = this.side();
    const forward = speed * random.range(0.5, 0.95);
    const lateral = side * random.range(0.3, 1.1 + speed * 0.05);
    this.spawn(ParticleKind.Mist, state, ahead + random.range(-0.05, 0.3), side * random.range(0.06, 0.16), random.range(0.05, 0.18), forward, lateral, random.range(0.3, 1.4), random.range(0.07, 0.15), alpha * random.range(0.6, 1.2), random.range(0.45, 1.05), random.range(0.5, 1.2));
  }

  private roosterTail(state: RideState, speed: number): void {
    const { random } = this;
    this.spawn(ParticleKind.Mist, state, HALF_BASE + random.range(0.1, 0.35), random.range(-0.08, 0.08), random.range(0.1, 0.35), speed * random.range(0.15, 0.55), random.range(-0.6, 0.6), random.range(1.4, 3.6 + speed * 0.05), random.range(0.1, 0.2), random.range(0.13, 0.25), random.range(0.7, 1.6), random.range(1, 2.1));
    this.spawn(ParticleKind.Droplet, state, HALF_BASE + 0.25, random.range(-0.07, 0.07), random.range(0.1, 0.4), speed * random.range(0.1, 0.5), random.range(-0.8, 0.8), random.range(2, 5), random.range(0.0015, 0.004), random.range(0.4, 0.8), random.range(0.5, 1));
  }

  private sheet(state: RideState, strength: number, speed: number): void {
    const { random } = this;
    const side = this.side();
    const lateral = side * random.range(1.3, 4) * (0.45 + strength * 0.8);
    const rise = random.range(0.8, 2.7) * (0.4 + strength * 0.85);
    const size = random.range(0.035, 0.085) * (0.6 + strength * 0.9);
    this.spawn(ParticleKind.Sheet, state, -HALF_BASE + random.range(-0.14, 0.1), side * random.range(0.05, 0.1), random.range(0.02, 0.06), speed * random.range(0.8, 1.08), lateral, rise, size, random.range(0.3, 0.5) + strength * 0.3, random.range(0.12, 0.2) + strength * 0.24, random.range(0.2, 0.4) + strength * 0.55);
  }

  private loose(state: RideState, contact: WheelContact, ahead: number, speed: number, dt: number): void {
    const { random } = this;
    const { gravel, water, grass, dust } = contact.surface;
    const pace = saturate(speed / 13);
    const dig = saturate(Math.abs(contact.slip) * 2.5);

    if (this.parched && grass + dust > 0) {
      this.dry(state, contact, ahead, speed, pace, dig, dt);

      return;
    }

    this.stoneDebt += (0.35 + gravel) * (pace + dig) * 60 * this.share * dt;

    while (this.stoneDebt >= 1) {
      this.stoneDebt--;
      const side = this.side();
      const stone = random.next() < 0.25 + gravel * 0.6;
      const kind = stone ? ParticleKind.Grit : ParticleKind.Clod;
      const forward = speed * (ahead > 0 ? -random.range(0.1, 0.5) - dig * 0.4 : random.range(0.3, 0.75));
      const size = stone ? random.range(0.002, 0.0062) : random.range(0.004, 0.015);
      this.spawn(kind, state, ahead + random.range(0, 0.15), side * random.range(0.02, 0.07), 0.02, forward, side * random.range(0.3, 2.2), random.range(0.6, 2.6 + dig * 1.8), size, random.range(0.75, 1), random.range(0.4, 0.9), 0, stone ? 0.8 : 0);

      if (random.next() < 0.1 + water * 0.3) this.mist(state, ahead, speed, 0.07);
    }
  }

  private dry(state: RideState, contact: WheelContact, ahead: number, speed: number, pace: number, dig: number, dt: number): void {
    const { random } = this;
    const { gravel, grass, dust } = contact.surface;
    const rear = ahead > 0 ? 1 : 0.4;
    const pressed = saturate(contact.load) * this.share * dt;
    this.stoneDebt += gravel * (pace * 13 + dig * 34) * rear * pressed;
    this.strawDebt += grass * (pace * 7 + dig * 30) * rear * pressed;
    this.dustDebt += dust * (pace ** 1.4 * 42 + dig * 40 + contact.impact * pace * 16) * rear * pressed;

    while (this.stoneDebt >= 1) {
      this.stoneDebt--;
      const side = this.side();
      const thrown = ahead > 0 ? -random.range(0.05, 0.35) - dig * 0.35 : random.range(0.25, 0.7);
      this.spawn(ParticleKind.Grit, state, ahead + random.range(0, 0.14), side * random.range(0.03, 0.08), 0.02, speed * thrown, side * random.range(0.4, 2.4), random.range(0.5, 2 + dig * 1.6), random.range(0.0022, 0.007), random.range(0.8, 1), random.range(0.4, 0.9), 0, random.range(0.4, 1));
    }

    while (this.strawDebt >= 1) {
      this.strawDebt--;
      const side = this.side();
      this.spawn(ParticleKind.Clod, state, ahead + random.range(-0.05, 0.12), side * random.range(0.02, 0.09), random.range(0.02, 0.08), speed * random.range(0.15, 0.6), side * random.range(0.2, 1.5), random.range(0.5, 1.7 + dig), random.range(0.0025, 0.0075), random.range(0.75, 1), random.range(0.35, 0.75), 0, random.range(1.4, 2));
    }

    while (this.dustDebt >= 1) {
      this.dustDebt--;
      const side = this.side();
      this.spawn(ParticleKind.Dust, state, ahead + random.range(0, 0.35), side * random.range(0.02, 0.12), random.range(0.03, 0.12), speed * random.range(0.2, 0.55), side * random.range(0.1, 0.7 + dig * 0.5), random.range(0.25, 0.95 + dig * 0.5), random.range(0.07, 0.16), random.range(0.07, 0.15) * (0.6 + 0.4 * pace + 0.4 * dig), random.range(1.1, 2.8), random.range(0.8, 2.3), random.next());
    }
  }

  private burst(state: RideState, contact: WheelContact, strength: number): void {
    const { random } = this;
    const speed = Math.max(2, state.speed);
    const droplets = Math.round((90 + 270 * strength) * this.share * (0.6 + contact.surface.water * 0.6));
    const sheets = Math.round((10 + 16 * strength) * this.share);
    const mists = Math.round((12 + 20 * strength) * this.share);

    for (let i = 0; i < droplets; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const fan = random.next();
      const forward = speed * (0.76 + 0.56 * (1 - fan * 0.6) * random.next());
      const lateral = side * (1.1 + fan * 4.8) * (0.45 + strength * 0.75);
      const rise = (1.1 + (1 - Math.abs(fan - 0.4)) * 3) * (0.4 + strength * 0.85) * random.range(0.45, 1.2);
      this.spawn(ParticleKind.Droplet, state, -HALF_BASE + random.range(-0.22, 0.2), side * random.range(0.04, 0.12), random.range(0.01, 0.06), forward, lateral, rise, 0.0012 + 0.0046 * random.next() ** 2.2, random.range(0.5, 0.95), random.range(0.35, 0.85));
    }

    for (let i = 0; i < sheets; i++) {
      this.sheet(state, strength, speed);
    }

    for (let i = 0; i < mists; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const lateral = side * random.range(1.2, 3.8) * (0.5 + strength * 0.7);
      const rise = random.range(0.7, 2.2) * (0.5 + strength * 0.7);
      this.spawn(ParticleKind.Mist, state, -HALF_BASE + random.range(-0.18, 0.12), side * random.range(0.1, 0.24), random.range(0.06, 0.16), speed * random.range(0.55, 0.95), lateral, rise, random.range(0.06, 0.13), random.range(0.12, 0.26) * (0.5 + strength * 0.6), random.range(0.4, 0.95), random.range(0.6, 1.5));
    }
  }

  clear(): void {
    this.frontWater = 0;
    this.rearWater = 0;
    this.surge = 0;
    this.dropletDebt = 0;
    this.mistDebt = 0;
    this.sheetDebt = 0;
    this.stoneDebt = 0;
    this.strawDebt = 0;
    this.dustDebt = 0;
    this.rearDebt = 0;
    this.tailDebt = 0;
    this.splash = 0;
  }
}
