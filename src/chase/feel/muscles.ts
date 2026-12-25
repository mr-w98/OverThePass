export class Muscle {
  value = 0;
  velocity = 0;

  constructor(
    private readonly firm: number,
    private readonly damping: number,
    private readonly limit: number,
    private readonly limp = firm,
  ) {}

  kick(peak: number): void {
    const { damping, firm, limit } = this;
    const root = Math.sqrt(1 - damping * damping);
    const ratio = Math.exp((damping / root) * Math.atan2(root, damping));
    const wanted = peak * firm * Math.PI * 2 * ratio;
    const most = limit * firm * Math.PI * 2 * ratio;
    this.velocity = Math.max(-most, Math.min(most, this.velocity * 0.35 + wanted));
  }

  update(slack: number, dt: number): number {
    const steps = Math.max(1, Math.ceil(dt / 0.004));
    const h = dt / steps;
    const omega = (this.firm + (this.limp - this.firm) * slack) * Math.PI * 2;

    for (let i = 0; i < steps; i++) {
      this.velocity -= (omega * omega * this.value + 2 * this.damping * omega * this.velocity) * h;
      this.value += this.velocity * h;
    }

    return this.limit * Math.tanh(this.value / this.limit);
  }

  rest(): void {
    this.value = 0;
    this.velocity = 0;
  }
}
