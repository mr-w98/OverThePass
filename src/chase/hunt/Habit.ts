import { clamp, lerp } from '../../core/math';

interface Answer {
  aside: number;
  ahead: number;
  threat: number;
}

const MEMORY = 6;
const FADE = 0.7;
const MOVED = 0.32;
const TRUST = [0, 0.3, 0.75, 0.95, 1] as const;

export class Habit {
  side = 0;
  sure = 0;
  width = 0.95;
  surge = 0;

  private readonly answers: Answer[] = [];

  reset(): void {
    this.answers.length = 0;
    this.side = 0;
    this.sure = 0;
    this.width = 0.95;
    this.surge = 0;
  }

  note(aside: number, ahead: number, threat: number): void {
    this.answers.push({ aside, ahead: clamp(ahead, -5, 4), threat });
    if (this.answers.length > MEMORY) this.answers.shift();

    this.read();
  }

  private read(): void {
    const { answers } = this;
    let total = 0;
    let lean = 0;
    let turns = 0;
    let pairs = 0;
    let width = 0;
    let moved = 0;
    let surge = 0;
    let last = 0;

    answers.forEach(({ aside, ahead }, i) => {
      const weight = FADE ** (answers.length - 1 - i);
      const side = Math.abs(aside) < MOVED ? 0 : Math.sign(aside);
      total += weight;
      surge += ahead * weight;
      lean += side * weight;

      if (side === 0) return;

      moved += weight;
      width += Math.abs(aside) * weight;

      if (last !== 0) {
        pairs += weight;
        turns += (last === side ? -1 : 1) * weight;
      }

      last = side;
    });

    const repeat = lean / total;
    const swap = pairs > 0 && answers.length > 2 ? Math.max(0, turns / pairs) : 0;
    const score = swap > Math.abs(repeat) ? -last * swap : repeat;
    this.side = Math.sign(score);
    this.sure = Math.abs(score) * TRUST[Math.min(answers.length, TRUST.length - 1)];
    this.surge = surge / total;
    if (moved > 0) this.width = lerp(this.width, clamp(width / moved, 0.6, 1.5), 0.7);
  }
}
