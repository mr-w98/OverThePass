import { DataTexture, LinearFilter, RGBAFormat, UnsignedByteType } from 'three';
import { clamp, smoothstep } from '../../../core/math';
import { PANE } from './Glass';

const WIDE = 896;
const HIGH = 296;
const STEP = 1 / 120;
const DROPS = 420;

interface Drop {
  x: number;
  y: number;
  vx: number;
  vy: number;
  mass: number;
  born: number;
  tone: number;
  girth: number;
  alive: boolean;
}

export class Smear {
  readonly texture: DataTexture;

  private readonly film = new Float32Array(WIDE * HIGH);
  private readonly bytes = new Uint8Array(WIDE * HIGH * 4);
  private readonly drops: Drop[] = Array.from({ length: DROPS }, () => ({ x: 0, y: 0, vx: 0, vy: 0, mass: 0, born: 0, tone: 0, girth: 1, alive: false }));
  private slot = 0;
  private owed = 0;
  private seed = 1;
  private clock = 0;
  private dirty = false;
  wind = 1;
  washing = 0;
  private beat = 0;

  constructor() {
    this.texture = new DataTexture(this.bytes, WIDE, HIGH, RGBAFormat, UnsignedByteType);
    this.texture.minFilter = LinearFilter;
    this.texture.magFilter = LinearFilter;
    this.texture.needsUpdate = true;
  }

  private random(): number {
    this.seed = (this.seed * 16807) % 2147483647;

    return this.seed / 2147483647;
  }

  reset(): void {
    this.film.fill(0);
    this.bytes.fill(0);
    this.texture.needsUpdate = true;
    this.owed = 0;
    this.seed = 1;
    this.clock = 0;
    this.slot = 0;
    this.beat = 0;
    this.washing = 0;
    for (const drop of this.drops) drop.alive = false;
  }

  hit(x: number, y: number, mass: number, vx: number, vy: number): void {
    const drop = this.drops[this.slot];
    this.slot = (this.slot + 1) % DROPS;
    const tone = 0.1 + 0.22 * this.random() ** 1.6;
    Object.assign(drop, { x, y, vx, vy, mass, born: this.clock, tone, girth: 0.16 + 0.62 * this.random() ** 2.2, alive: true });
    const wide = 0.00028 + Math.cbrt(mass) * 0.0031 * (0.75 + 0.5 * this.random());
    this.dab(x, y, wide, 0.3 + 0.7 * mass ** 0.4, vx, vy);
    if (mass < 0.05) return;

    const speed = Math.hypot(vx, vy) + 1e-6;
    const flung = Math.floor(2 + mass * 16 * this.random());

    for (let i = 0; i < flung; i++) {
      const away = wide * (0.8 + 7.5 * this.random() ** 2.2);
      const across = (this.random() - 0.5) * wide * (1.5 + (away / wide) * 0.35);
      const size = wide * (0.05 + 0.3 * this.random() ** 3) * (1 - 0.5 * Math.min(1, away / wide / 8));
      this.dab(x + (vx / speed) * away - (vy / speed) * across, y + (vy / speed) * away + (vx / speed) * across, size, 0.24 + 0.4 * this.random(), vx, vy);
    }
  }

  spray(count: number, x: number, y: number, spread: number, least: number, most: number, vx: number, vy: number): void {
    for (let i = 0; i < count; i++) {
      const angle = this.random() * Math.PI * 2;
      const away = this.random() ** 0.7 * spread;
      const mass = least + (most - least) * this.random() ** 5;
      const px = Math.cos(angle) * away * 1.7;
      const py = Math.sin(angle) * away;
      const pace = 0.5 + 0.9 * this.random();
      this.hit(x + px, y + py, mass, (vx + px * 1.3) * pace, (vy + py * 1.3) * pace);
    }
  }

  private dab(x: number, y: number, wide: number, thick: number, vx: number, vy: number): void {
    const cx = (x / PANE.wide + 0.5) * WIDE;
    const cy = (y / PANE.high + 0.5) * HIGH;
    const scale = WIDE / PANE.wide;
    const reach = Math.max(1.1, wide * scale);
    const speed = Math.hypot(vx, vy);
    const ax = speed > 1e-4 ? vx / speed : 1;
    const ay = speed > 1e-4 ? vy / speed : 0;
    const long = 1 + Math.min(2.4, speed * 15);
    const box = Math.ceil(reach * long * 1.3 + 2);
    const phase = this.random() * 6.28;

    for (let j = Math.max(0, Math.floor(cy - box)); j <= Math.min(HIGH - 1, cy + box); j++) {
      for (let i = Math.max(0, Math.floor(cx - box)); i <= Math.min(WIDE - 1, cx + box); i++) {
        const dx = i - cx;
        const dy = j - cy;
        const along = (dx * ax + dy * ay) / (reach * long);
        const across = (-dx * ay + dy * ax) / reach;
        const turn = Math.atan2(across, along);
        const lobed = 1 + 0.09 * Math.sin(turn * 3 + phase) + 0.05 * Math.sin(turn * 5 - phase * 2);
        const d = (along * along + across * across) * lobed * lobed;
        if (d >= 1) continue;

        const at = j * WIDE + i;
        const height = thick * Math.sqrt(1 - d);
        if (height > this.film[at]) this.film[at] = height;
      }
    }

    this.dirty = true;
  }

  rinse(share: number): void {
    const { film } = this;

    for (let j = 0; j < HIGH; j++) {
      const y = (j / HIGH - 0.52) / 0.42;

      for (let i = 0; i < WIDE; i++) {
        const x = (i / WIDE - 0.485) / 0.2;
        const at = j * WIDE + i;
        const hand = ((i / WIDE - 0.7) / 0.1) ** 2 + ((j / HIGH - 0.13) / 0.24) ** 2;
        const clear = Math.max(1 / (1 + (x * x + y * y) ** 2), 1 / (1 + hand * hand));
        film[at] *= 1 - share * (0.12 + 0.88 * clear);
      }
    }

    for (const drop of this.drops) {
      if (Math.abs(drop.x) < 0.06) drop.mass *= 1 - share;
    }

    this.dirty = true;
  }

  step(dt: number): void {
    this.owed += dt;

    while (this.owed >= STEP) {
      this.owed -= STEP;
      this.clock += STEP;
      this.creep();
      this.beat = (this.beat + 1) % 12;
      if (this.beat === 0 && this.washing > 0) this.rinse(1 - Math.exp(-this.washing * STEP * 12));
    }

    if (!this.dirty) return;

    const { film, bytes } = this;
    this.dirty = false;

    for (let i = 0; i < film.length; i++) {
      bytes[i * 4] = Math.min(255, film[i] * 255);
    }

    this.texture.needsUpdate = true;
  }

  private wet(x: number, y: number): number {
    const i = Math.round((x / PANE.wide + 0.5) * WIDE);
    const j = Math.round((y / PANE.high + 0.5) * HIGH);

    return i < 0 || j < 0 || i >= WIDE || j >= HIGH ? 0 : this.film[j * WIDE + i];
  }

  private creep(): void {
    for (const drop of this.drops) {
      if (!drop.alive) continue;

      const age = this.clock - drop.born;

      if (drop.mass < 0.07) {
        drop.alive = false;
        if (age > 0.05 && Math.abs(drop.x) > 0.06) this.dab(drop.x, drop.y, 0.0005 + 0.0011 * drop.girth, 0.5, drop.vx, drop.vy);
        continue;
      }

      const phase = drop.born * 53 + drop.tone * 97;
      const stick = 0.12 + 0.88 * smoothstep(-0.35, 0.55, Math.sin(age * 5.3 + phase) * 0.7 + Math.sin(age * 12.7 + phase * 1.7) * 0.4);
      const strength = clamp(drop.mass * 1.7, 0.1, 1) * stick * this.wind;
      const drag = Math.exp(-STEP * 13);
      const outward = drop.x * 6.2 + Math.sign(drop.x) * 0.05;
      const upward = 0.13 + drop.y * 2.1 + Math.abs(drop.x) * 1.15;
      drop.vx = drop.vx * drag + outward * strength * STEP * 5;
      drop.vy = drop.vy * drag + upward * strength * STEP * 5;
      const speed = Math.hypot(drop.vx, drop.vy);
      if (speed < 1e-5) continue;

      const nx = drop.vx / speed;
      const ny = drop.vy / speed;
      const ahead = 0.0042;
      const beside = 0.0024;
      const drawn = this.wet(drop.x + nx * ahead - ny * beside, drop.y + ny * ahead + nx * beside) - this.wet(drop.x + nx * ahead + ny * beside, drop.y + ny * ahead - nx * beside);
      const wander = Math.sin(age * 7.1 + phase * 3.1) * 0.22 + Math.sin(age * 17.3 + phase * 1.3) * 0.1 + clamp(drawn * 1.6, -0.5, 0.5);
      const moved = speed * STEP;
      drop.x += (nx - ny * wander) * moved;
      drop.y += (ny + nx * wander) * moved;
      drop.mass -= moved * (1.1 + 2.2 * drop.mass);
      const swell = 0.72 + 0.2 * Math.sin(age * 3.1 + phase) + 0.12 * Math.sin(age * 8.7 + phase * 2.3);
      const wide = (0.0002 + Math.cbrt(drop.mass) * 0.0024 * drop.girth) * swell;
      this.dab(drop.x, drop.y, wide, drop.tone * (0.7 + 0.5 * drop.girth) + 0.25 * drop.mass, drop.vx, drop.vy);
      if (Math.abs(drop.x) > PANE.wide * 0.5 || Math.abs(drop.y) > PANE.high * 0.5) drop.alive = false;
    }
  }
}
