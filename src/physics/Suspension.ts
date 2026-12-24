import { clamp, saturate } from '../core/math';

export class SuspensionStrut {
  travel = 0;
  velocity = 0;
  impact = 0;
  force = 0;

  private body = 0;
  private bodyVelocity = 0;
  private wheel = 0;
  private wheelVelocity = 0;
  private micro = 0;
  private fresh = true;

  constructor(
    private readonly mass: number,
    private readonly stiffness: number,
    private readonly compressionDamping: number,
    private readonly reboundDamping: number,
    private readonly bump: number,
    private readonly droop: number,
  ) {}

  reset(): void {
    this.travel = 0;
    this.velocity = 0;
    this.impact = 0;
    this.force = 0;
    this.fresh = true;
  }

  step(dt: number, ground: number, micro: number, load: number): void {
    const wheel = ground + micro;

    if (this.fresh) {
      this.wheel = wheel;
      this.body = wheel;
      this.wheelVelocity = 0;
      this.bodyVelocity = 0;
      this.micro = micro;
      this.fresh = false;
    }

    const wheelVelocity = clamp((wheel - this.wheel) / dt, -7, 7);
    const microVelocity = (micro - this.micro) / dt;
    this.wheel = wheel;
    this.micro = micro;
    this.wheelVelocity += (wheelVelocity - this.wheelVelocity) * 0.65;

    const compression = wheel - this.body;
    const rate = this.wheelVelocity - this.bodyVelocity;
    const damping = rate > 0 ? this.compressionDamping : this.reboundDamping;
    const progressive = this.stiffness * compression * (1 + 5 * Math.abs(compression));
    let force = progressive + damping * rate;

    if (compression > this.bump) force += (compression - this.bump) * 160000;
    if (compression < -this.droop) force += (compression + this.droop) * 160000;

    this.bodyVelocity += ((force - load) / this.mass) * dt;
    this.body += this.bodyVelocity * dt;

    const limited = clamp(wheel - this.body, -this.droop * 1.1, this.bump * 1.08);

    if (limited !== wheel - this.body) {
      this.body = wheel - limited;
      this.bodyVelocity = this.wheelVelocity;
    }

    this.travel = limited;
    this.velocity = this.wheelVelocity - this.bodyVelocity;
    this.force = force;

    const jolt = saturate((Math.abs(microVelocity) - 0.22) / 1.5) ** 0.85;
    const edge = saturate((Math.abs(wheelVelocity - this.wheelVelocity) - 0.5) / 3);
    this.impact = Math.max(this.impact * Math.exp(-16 * dt), jolt, edge);
  }
}
