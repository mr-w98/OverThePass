import { type Mesh, Vector3 } from 'three';
import { hash2, smoothstep } from '../../../core/math';
import { type Detour, type EventPart, PartName, type RoadEvent } from '../../../road/events/types';
import { SideRoad } from '../SideRoad';
import { Piece } from '../pieces';
import { discShade } from '../shadePatch';
import { EventScene, type Moment, type SceneTools, headingAt, poseOn, returnedLight } from './Scene';

const EAVE = new Vector3(1, 0.56, 0.24);
const EAVE_OUT = 4.36;
const EAVE_HIGH = 3.12;
const EAVE_SPREAD = [-10.2, -5.1, 0, 5.1, 10.2];
const EAVE_POWER = 1.9;
const HELMET_REST = 0.112;
const GLINTS = [new Vector3(-0.6, 0.7, 2.14), new Vector3(0.6, 0.7, 2.14)];
const GLINT_TINT = new Vector3(1, 0.045, 0.02);
const GLINT_POWER = 5.5;

export class ForkScene extends EventScene {
  protected readonly steps = [(): boolean => this.pave(), (): boolean => this.furnish()];

  private readonly road: SideRoad;
  private readonly eaves: Vector3[] = [];
  private readonly glints: Vector3[] = [];
  private readonly stains: Mesh[] = [];
  private readonly point = new Vector3();

  constructor(event: RoadEvent, tools: SceneTools) {
    super(event, tools);
    this.road = new SideRoad(tools.course, event.detour as Detour, tools.side);
    tools.show(this.road.mesh);
  }

  private pave(): boolean {
    this.road.advance(false);

    return this.road.done;
  }

  private furnish(): boolean {
    const { parts } = this.event;
    const find = (name: PartName): EventPart | undefined => parts.find((part) => part.name === name);
    const hall = find(PartName.Hall);
    const helmet = find(PartName.Helmet);
    const wreck = find(PartName.Wreck);
    if (hall) this.lightEaves(hall);
    if (hall && helmet) this.leaveHelmet(hall, helmet);
    if (wreck) this.markWreck(wreck);

    return true;
  }

  private lightEaves(hall: EventPart): void {
    const { course } = this.tools;
    const floor = course.toWorld(hall.s, hall.d, this.point).y;

    for (const along of EAVE_SPREAD) {
      const spot = course.toWorld(hall.s + along, hall.d - this.event.side * EAVE_OUT, new Vector3());
      spot.y = floor + EAVE_HIGH;
      this.eaves.push(spot);
    }
  }

  private leaveHelmet(hall: EventPart, helmet: EventPart): void {
    const { course } = this.tools;
    const { side, seed } = this.event;
    const floor = course.toWorld(hall.s, hall.d, this.point).y + helmet.height;
    course.toWorld(helmet.s, helmet.d, this.point);
    this.point.y = floor;
    this.matrix.makeRotationY(headingAt(course, helmet.s) - side * (Math.PI / 2) + (hash2(seed & 0xffff, 3, 5) - 0.5) * 0.9);
    this.matrix.setPosition(this.point.x, floor + HELMET_REST, this.point.z);
    this.place(Piece.Helmet, this.matrix);

    const damp = this.darken(discShade(0.34, 0.8));
    damp.position.set(this.point.x, floor + 0.012, this.point.z);
    damp.updateMatrix();
    this.stains.push(damp);
  }

  private markWreck(wreck: EventPart): void {
    poseOn(this.tools.course, wreck.s, wreck.d, wreck.turn, 1.2, 0.7, this.matrix);

    for (const glint of GLINTS) {
      this.glints.push(glint.clone().applyMatrix4(this.matrix));
    }
  }

  update({ state }: Moment): void {
    for (const spot of this.eaves) {
      const range = Math.hypot(spot.x - state.position.x, spot.z - state.position.z);
      this.tools.flares.add(spot, 1.7, EAVE, EAVE_POWER * smoothstep(34, 90, range), 0.7);
    }

    for (const glint of this.glints) {
      this.tools.flares.add(glint, 0.42, GLINT_TINT, GLINT_POWER * returnedLight(glint, state), 1.4);
    }
  }

  override shift(dx: number, dy: number, dz: number): void {
    const kept = this.stains.map((stain) => stain.position.clone());
    super.shift(dx, dy, dz);
    this.road.settle();

    this.stains.forEach((stain, i) => {
      stain.position.set(kept[i].x + dx, kept[i].y + dy, kept[i].z + dz);
      stain.updateMatrix();
    });

    for (const spot of [...this.eaves, ...this.glints]) {
      spot.x += dx;
      spot.y += dy;
      spot.z += dz;
    }
  }

  override dispose(): void {
    super.dispose();
    this.road.dispose();
  }
}
