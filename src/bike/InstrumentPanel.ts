import { BufferAttribute, BufferGeometry, CanvasTexture, Mesh, MeshStandardMaterial, ShaderMaterial, SRGBColorSpace, Vector3 } from 'three';
import { clamp, damp, saturate, smoothstep } from '../core/math';
import type { RideState } from '../core/types';
import { useAtmosphere } from '../render/atmosphere';
import { BIKE } from './dimensions';

const WIDTH = 180;
const HEIGHT = 120;
const SCALE = 5.7;
const MAIN = { x: 123.5, y: 57, r: 41 };
const SIDE = { x: 56, y: 66.5, r: 30 };
const PLATE_DEPTH = -0.006;
const INK_RISE = 0.0013;
const LETTERS = "600 {}px Bahnschrift, 'DIN Alternate', 'Roboto Condensed', 'Arial Narrow', Arial, sans-serif";

const DIGITS = ['abcdef', 'bc', 'abged', 'abgcd', 'fgbc', 'afgcd', 'afgedc', 'abc', 'abcdefg', 'abcdfg'];
const SEGMENTS = 'abcdefg';

const BARS = 44;
const REDLINE = 8500;
const RPM_TOP = 10500;
const ARC_START = Math.PI * 0.83;
const ARC_SWEEP = Math.PI * 1.34;

type Point = [number, number];

enum Slot {
  Bars = 0,
  Speed = 44,
  Gear = 65,
  Neutral = 72,
  Odometer = 73,
  Abs = 115,
  Traction = 116,
  Blot = 117,
  Count = 120,
}

const INK_VERTEX = `
attribute vec2 aCell;
uniform float uCells[${Slot.Count}];
varying float vInk;

void main() {
  vInk = max(uCells[int(aCell.x + 0.5)], aCell.x < 116.5 ? 0.045 : 0.0) * aCell.y;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const INK_FRAGMENT = `
varying float vInk;
uniform float uFade;

void main() {
  gl_FragColor = vec4(vec3(0.0075, 0.0095, 0.008), vInk * uFade);
}`;

export class InstrumentPanel {
  readonly ink: Mesh;
  readonly plate: MeshStandardMaterial;

  private readonly cells: number[] = new Array<number>(Slot.Count).fill(0);
  private readonly wanted = new Float32Array(Slot.Count);
  private readonly points: number[] = [];
  private readonly tags: number[] = [];
  private readonly right = new Vector3(1, 0, 0);
  private readonly up = new Vector3().crossVectors(BIKE.gaugeNormal, new Vector3(1, 0, 0)).normalize();
  private readonly fade = { value: 1 };
  private clock = 0;

  constructor() {
    this.drawCells();

    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.points), 3));
    geometry.setAttribute('aCell', new BufferAttribute(new Float32Array(this.tags), 2));
    geometry.computeBoundingSphere();

    const material = new ShaderMaterial({
      vertexShader: INK_VERTEX,
      fragmentShader: INK_FRAGMENT,
      uniforms: { uCells: { value: this.cells }, uFade: this.fade },
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.ink = new Mesh(geometry, material);
    this.ink.renderOrder = 3;

    this.plate = new MeshStandardMaterial({ color: 0xa4aca0, roughness: 0.5, metalness: 0, emissive: 0xdfeadb, emissiveIntensity: 0.05 });
    const texture = this.paintPlate();
    texture.repeat.set(2, 2);
    this.plate.map = texture;
    this.plate.emissiveMap = texture;
    useAtmosphere(this.plate, undefined, 'bike-dial');
  }

  private paintPlate(): CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(WIDTH * SCALE);
    canvas.height = Math.round(HEIGHT * SCALE);
    const context = canvas.getContext('2d')!;
    context.scale(SCALE, SCALE);
    context.fillStyle = '#090a0a';
    context.fillRect(0, 0, WIDTH, HEIGHT);

    const cell = (x: number, y: number, r: number, clip: () => void): void => {
      context.save();
      context.beginPath();
      clip();
      context.clip();
      const glow = context.createRadialGradient(x, y - 5, 3, x, y, r * 1.12);
      glow.addColorStop(0, '#96a090');
      glow.addColorStop(0.72, '#87917f');
      glow.addColorStop(1, '#6a7266');
      context.fillStyle = glow;
      context.fillRect(0, 0, WIDTH, HEIGHT);
      context.shadowColor = 'rgba(0, 0, 0, 0.85)';
      context.shadowBlur = 3.4 * SCALE;
      context.shadowOffsetX = 0.7 * SCALE;
      context.shadowOffsetY = 2.1 * SCALE;
      context.strokeStyle = '#050606';
      context.lineWidth = 3;
      context.beginPath();
      clip();
      context.closePath();
      context.stroke();
      context.restore();
    };

    cell(SIDE.x, SIDE.y, SIDE.r, () => {
      context.arc(SIDE.x, SIDE.y, SIDE.r, Math.PI * 0.32, Math.PI * 1.68);
      context.arc(MAIN.x, MAIN.y, MAIN.r + 7, Math.PI * 1.13, Math.PI * 0.87, true);
    });
    cell(MAIN.x, MAIN.y, MAIN.r, () => {
      context.arc(MAIN.x, MAIN.y, MAIN.r - 1.2, 0, Math.PI * 2);
    });

    const label = (text: string, x: number, y: number, size: number, strength: number): void => {
      context.fillStyle = `rgba(12, 16, 13, ${strength})`;
      context.font = LETTERS.replace('{}', String(size));
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.fillText(text, x, y);
    };

    for (let i = 0; i <= 10; i++) {
      const angle = ARC_START + (ARC_SWEEP * i * 1000) / RPM_TOP;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const long = i % 2 === 0;
      context.strokeStyle = 'rgba(12, 16, 13, 0.85)';
      context.lineWidth = long ? 0.55 : 0.35;
      context.beginPath();
      context.moveTo(MAIN.x + cos * 38.9, MAIN.y + sin * 38.9);
      context.lineTo(MAIN.x + cos * (long ? 37.2 : 37.8), MAIN.y + sin * (long ? 37.2 : 37.8));
      context.stroke();

      if (long) label(String(i), MAIN.x + cos * 27.6, MAIN.y + sin * 27.6, 4.6, 0.8);
    }

    context.strokeStyle = '#a62c1c';
    context.lineWidth = 0.9;
    context.beginPath();
    context.arc(MAIN.x, MAIN.y, 39.1, ARC_START + (ARC_SWEEP * REDLINE) / RPM_TOP, ARC_START + ARC_SWEEP);
    context.stroke();

    label('km/h', MAIN.x + 14.5, MAIN.y + 17.6, 5.4, 0.85);
    label('×1000', MAIN.x - 15.5, MAIN.y + 17.6, 3.6, 0.7);
    label('GEAR', SIDE.x - 2, SIDE.y - 20.2, 4.2, 0.75);
    label('TRIP', SIDE.x - 16.6, SIDE.y + 16.2, 2.9, 0.7);
    label('km', SIDE.x + 12.4, SIDE.y + 16.2, 2.9, 0.7);

    context.fillStyle = 'rgba(8, 11, 9, 0.92)';
    context.fillRect(SIDE.x + 4.15, SIDE.y + 17.85, 0.5, 0.5);

    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 8;

    return texture;
  }

  private vertex(x: number, y: number, depth: number): void {
    const a = x / 1000 - 0.102;
    const b = 0.06 - y / 1000;
    const { gaugeCenter, gaugeNormal } = BIKE;

    this.points.push(
      gaugeCenter.x + this.right.x * a + this.up.x * b + gaugeNormal.x * depth,
      gaugeCenter.y + this.right.y * a + this.up.y * b + gaugeNormal.y * depth,
      gaugeCenter.z + this.right.z * a + this.up.z * b + gaugeNormal.z * depth,
    );
  }

  private polygon(slot: number, outline: Point[], strength = 0.93): void {
    const layers: [number, number, number, number][] = [
      [0.3, 0.55, 0.2, 0.0002],
      [0, 0, strength, INK_RISE],
    ];

    layers.forEach(([dx, dy, ink, rise]) => {
      for (let i = 1; i < outline.length - 1; i++) {
        for (const [x, y] of [outline[0], outline[i + 1], outline[i]]) {
          this.vertex(x + dx, y + dy, PLATE_DEPTH + rise);
          this.tags.push(slot, ink);
        }
      }
    });
  }

  private digit(slot: number, x: number, y: number, width: number, height: number, weight: number): void {
    const half = height / 2;
    const w = weight / 2;
    const gap = weight * 0.09;
    const lean = (px: number, py: number): Point => [px + (y + height - py) * 0.1, py];

    const across = (py: number, inner: number): Point[] => [
      lean(x + gap, py),
      lean(x + w + gap, py - (inner > 0 ? w : w)),
      lean(x + width - w - gap, py - w),
      lean(x + width - gap, py),
      lean(x + width - w - gap, py + w),
      lean(x + w + gap, py + w),
    ];
    const down = (px: number, from: number): Point[] => [
      lean(px, from + gap),
      lean(px + w, from + w + gap),
      lean(px + w, from + half - w - gap),
      lean(px, from + half - gap),
      lean(px - w, from + half - w - gap),
      lean(px - w, from + w + gap),
    ];

    this.polygon(slot, across(y, 1));
    this.polygon(slot + 1, down(x + width, y));
    this.polygon(slot + 2, down(x + width, y + half));
    this.polygon(slot + 3, across(y + height, -1));
    this.polygon(slot + 4, down(x, y + half));
    this.polygon(slot + 5, down(x, y));
    this.polygon(slot + 6, across(y + half, 0));
  }

  private lamp(slot: number, x: number, y: number, bars: Point[][]): void {
    const count = 20;

    for (let i = 0; i < count; i++) {
      const a = (Math.PI * 2 * i) / count;
      const b = (Math.PI * 2 * (i + 1)) / count;
      const at = (angle: number, r: number): Point => [x + Math.cos(angle) * r, y + Math.sin(angle) * r];
      this.polygon(slot, [at(a, 3.5), at(b, 3.5), at(b, 2.95), at(a, 2.95)], 0.95);
    }

    for (const bar of bars) {
      this.polygon(slot, bar.map(([px, py]): Point => [x + px, y + py]), 0.95);
    }
  }

  private drawCells(): void {
    for (let i = 0; i < BARS; i++) {
      const a0 = ARC_START + (ARC_SWEEP * i) / BARS;
      const a1 = ARC_START + (ARC_SWEEP * (i + 0.74)) / BARS;
      const thick = 2.6 + 3.2 * smoothstep(0.15, 0.95, i / BARS);
      const at = (angle: number, r: number): Point => [MAIN.x + Math.cos(angle) * r, MAIN.y + Math.sin(angle) * r];
      this.polygon(Slot.Bars + i, [at(a0, 36.4), at(a1, 36.4), at(a1, 36.4 - thick), at(a0, 36.4 - thick)]);
    }

    for (let i = 0; i < 3; i++) {
      this.digit(Slot.Speed + i * 7, MAIN.x - 21.5 + i * 14.9, MAIN.y - 13, 10.4, 24, 3);
    }

    this.digit(Slot.Gear, SIDE.x - 9.5, SIDE.y - 15, 12.6, 25, 3.5);
    const n = (x: number, y: number): Point => [SIDE.x - 9.5 + x + (25 - y) * 0.1, SIDE.y - 15 + y];
    this.polygon(Slot.Neutral, [n(-1.75, 26.4), n(-1.75, -1.4), n(1.75, -1.4), n(1.75, 26.4)]);
    this.polygon(Slot.Neutral, [n(10.85, 26.4), n(10.85, -1.4), n(14.35, -1.4), n(14.35, 26.4)]);
    this.polygon(Slot.Neutral, [n(2.1, -1.4), n(5.2, -1.4), n(10.5, 26.4), n(7.4, 26.4)]);

    for (let i = 0; i < 6; i++) {
      this.digit(Slot.Odometer + i * 7, SIDE.x - 11.2 + i * 3.25, SIDE.y + 14.2, 1.9, 4, 0.55);
    }

    this.lamp(Slot.Abs, MAIN.x - 5.2, MAIN.y + 24.5, [
      [[-0.35, -1.9], [0.35, -1.9], [0.35, 0.6], [-0.35, 0.6]],
      [[-0.4, 1.1], [0.4, 1.1], [0.4, 1.9], [-0.4, 1.9]],
    ]);
    this.lamp(Slot.Traction, MAIN.x + 5.2, MAIN.y + 24.5, [
      [[-2.1, -1.5], [2.1, -1.5], [2.1, -0.8], [-2.1, -0.8]],
      [[-1.9, 0.2], [-1.2, 0.2], [-0.5, 1.9], [-1.2, 1.9]],
      [[1.2, 0.2], [1.9, 0.2], [1.2, 1.9], [0.5, 1.9]],
    ]);

    for (let i = 0; i < 3; i++) {
      const center: Point = [MAIN.x + 21 - i * 9, MAIN.y - 13 + i * 6];
      const size = 15 - i * 3.5;
      const outline: Point[] = [center];

      for (let k = 0; k <= 48; k++) {
        const angle = (Math.PI * 2 * k) / 48;
        const r = size * (0.72 + 0.2 * Math.sin(angle * 3 + i * 2) + 0.12 * Math.sin(angle * 7 + i));
        outline.push([center[0] + Math.cos(angle) * r, center[1] + Math.sin(angle) * r]);
      }

      this.polygon(Slot.Blot + i, outline, 1);
    }
  }

  private setDigit(slot: number, value: number): void {
    const lit = value < 0 ? '' : DIGITS[value];

    for (let i = 0; i < 7; i++) {
      this.wanted[slot + i] = lit.includes(SEGMENTS[i]) ? 1 : 0;
    }
  }

  update(state: RideState, dt: number, darkness: number, glare = 0): void {
    this.clock += dt;
    const { wanted, cells } = this;
    const broken = state.damage.gauge;
    const lit = clamp((state.rpm / RPM_TOP) * BARS, 0, BARS);

    for (let i = 0; i < BARS; i++) {
      wanted[Slot.Bars + i] = i < lit ? 1 : 0;
    }

    const speed = clamp(Math.round(Math.abs(state.speed) * 3.6), 0, 299);
    this.setDigit(Slot.Speed, speed >= 100 ? Math.floor(speed / 100) : -1);
    this.setDigit(Slot.Speed + 7, speed >= 10 ? Math.floor(speed / 10) % 10 : -1);
    this.setDigit(Slot.Speed + 14, speed % 10);
    this.setDigit(Slot.Gear, state.gear > 0 ? state.gear : -1);
    wanted[Slot.Neutral] = state.gear > 0 ? 0 : 1;

    let trip = Math.floor(Math.max(0, state.distance) / 100);

    for (let i = 5; i >= 0; i--) {
      this.setDigit(Slot.Odometer + i * 7, trip % 10);
      trip = Math.floor(trip / 10);
    }

    wanted[Slot.Abs] = state.abs > 0.05 && this.clock % 0.24 < 0.15 ? 1 : 0;
    wanted[Slot.Traction] = state.traction > 0.05 && this.clock % 0.24 < 0.15 ? 1 : 0;

    for (let i = 0; i < 3; i++) {
      wanted[Slot.Blot + i] = saturate((broken - 0.3 - i * 0.2) * 5);
    }

    if (broken > 0.15) this.spoil(broken);

    for (let i = 0; i < Slot.Count; i++) {
      cells[i] = damp(cells[i], wanted[i], 22, dt);
    }

    this.fade.value = 1 - 0.06 * glare;
    this.plate.emissiveIntensity = (0.04 + 0.16 * darkness) * (broken > 0.85 ? 0.3 : 1);
  }

  private spoil(broken: number): void {
    const beat = Math.floor(this.clock * 9);

    for (let i = 0; i < Slot.Abs; i++) {
      const fate = (Math.sin(i * 78.233) * 43758.5453) % 1;
      const roll = Math.abs(fate);

      if (roll < broken * 0.4) {
        this.wanted[i] = 0;
      } else if (roll > 1 - broken * 0.45) {
        const flick = Math.abs((Math.sin((i + beat * 3.1) * 12.9898) * 43758.5453) % 1);
        if (flick < 0.45) this.wanted[i] = 0;
      }
    }
  }
}
