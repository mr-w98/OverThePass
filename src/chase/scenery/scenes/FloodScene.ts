import { Matrix4, Mesh, Quaternion, Vector3 } from 'three';
import { Random, clamp, hash2, lerp, smoothstep } from '../../../core/math';
import { createFrame } from '../../../road/course';
import { type EventPart, type Flood, PartName } from '../../../road/events/types';
import { LitterBed } from '../Litter';
import { RunOff } from '../RunOff';
import { SurfaceGrid } from '../SurfaceGrid';
import { Piece } from '../pieces';
import { EventScene, type Moment, headingAt } from './Scene';

const STEP = 0.4;
const COLUMNS = 46;
const REACH = 7.6;
const PEBBLES = [Piece.PebbleA, Piece.PebbleB, Piece.PebbleC, Piece.PebbleD];
const WASHED = 34;
const JAMS = [
  { into: 2.4, out: 5.45, scale: 1.05 },
  { into: -2.6, out: 5.7, scale: 0.72 },
];
const TRAIL = 88;
const SILT = 950;
const SILT_TINTS: readonly (readonly [number, number, number])[] = [
  [0.3, 0.26, 0.2],
  [0.22, 0.18, 0.13],
  [0.38, 0.35, 0.3],
  [0.13, 0.1, 0.07],
];
const SPLASH_REACH = 120;
const SPLASH_PAUSE = 0.16;

export class FloodScene extends EventScene {
  protected readonly steps = [(): boolean => this.pour(), (): boolean => this.wash(), (): boolean => this.gush(), (): boolean => this.trickle(), (): boolean => this.silt()];

  private readonly random = new Random(this.event.seed & 0xffffff);
  private readonly spot = new Vector3();
  private grid: SurfaceGrid | null = null;
  private gutter: SurfaceGrid | null = null;
  private bed: LitterBed | null = null;
  private wait = 0;
  private readonly run = this.runOff();

  private runOff(): RunOff {
    const ditch = this.event.parts.find(({ name }) => name === PartName.Ditch) as EventPart;

    return new RunOff(this.tools.course, {
      seed: this.event.seed & 0xffffff,
      side: Math.sign(ditch.d),
      top: 21,
      gullies: [
        { s: ditch.s - 1.4, half: 1.5 },
        { s: ditch.s + 1.5, half: 1.8 },
      ],
      pause: 0.13,
      force: 1.5,
    });
  }

  private gush(): boolean {
    const mesh = this.run.advance(this.tools.water);
    if (!mesh) return false;

    this.attachAt(mesh, this.run.grid.origin);

    return true;
  }

  private get uphill(): number {
    return Math.sign((this.event.parts.find(({ name }) => name === PartName.Ditch) as EventPart).d);
  }

  private trickle(): boolean {
    const { course, water } = this.tools;
    const { from } = this.event.flood as Flood;
    const side = this.uphill;
    const start = from - TRAIL;
    const frame = createFrame();
    const seed = this.event.seed & 0xffff;
    const towardsRider = course.toWorld(from, 0, this.spot).y > course.toWorld(start, 0, new Vector3()).y;
    this.gutter ??= new SurfaceGrid(course, {
      rows: TRAIL + 3,
      columns: 9,
      step: 1,
      start,
      extras: [{ name: 'aFlow', width: 4 }],
      lateral(s, column) {
        const wander = 0.34 * Math.sin(s * 0.13 + seed) + 0.2 * Math.sin(s * 0.31 + seed * 2);

        return side * (lerp(3.05, 4.5, column / 8) + wander * smoothstep(from + 2, from - 14, s));
      },
      lift() {
        return 0.006;
      },
      fill(s, d, vertex, [flow]) {
        const along = towardsRider ? from + 6 - s : s - start;
        const across = Math.abs(((vertex % 9) - 4) / 4);
        const near = smoothstep(start, from - 10, s);
        flow.set([d * side, along, 4 + clamp((1 - across ** 1.5) * lerp(0.45, 1, near), 0, 1), course.frameAt(s, frame).yaw], vertex * 4);
      },
    });
    if (!this.gutter.advance() || !this.gutter.geometry) return false;

    this.attachAt(new Mesh(this.gutter.geometry, water), this.gutter.origin).renderOrder = 4;

    return true;
  }

  private silt(): boolean {
    const { from } = this.event.flood as Flood;
    const side = this.uphill;
    this.bed ??= new LitterBed(this.tools.course, this.origin, {
      seed: this.event.seed & 0xffffff,
      count: SILT,
      tints: SILT_TINTS,
      small: 0.008,
      large: 0.034,
      lay(random) {
        const s = from + 1 - TRAIL * random.next() ** 1.5;

        return { s, d: side * lerp(4.5, -2.6, random.next() ** 2.2) };
      },
    });
    const mesh = this.bed.advance(this.tools.litter);
    if (!mesh) return false;

    this.attach(mesh);

    return true;
  }

  private pour(): boolean {
    const { course, water } = this.tools;
    const flood = this.event.flood as Flood;
    const frame = createFrame();
    this.grid ??= new SurfaceGrid(course, {
      rows: Math.ceil((flood.to - flood.from) / STEP) + 1,
      columns: COLUMNS,
      step: STEP,
      start: flood.from,
      extras: [{ name: 'aFlow', width: 4 }],
      lateral(_s, column) {
        return lerp(REACH, -REACH, column / (COLUMNS - 1));
      },
      lift(s, d) {
        return Math.max(0.003, flood.depthAt(s, d)) + 0.012 * smoothstep(3.9, 5, Math.abs(d));
      },
      fill(s, d, vertex, [flow]) {
        flow.set([s - flood.from, d * flood.flow, flood.depthAt(s, d), course.frameAt(s, frame).yaw], vertex * 4);
      },
    });
    if (!this.grid.advance() || !this.grid.geometry) return false;

    const mesh = this.attachAt(new Mesh(this.grid.geometry, water), this.grid.origin);
    mesh.renderOrder = 4;

    return true;
  }

  private wash(): boolean {
    const { course } = this.tools;
    const seed = this.event.seed & 0xffff;
    const flood = this.event.flood as Flood;
    const ditch = this.event.parts.find(({ name }) => name === PartName.Ditch) as EventPart;
    const side = Math.sign(ditch.d);
    const point = new Vector3();
    const turn = new Matrix4();
    const spin = new Quaternion();
    const size = new Vector3();
    const roll = (i: number, salt: number): number => hash2(seed + i, salt, 57);

    for (const [i, shift] of [-0.9, 1.5].entries()) {
      course.toWorld(ditch.s + shift, side * lerp(4.9, 6.3, i), point);
      turn.makeRotationY(roll(i, 1) * 6);
      turn.setPosition(point.x, point.y - 0.07, point.z);
      this.place(Piece.Rubble, this.matrix.copy(turn).scale(size.set(0.75, 0.6, 0.75)));
    }

    for (const [i, { into, out, scale }] of JAMS.entries()) {
      const s = into >= 0 ? flood.from + into : flood.to + into;
      course.toWorld(s, flood.deepSide * out, point);
      turn.makeRotationY(headingAt(course, s) + (roll(i, 11) - 0.5) * 0.7);
      turn.setPosition(point.x, point.y - 0.04, point.z);
      this.place(Piece.Drift, this.matrix.copy(turn).scale(size.setScalar(scale)));
    }

    for (let i = 0; i < WASHED; i++) {
      const down = roll(i, 2) ** 1.5;
      const d = side * lerp(4.9, -4.4, down);
      const s = ditch.s + (roll(i, 3) - 0.5) * lerp(4.5, flood.to - flood.from - 5, down);
      const radius = lerp(0.075, 0.018, down) * lerp(0.6, 1.25, roll(i, 4));
      course.toWorld(s, d, point);
      point.y += radius * 0.35;
      spin.setFromAxisAngle(size.set(roll(i, 5) - 0.5, roll(i, 6) - 0.5, roll(i, 7) - 0.5).normalize(), roll(i, 8) * 6);
      this.place(PEBBLES[i % PEBBLES.length], this.matrix.compose(point, spin, size.setScalar(radius)));
    }

    return true;
  }

  update({ state, dt }: Moment): void {
    const flood = this.event.flood as Flood;
    this.run.spray(this.tools.spatter, state.s, dt);
    const near = state.s > flood.from - SPLASH_REACH && state.s < flood.to + 40;
    if (!near || dt <= 0) return;

    this.wait -= dt;
    if (this.wait > 0) return;

    this.wait = SPLASH_PAUSE * (0.6 + 0.8 * this.random.next());
    const s = lerp(flood.from + 3, flood.to - 3, this.random.next());
    const d = flood.deepSide * this.random.range(0.2, 3.4);
    const depth = flood.depthAt(s, d);
    if (depth < 0.03) return;

    this.tools.course.toWorld(s, d, this.spot);
    this.spot.y += depth;
    this.tools.spatter.throw(this.spot, 0.45, this.random.range(0.2, 0.65));
  }
}
