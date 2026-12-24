import type { BufferGeometry, ShaderMaterial } from 'three';
import { InstancePool, type Stream } from './InstancePool';

const STREAMS: readonly Stream[] = [
  { name: 'iPlace', width: 4 },
  { name: 'iShape', width: 4 },
  { name: 'iFade', width: 4 },
];
const WHOLE = 2;

export class Batch extends InstancePool {
  constructor(source: BufferGeometry, material: ShaderMaterial, capacity: number, end = Infinity) {
    super(source, end, material, STREAMS, capacity);
  }

  push(data: Float32Array, from: number, x: number, z: number, fade: number, spread: number, cut = WHOLE, rest = 1): void {
    const at = this.claim() * 4;
    const [place, shape, look] = this.arrays;
    place[at] = data[from] + x;
    place[at + 1] = data[from + 1];
    place[at + 2] = data[from + 2] + z;
    place[at + 3] = data[from + 3];
    shape[at] = data[from + 4];
    shape[at + 1] = data[from + 5];
    shape[at + 2] = data[from + 6];
    shape[at + 3] = data[from + 7];
    look[at] = fade;
    look[at + 1] = spread;
    look[at + 2] = cut;
    look[at + 3] = rest;
  }
}
