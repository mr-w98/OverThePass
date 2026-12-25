import { Vector3 } from 'three';

const FASTEST = 14;
const FURTHEST = 2.3;

const pull = new Vector3();

export class Carry {
  readonly offset = new Vector3();
  private readonly pace = new Vector3();
  private readonly last = new Vector3();
  private readonly speed = new Vector3();

  constructor(private readonly rate: number) {}

  reset(): void {
    this.offset.set(0, 0, 0);
    this.pace.set(0, 0, 0);
    this.speed.set(0, 0, 0);
  }

  take(goal: Vector3): void {
    this.offset.subVectors(this.last, goal).clampLength(0, FURTHEST);
    this.pace.copy(this.speed).clampLength(0, FASTEST);
  }

  step(dt: number): void {
    const { offset, pace, rate } = this;
    const fade = Math.exp(-rate * dt);
    pull.copy(pace).addScaledVector(offset, rate);
    offset.addScaledVector(pull, dt).multiplyScalar(fade);
    pace.addScaledVector(pull, -rate * dt).multiplyScalar(fade);
  }

  note(at: Vector3, dt: number): void {
    if (dt > 0) this.speed.subVectors(at, this.last).divideScalar(dt);
    this.last.copy(at);
  }
}
