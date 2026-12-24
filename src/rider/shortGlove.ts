import { BufferAttribute, BufferGeometry, Vector3 } from 'three';
import { clamp, lerp, smoothstep } from '../core/math';
import { type RigSource, toSide } from './riderRigData';

const CUFF_U = 0.6807;
const CUFF_V = 0.393;
const STRAP_U = 0.831;
const TURNS = 24;
const ROWS = 14;
const ROW_FROM = -0.01;
const ROW_STEP = 0.01;
const SLEEVE = 0.0272;
const SLEEVE_REACH = 0.06;
const PADDING = 0.0012;
const LINING = 0.0032;
const FLARE_FROM = 0.043;
const FLARE_TO = 0.056;
const FLARE_MARGIN = 0.0006;
const HIDDEN = 0.062;
const COVERED = 0.012;
const DARK: [u: number, v: number] = [0.95, 0.2];

interface Wrist {
  origin: Vector3;
  axis: Vector3;
  up: Vector3;
  side: Vector3;
}

interface Spot {
  along: number;
  turn: number;
  range: number;
}

const wristOf = (rig: RigSource, right: boolean): Wrist => {
  const origin = toSide(rig.left.wrist, right);
  const axis = toSide(rig.left.elbow, right).sub(origin).normalize();
  const up = toSide(rig.left.dorsal, right);
  up.addScaledVector(axis, -up.dot(axis)).normalize();

  return { origin, axis, up, side: new Vector3().crossVectors(axis, up) };
};

const locate = (wrist: Wrist, point: Vector3, out: Spot): Spot => {
  const x = point.x - wrist.origin.x;
  const y = point.y - wrist.origin.y;
  const z = point.z - wrist.origin.z;
  const up = x * wrist.up.x + y * wrist.up.y + z * wrist.up.z;
  const side = x * wrist.side.x + y * wrist.side.y + z * wrist.side.z;
  out.along = x * wrist.axis.x + y * wrist.axis.y + z * wrist.axis.z;
  out.turn = ((Math.atan2(side, up) / (Math.PI * 2) + 1) % 1) * TURNS;
  out.range = Math.hypot(up, side);

  return out;
};

class RadiusMap {
  private readonly cells = new Float32Array(TURNS * ROWS);

  narrow(spot: Spot): void {
    const row = Math.floor((spot.along - ROW_FROM) / ROW_STEP);
    if (row < 0 || row >= ROWS) return;

    const cell = row * TURNS + (Math.floor(spot.turn) % TURNS);
    this.cells[cell] = this.cells[cell] > 0 ? Math.min(this.cells[cell], spot.range) : spot.range;
  }

  widen(spot: Spot): void {
    const row = Math.floor((spot.along - ROW_FROM) / ROW_STEP);
    if (row < 0 || row >= ROWS) return;

    const cell = row * TURNS + (Math.floor(spot.turn) % TURNS);
    this.cells[cell] = Math.max(this.cells[cell], spot.range);
  }

  fill(): void {
    for (let pass = 0; pass < TURNS; pass++) {
      const before = this.cells.slice();

      for (let row = 0; row < ROWS; row++) {
        for (let turn = 0; turn < TURNS; turn++) {
          const cell = row * TURNS + turn;
          if (before[cell] > 0) continue;

          const left = before[row * TURNS + ((turn + TURNS - 1) % TURNS)];
          const right = before[row * TURNS + ((turn + 1) % TURNS)];
          this.cells[cell] = left > 0 && right > 0 ? (left + right) / 2 : Math.max(left, right);
        }
      }
    }

    for (let row = 1; row < ROWS; row++) {
      for (let turn = 0; turn < TURNS; turn++) {
        if (this.cells[row * TURNS + turn] === 0) this.cells[row * TURNS + turn] = this.cells[(row - 1) * TURNS + turn];
      }
    }
  }

  at(spot: Spot): number {
    const row = clamp((spot.along - ROW_FROM) / ROW_STEP - 0.5, 0, ROWS - 1.001);
    const turn = (spot.turn - 0.5 + TURNS) % TURNS;
    const r = Math.floor(row);
    const t = Math.floor(turn);
    const next = (t + 1) % TURNS;
    const low = lerp(this.cells[r * TURNS + t], this.cells[r * TURNS + next], turn - t);
    const high = lerp(this.cells[(r + 1) * TURNS + t], this.cells[(r + 1) * TURNS + next], turn - t);

    return lerp(low, high, row - r);
  }
}

export const createShortGlove = (source: BufferGeometry, jacket: BufferGeometry, rig: RigSource): BufferGeometry => {
  const position = source.getAttribute('position');
  const normal = source.getAttribute('normal');
  const uv = source.getAttribute('uv');
  const count = position.count;
  const wrists = [wristOf(rig, false), wristOf(rig, true)];
  const cuffs = [new RadiusMap(), new RadiusMap()];
  const hands = [new RadiusMap(), new RadiusMap()];
  const sleeves = [new RadiusMap(), new RadiusMap()];
  const points = new Float32Array(count * 3);
  const faces = new Float32Array(count * 3);
  const reach = new Float32Array(count);
  const map = new Float32Array(count * 2);
  const point = new Vector3();
  const face = new Vector3();
  const spoke = new Vector3();
  const spot: Spot = { along: 0, turn: 0, range: 0 };
  const isCuff = (i: number): boolean => uv.getX(i) > CUFF_U && uv.getY(i) > CUFF_V;
  const isStrap = (i: number): boolean => uv.getX(i) > STRAP_U && uv.getY(i) <= CUFF_V;
  const isTube = (i: number): boolean => uv.getX(i) > CUFF_U && uv.getX(i) <= STRAP_U && uv.getY(i) <= CUFF_V;

  for (let i = 0; i < count; i++) {
    const side = position.getX(i) > 0 ? 1 : 0;
    locate(wrists[side], point.fromBufferAttribute(position, i), spot);
    if (isCuff(i)) cuffs[side].widen(spot);
    else if (!isStrap(i)) hands[side].widen(spot);
  }

  const cloth = jacket.getAttribute('position');

  for (let i = 0; i < cloth.count; i++) {
    const side = cloth.getX(i) > 0 ? 1 : 0;
    locate(wrists[side], point.fromBufferAttribute(cloth, i), spot);
    if (spot.range < SLEEVE_REACH) sleeves[side].narrow(spot);
  }

  for (const radii of [...cuffs, ...hands, ...sleeves]) {
    radii.fill();
  }

  for (let i = 0; i < count; i++) {
    const cuff = isCuff(i);
    let dark = false;
    point.fromBufferAttribute(position, i);
    face.fromBufferAttribute(normal, i);

    if (cuff || isStrap(i)) {
      const side = point.x > 0 ? 1 : 0;
      const wrist = wrists[side];
      locate(wrist, point, spot);
      const rest = lerp(Math.min(hands[side].at(spot), 0.034) + PADDING, SLEEVE, smoothstep(0.022, 0.037, spot.along));
      const slack = Math.max(0, cuffs[side].at(spot) - rest);
      spoke.copy(point).sub(wrist.origin);
      spoke.addScaledVector(wrist.axis, -spoke.dot(wrist.axis)).divideScalar(Math.max(spot.range, 1e-4));
      const flare = cuff ? Math.max(0, sleeves[side].at(spot) - FLARE_MARGIN - rest) * smoothstep(FLARE_FROM, FLARE_TO, spot.along) : 0;
      const kept = Math.max(spot.range - slack, 0.008) + flare;
      point.addScaledVector(spoke, kept - spot.range);
      face.addScaledVector(wrist.axis, -0.75 * face.dot(wrist.axis)).normalize();
      reach[i] = cuff ? spot.along : 0;
    } else if (isTube(i)) {
      const side = point.x > 0 ? 1 : 0;
      const wrist = wrists[side];
      locate(wrist, point, spot);
      const rest = lerp(spot.range, SLEEVE - LINING, smoothstep(0.013, 0.026, spot.along));
      spoke.copy(point).sub(wrist.origin);
      spoke.addScaledVector(wrist.axis, -spoke.dot(wrist.axis)).divideScalar(Math.max(spot.range, 1e-4));
      point.addScaledVector(spoke, Math.min(0, rest - spot.range));
      dark = spot.along > COVERED;
    }

    point.toArray(points, i * 3);
    face.toArray(faces, i * 3);
    map[i * 2] = dark ? DARK[0] : uv.getX(i);
    map[i * 2 + 1] = dark ? DARK[1] : uv.getY(i);
  }

  const index = source.getIndex()!;
  const triangles: number[] = [];

  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i);
    const b = index.getX(i + 1);
    const c = index.getX(i + 2);
    if (Math.min(reach[a], reach[b], reach[c]) < HIDDEN) triangles.push(a, b, c);
  }

  const short = new BufferGeometry();

  for (const name of Object.keys(source.attributes)) {
    short.setAttribute(name, source.getAttribute(name));
  }

  short.setAttribute('position', new BufferAttribute(points, 3));
  short.setAttribute('normal', new BufferAttribute(faces, 3));
  short.setAttribute('uv', new BufferAttribute(map, 2));
  short.setIndex(triangles);

  return short;
};
