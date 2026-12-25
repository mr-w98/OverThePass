import { BufferAttribute, BufferGeometry, Sphere, Vector3 } from 'three';
import { smoothstep } from '../../core/math';
import type { Course } from '../../road/course';

const CELLS = 10;

export interface Footprint {
  readonly s: number;
  readonly d: number;
  readonly turn: number;
  readonly halfLength: number;
  readonly halfWidth: number;
  readonly soft: number;
  readonly dark: number;
}

const spot = new Vector3();

export const shadeGeometry = (positions: Float32Array, shades: Float32Array, index: Uint16Array): BufferGeometry => {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('aShade', new BufferAttribute(shades, 1));
  geometry.setIndex(new BufferAttribute(index, 1));

  return geometry;
};

const gridIndex = (cells: number): Uint16Array => {
  const index = new Uint16Array(cells * cells * 6);
  let at = 0;

  for (let i = 0; i < cells; i++) {
    for (let k = 0; k < cells; k++) {
      const a = i * (cells + 1) + k;
      index.set([a, a + cells + 1, a + 1, a + 1, a + cells + 1, a + cells + 2], at);
      at += 6;
    }
  }

  return index;
};

export const drapeShade = (course: Course, origin: Vector3, print: Footprint): BufferGeometry => {
  const side = CELLS + 1;
  const positions = new Float32Array(side * side * 3);
  const shades = new Float32Array(side * side);
  const cos = Math.cos(print.turn);
  const sin = Math.sin(print.turn);
  const spanLong = print.halfLength + print.soft;
  const spanWide = print.halfWidth + print.soft;
  let radius = 0;

  for (let i = 0; i < side; i++) {
    for (let k = 0; k < side; k++) {
      const along = ((i / CELLS) * 2 - 1) * spanLong;
      const across = ((k / CELLS) * 2 - 1) * spanWide;
      course.toWorld(print.s + along * cos - across * sin, print.d + along * sin + across * cos, spot);
      const at = i * side + k;
      const x = spot.x + course.origin.x - origin.x;
      const y = spot.y + 0.012 - origin.y;
      const z = spot.z + course.origin.z - origin.z;
      positions.set([x, y, z], at * 3);
      const away = Math.hypot(Math.max(0, Math.abs(along) - print.halfLength), Math.max(0, Math.abs(across) - print.halfWidth));
      shades[at] = print.dark * (1 - smoothstep(0, print.soft, away));
      radius = Math.max(radius, Math.hypot(x, y, z));
    }
  }

  const geometry = shadeGeometry(positions, shades, gridIndex(CELLS));
  geometry.boundingSphere = new Sphere(new Vector3(), radius);

  return geometry;
};

export const discShade = (radius: number, dark: number): BufferGeometry => {
  const side = CELLS + 1;
  const positions = new Float32Array(side * side * 3);
  const shades = new Float32Array(side * side);

  for (let i = 0; i < side; i++) {
    for (let k = 0; k < side; k++) {
      const x = (i / CELLS) * 2 - 1;
      const z = (k / CELLS) * 2 - 1;
      const at = i * side + k;
      positions.set([x * radius, 0, z * radius], at * 3);
      shades[at] = dark * (1 - smoothstep(0.35, 1, Math.hypot(x, z)));
    }
  }

  const geometry = shadeGeometry(positions, shades, gridIndex(CELLS));
  geometry.computeBoundingSphere();

  return geometry;
};
