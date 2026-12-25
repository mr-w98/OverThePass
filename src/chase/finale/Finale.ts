import type { Object3D } from 'three';
import { type Quality, RideMode, type Shiftable } from '../../core/types';
import type { Vehicle } from '../../game/Vehicle';
import type { Creature } from '../creature/Creature';
import type { BeatCue } from '../hunt/types';
import type { Ending, FinaleScene } from './Ending';
import { loadFallEnding } from './fall/FallEnding';
import { loadRideEnding } from './ride/RideEnding';

export type { FinaleScene } from './Ending';

export class Finale implements Shiftable {
  readonly cues: BeatCue[] = [];
  private active: Ending | null = null;
  private serial = 0;

  static async load(quality: Quality): Promise<Finale> {
    const [riding, fallen] = await Promise.all([loadRideEnding(quality), loadFallEnding(quality)]);

    return new Finale(riding, fallen);
  }

  private constructor(private readonly riding: Ending, private readonly fallen: Ending) {}

  get running(): boolean {
    return this.active?.running ?? false;
  }

  get done(): boolean {
    return this.active?.done ?? false;
  }

  get clock(): number {
    return this.active?.clock ?? -1;
  }

  get dark(): number {
    return this.active?.dark ?? 0;
  }

  get pace(): number | null {
    return this.active?.pace ?? null;
  }

  get sealed(): number {
    return this.active?.sealed ?? 0;
  }

  get bodies(): Object3D[] {
    return [...new Set([...this.riding.bodies, ...this.fallen.bodies])];
  }

  rehearse(creature: Creature, vehicle: Vehicle): void {
    this.riding.rehearse(creature, vehicle);
    this.fallen.rehearse(creature, vehicle);
  }

  begin(scene: FinaleScene): void {
    this.active = scene.state.mode === RideMode.Riding ? this.riding : this.fallen;
    this.active.begin(scene);
    this.gather();
  }

  update(scene: FinaleScene, dt: number): void {
    this.active?.update(scene, dt);
    this.gather();
  }

  private gather(): void {
    const { active, cues } = this;
    if (!active) return;

    for (const cue of active.cues) {
      cues.push({ ...cue, id: ++this.serial });
    }

    active.cues.length = 0;
  }

  skip(): void {
    this.active?.skip();
    this.cues.length = 0;
  }

  reset(): void {
    this.active?.reset();
    this.active = null;
    this.cues.length = 0;
  }

  shift(dx: number, dy: number, dz: number): void {
    this.active?.shift(dx, dy, dz);
  }
}
