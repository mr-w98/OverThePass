import { Matrix4, Mesh, type ShaderMaterial, Vector3, type Vector4 } from 'three';
import { hash2, smoothstep } from '../../../core/math';
import { type EventPart, PartName, type RoadEvent } from '../../../road/events/types';
import { ROAD_COLUMNS } from '../../../road/roadJobs';
import { ROAD } from '../../../road/course';
import { FLASH } from '../../sound/RoadVoice';
import { SurfaceGrid } from '../SurfaceGrid';
import { Piece } from '../pieces';
import { drapeShade } from '../shadePatch';
import { EventScene, type Moment, type SceneTools, poseOn } from './Scene';

const AXLE = 1.37;
const TRACK = 0.8;
const HINGE = new Vector3(0.74, 0, 2.3);
const HOOK = new Vector3(0.42, 1.94, 1.1);
const LAMPS = [new Vector3(-0.865, 1.16, 2.36), new Vector3(0.865, 1.16, 2.36), new Vector3(-0.85, 0.695, -2.4), new Vector3(0.85, 0.695, -2.4)];
const AMBER = new Vector3(1, 0.4, 0.045);
const REACH = 78;
const BEHIND = 26;
const GLOW = 1.15;
const PLATE = 47;
const PAINTS: readonly (readonly [number, number, number])[] = [
  [0.5, 0.48, 0.4],
  [0.3, 0.37, 0.4],
  [0.4, 0.43, 0.34],
];

export class VanScene extends EventScene {
  protected readonly steps = [(): boolean => this.park(), (): boolean => this.layStreak(), (): boolean => this.ground()];

  private readonly body: EventPart;
  private readonly pose = new Matrix4();
  private readonly turned = new Matrix4();
  private readonly spots = LAMPS.map((spot) => spot.clone());
  private readonly middle = new Vector3();
  private readonly swinging: number;
  private streak: Mesh | null = null;
  private streakMaterial: ShaderMaterial | null = null;
  private grid: SurfaceGrid | null = null;
  private door = -1;
  private hazard = -1;
  private level = 0;
  private lastSwing = NaN;

  constructor(event: RoadEvent, tools: SceneTools) {
    super(event, tools);
    this.body = event.parts.find(({ name }) => name === PartName.VanBody) as EventPart;
    this.swinging = event.side;
  }

  private park(): boolean {
    const { s, d, turn } = this.body;
    const { course, pieces } = this.tools;
    poseOn(course, s, d, turn, AXLE, TRACK, this.pose);
    const van = this.place(Piece.Van, this.pose);
    const paint = PAINTS[Math.floor(hash2(this.event.seed & 0xffff, 5, 71) * PAINTS.length) % PAINTS.length];
    const shut = this.swinging < 0 ? Piece.DoorLeft : Piece.DoorRight;
    const open = this.swinging < 0 ? Piece.DoorRight : Piece.DoorLeft;
    const still = this.place(shut, this.hinged(this.swinging, 0));
    this.door = this.place(open, this.hinged(-this.swinging, 0.96));
    this.hazard = this.place(Piece.Hazard, this.pose);
    this.turned.makeTranslation(-this.swinging * HOOK.x, HOOK.y, HOOK.z);
    this.place(Piece.Coat, this.matrix.multiplyMatrices(this.pose, this.turned));

    for (const slot of [van, still, this.door]) {
      pieces.setLook(slot, paint[0], paint[1], paint[2], 1 + 4 * PLATE);
    }

    this.locate();

    return true;
  }

  private hinged(side: number, swing: number): Matrix4 {
    this.turned.makeRotationY(swing * side);
    this.turned.setPosition(side * HINGE.x, 0, HINGE.z);

    return this.matrix.multiplyMatrices(this.pose, this.turned);
  }

  private locate(): void {
    LAMPS.forEach((spot, i) => {
      this.spots[i].copy(spot).applyMatrix4(this.pose);
    });
    this.middle.addVectors(this.spots[0], this.spots[1]).multiplyScalar(0.5);
  }

  private layStreak(): boolean {
    const { course } = this.tools;
    this.grid ??= new SurfaceGrid(course, {
      rows: REACH + BEHIND + 1,
      columns: ROAD_COLUMNS.length,
      step: 1,
      start: Math.floor(this.body.s) - REACH,
      extras: [{ name: 'aPlace', width: 4 }],
      lateral(_s, column) {
        return ROAD_COLUMNS[column] * ROAD.halfPaved;
      },
      lift() {
        return 0.002;
      },
      fill(s, d, vertex, [place]) {
        place.set([d, s % 4096, 0, 0], vertex * 4);
      },
    });
    if (!this.grid.advance() || !this.grid.geometry) return false;

    this.streakMaterial = this.tools.createStreak();
    this.streak = this.attach(new Mesh(this.grid.geometry, this.streakMaterial));
    this.origin.copy(this.grid.origin);
    this.shift(0, 0, 0);
    this.streak.renderOrder = 4;

    return true;
  }

  private ground(): boolean {
    const { s, d, turn } = this.body;
    this.darken(drapeShade(this.tools.course, this.origin, { s, d, turn, halfLength: 2.1, halfWidth: 0.72, soft: 0.75, dark: 0.9 }));

    return true;
  }

  update({ live, weather, dt }: Moment): void {
    const { pieces, glows, flares } = this.tools;
    if (this.door < 0) return;

    const swing = live?.swing ?? 0.96;

    if (Math.abs(swing - this.lastSwing) > 0.0005 || Number.isNaN(this.lastSwing)) {
      this.lastSwing = swing;
      pieces.setMatrix(this.door, this.hinged(-this.swinging, swing));
    }

    const goal = Math.floor((live?.time ?? 0) / FLASH) % 2 === 0 ? 1 : 0;
    this.level += (goal - this.level) * (1 - Math.exp(-(goal > this.level ? 26 : 15) * Math.max(dt, 1e-3)));
    const level = this.level < 0.02 ? 0 : this.level;
    pieces.show(this.hazard, level > 0);
    if (level > 0) pieces.setLook(this.hazard, 1, 1, 1, 0.15 + 3.2 * level);

    glows.add(this.middle, GLOW * level, AMBER, 1);

    this.spots.forEach((spot, i) => {
      flares.add(spot, i < 2 ? 2 : 1.4, AMBER, level * (i < 2 ? 5.2 : 3.4), 1);
    });

    if (!this.streak || !this.streakMaterial) return;

    const lights = this.streakMaterial.uniforms.uLights.value as Vector4[];
    this.streak.visible = level > 0;

    for (let i = 0; i < 2; i++) {
      const spot = this.spots[i];
      lights[i].set(spot.x, spot.y, spot.z, level * smoothstep(0, 0.3, weather.film));
    }
  }

  override shift(dx: number, dy: number, dz: number): void {
    super.shift(dx, dy, dz);
    const e = this.pose.elements;
    e[12] += dx;
    e[13] += dy;
    e[14] += dz;
    this.locate();
  }

  override dispose(): void {
    super.dispose();
    this.streakMaterial?.dispose();
  }
}
