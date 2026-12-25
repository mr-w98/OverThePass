import type { BeatCue } from '../hunt/types';
import { FallFinale } from './FallFinale';
import { RideFinale } from './RideFinale';
import { Lungs, type RiderVoice } from './RiderVoice';
import type { SoundGraph } from './SoundGraph';
import { Group } from './Voices';

const GROUPS = [Group.Seat, Group.Tail, Group.Rider, Group.Blow, Group.Heart] as const;
const VEILS = ['still', 'bare', 'smother', 'press', 'rev', 'away'] as const;
const VEILED = 0.6;

export class FinaleVoice {
  private readonly ride: RideFinale;
  private readonly fall: FallFinale;
  private scene: RideFinale | FallFinale | null = null;

  constructor(private readonly graph: SoundGraph, private readonly rider: RiderVoice) {
    this.ride = new RideFinale(graph, rider);
    this.fall = new FallFinale(graph, rider);
  }

  reset(): void {
    this.scene?.stop(0.01);
    this.scene = null;
    this.graph.ear.tighten(0, 0.01);
    this.graph.arm.tighten(0, 0.01);
    this.graph.shade.allow();
  }

  cut(seconds: number): void {
    if (!this.scene) return;

    const { voices, shade } = this.graph;
    this.scene.stop(seconds);
    this.scene = null;
    this.rider.turn(Lungs.Still);

    for (const group of GROUPS) {
      voices.silence(group, seconds);
    }

    for (const veil of VEILS) {
      shade.free(veil, 0.1);
    }

    shade.allow();
  }

  update(): void {
    this.scene?.update();
  }

  react(cue: Readonly<BeatCue>, fallen: boolean, speed: number): void {
    if (!this.scene) {
      const { shade } = this.graph;
      this.scene = fallen ? this.fall : this.ride;
      shade.allow(VEILED);
      shade.move('veilLeft', 0, 0.4);
      shade.move('veilRight', 0, 0.4);
      shade.move('part', 0, 0.4);
      this.rider.turn(Lungs.Fighting);
      this.scene.begin(cue.side);
    }

    this.scene.react(cue, speed);
  }
}
