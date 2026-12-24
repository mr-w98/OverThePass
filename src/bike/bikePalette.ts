import { Color, DataTexture, FloatType, NearestFilter, RGBAFormat } from 'three';

export enum Glow {
  None = 0,
  Tail = 1,
  Ring = 2,
  Lamp = 3,
  Mirror = 4,
  Tank = 5,
  Rotor = 6,
  Pipe = 7,
}

interface Finish {
  color: number;
  roughness: number;
  metalness: number;
  grain: number;
  scale: number;
  beads: number;
  coat?: number;
  edge?: number;
  plastic?: number;
  glow?: Glow;
}

const PAINT: Finish = { color: 0x26362b, roughness: 0.42, metalness: 0.25, grain: 0.05, scale: 34, beads: 1, coat: 0.85, edge: 0.12 };

const FINISHES: Finish[] = [
  { ...PAINT, glow: Glow.Tank },
  { color: 0x1b1c1d, roughness: 0.4, metalness: 0.1, grain: 0.1, scale: 74, beads: 0.8, coat: 0.3, edge: 0.7 },
  { color: 0x222324, roughness: 0.62, metalness: 0, grain: 0.42, scale: 82, beads: 0.7, edge: 0.55, plastic: 1 },
  { color: 0x151515, roughness: 0.93, metalness: 0, grain: 0.22, scale: 64, beads: 0.4, edge: 0.2, plastic: 1 },
  { color: 0xb9bbb7, roughness: 0.25, metalness: 1, grain: 0, scale: 20, beads: 0.6, edge: 0.35 },
  { color: 0xcfd2ce, roughness: 0.34, metalness: 1, grain: 0.015, scale: 60, beads: 0.9, edge: 0.4 },
  { color: 0x222426, roughness: 0.36, metalness: 0.62, grain: 0.16, scale: 78, beads: 0.7, edge: 1 },
  { color: 0x2596d2, roughness: 0.28, metalness: 0.55, grain: 0.03, scale: 60, beads: 0.7, edge: 0.6 },
  { color: 0xd6d9d9, roughness: 0.1, metalness: 1, grain: 0, scale: 20, beads: 0.5 },
  { color: 0x141516, roughness: 0.26, metalness: 0.4, grain: 0.06, scale: 20, beads: 0.7, coat: 0.5, edge: 0.6 },
  { color: 0x4b4f52, roughness: 0.55, metalness: 0.6, grain: 0.85, scale: 21, beads: 0.35, edge: 0.55 },
  { color: 0xa39786, roughness: 0.26, metalness: 1, grain: 0.05, scale: 20, beads: 0.2, glow: Glow.Pipe },
  { color: 0x9c1f12, roughness: 0.4, metalness: 0.1, grain: 0.1, scale: 20, beads: 0.4, coat: 0.6, edge: 0.4 },
  { color: 0x5a3018, roughness: 0.52, metalness: 0, grain: 1.1, scale: 11, beads: 0.9, plastic: 1 },
  { color: 0x232527, roughness: 0.5, metalness: 0, grain: 0.22, scale: 90, beads: 0.9, plastic: 1, edge: 0.4 },
  { color: 0x050505, roughness: 0.92, metalness: 0, grain: 0, scale: 20, beads: 0, plastic: 1 },
  { color: 0xc6c9c2, roughness: 0.7, metalness: 0, grain: 0, scale: 20, beads: 0, plastic: 1 },
  { color: 0xb8231c, roughness: 0.38, metalness: 0, grain: 0.05, scale: 80, beads: 0.7, plastic: 1, edge: 0.3 },
  { color: 0x4a0f0c, roughness: 0.3, metalness: 0, grain: 0, scale: 20, beads: 0, plastic: 1 },
  { color: 0xe06a10, roughness: 0.14, metalness: 0, grain: 0, scale: 20, beads: 0.7, coat: 0.8, plastic: 1 },
  { color: 0xb8602a, roughness: 0.6, metalness: 0, grain: 0.2, scale: 30, beads: 0.4, plastic: 1 },
  { color: 0x4a4c4d, roughness: 0.6, metalness: 0, grain: 0.4, scale: 28, beads: 0.6, plastic: 1 },
  { color: 0x6b3a08, roughness: 0.1, metalness: 0, grain: 0, scale: 20, beads: 0.2, coat: 1, plastic: 1 },
  { color: 0x131415, roughness: 0.7, metalness: 0, grain: 0.12, scale: 70, beads: 0.5, plastic: 1 },
  { color: 0x161617, roughness: 0.88, metalness: 0, grain: 0.8, scale: 14, beads: 0.15, plastic: 1 },
  { color: 0x4d443a, roughness: 0.36, metalness: 0.65, grain: 0.2, scale: 26, beads: 0.6, coat: 0.45, edge: 0.4 },
  { color: 0x9da0a0, roughness: 0.36, metalness: 1, grain: 0.18, scale: 24, beads: 0.6, edge: 0.3 },
  { color: 0x666b6e, roughness: 0.4, metalness: 0.8, grain: 0.35, scale: 23, beads: 0.5, edge: 0.8 },
  { color: 0x74787a, roughness: 0.42, metalness: 0.85, grain: 0.3, scale: 23, beads: 0.3, edge: 1 },
  { color: 0xaeb0ae, roughness: 0.3, metalness: 1, grain: 0, scale: 20, beads: 0.2, glow: Glow.Rotor },
  { color: 0x6e6a62, roughness: 0.42, metalness: 1, grain: 0.1, scale: 20, beads: 0.1 },
  { color: 0x2a2b2c, roughness: 0.55, metalness: 0.7, grain: 0, scale: 20, beads: 0.1 },
  { color: 0x7d7f80, roughness: 0.3, metalness: 1, grain: 0.1, scale: 22, beads: 0.5, edge: 0.3 },
  { color: 0xaaa69c, roughness: 0.33, metalness: 1, grain: 0.1, scale: 22, beads: 0.5 },
  { color: 0x7a0c08, roughness: 0.12, metalness: 0, grain: 0, scale: 20, beads: 0.6, coat: 1, plastic: 1, glow: Glow.Tail },
  { color: 0xb01208, roughness: 0.3, metalness: 0, grain: 0, scale: 20, beads: 0, plastic: 1, glow: Glow.Tail },
  { color: 0xd4d8d8, roughness: 0.3, metalness: 0, grain: 0, scale: 20, beads: 0, plastic: 1, glow: Glow.Ring },
  { color: 0x9aa2aa, roughness: 0.05, metalness: 0, grain: 0, scale: 20, beads: 0, coat: 1, plastic: 1, glow: Glow.Lamp },
  { color: 0xc4c8ca, roughness: 0.12, metalness: 1, grain: 0, scale: 20, beads: 0 },
  { color: 0xd8dcdc, roughness: 0.06, metalness: 1, grain: 0, scale: 20, beads: 0.42, glow: Glow.Mirror },
  { color: 0xb7a68a, roughness: 0.75, metalness: 0, grain: 0, scale: 20, beads: 0, plastic: 1 },
  { color: 0x241d18, roughness: 0.5, metalness: 0, grain: 0.7, scale: 14, beads: 0.6, plastic: 1 },
  { ...PAINT },
  { color: 0xc9bd9c, roughness: 0.4, metalness: 0, grain: 0.04, scale: 24, beads: 0.8, coat: 0.6, plastic: 1 },
  { color: 0x171816, roughness: 0.6, metalness: 0, grain: 0, scale: 20, beads: 0.3, plastic: 1 },
  { color: 0xc8cbc6, roughness: 0.46, metalness: 0, grain: 0.05, scale: 24, beads: 0.7, plastic: 1 },
  { color: 0x9c6d2c, roughness: 0.34, metalness: 0.9, grain: 0.12, scale: 24, beads: 0.5, edge: 0.4 },
  { color: 0x1c1d1f, roughness: 0.36, metalness: 0.5, grain: 0.1, scale: 24, beads: 0.5, coat: 0.4, edge: 0.7 },
  { color: 0xa9abaa, roughness: 0.28, metalness: 1, grain: 0, scale: 20, beads: 0.2 },
  { color: 0x141415, roughness: 0.72, metalness: 0, grain: 0.35, scale: 22, beads: 0.3, plastic: 1 },
  { ...PAINT },
  { ...PAINT },
];

const SLOTS = 64;

export const PAINT_SLOT = 0;

export const createPalette = (): DataTexture => {
  const data = new Float32Array(SLOTS * 3 * 4);
  const tint = new Color();

  FINISHES.forEach((finish, slot) => {
    tint.set(finish.color);
    data.set([tint.r, tint.g, tint.b, finish.roughness], slot * 4);
    data.set([finish.metalness, finish.grain, finish.scale, finish.beads], (SLOTS + slot) * 4);
    data.set([finish.coat ?? 0, finish.edge ?? 0, finish.plastic ?? 0, finish.glow ?? Glow.None], (SLOTS * 2 + slot) * 4);
  });

  const texture = new DataTexture(data, SLOTS, 3, RGBAFormat, FloatType);
  texture.minFilter = NearestFilter;
  texture.magFilter = NearestFilter;
  texture.needsUpdate = true;

  return texture;
};
