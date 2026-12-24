const SPAN = 0.4;

export class FrameClock {
  fps = 0;
  frameMs = 0;

  private last = 0;
  private elapsed = 0;
  private frames = 0;
  private debt = 0;

  reset(now: number): void {
    this.last = now;
    this.elapsed = 0;
    this.frames = 0;
    this.debt = 0;
  }

  step(now: number, limit: number): number | null {
    const delta = Math.max(0, (now - this.last) / 1000);

    if (limit > 0) {
      const target = 1 / limit;
      if (delta + this.debt < target - 0.0012) return null;

      this.debt = Math.min(target, Math.max(0, delta + this.debt - target));
    }

    this.last = now;
    this.elapsed += delta;
    this.frames++;

    if (this.elapsed >= SPAN) {
      this.fps = this.frames / this.elapsed;
      this.frameMs = (this.elapsed / this.frames) * 1000;
      this.elapsed = 0;
      this.frames = 0;
    }

    return delta;
  }
}
