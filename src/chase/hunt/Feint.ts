import { lerp, saturate, smoothstep } from '../../core/math';
import type { RideState } from '../../core/types';
import type { Act, Hunt } from './Act';
import { FEINT, FLANK } from './tuning';
import { Attack, CueKind, Limb, Phase } from './types';

export class Feint implements Act {
  readonly kind = Attack.Swipe;
  readonly tellAt = Infinity;
  readonly hitAt = Infinity;

  private side = 1;
  private from = 0;
  private until = 0;
  private hushed = false;

  constructor(private readonly hunt: Hunt) {}

  begin(side: number): void {
    const { mine, gait, fate } = this.hunt;
    this.side = side;
    this.from = mine.time;
    this.until = mine.time + fate.range(...FEINT.holds);
    this.hushed = false;
    gait.withheld = true;
    mine.attack = Attack.Swipe;
    mine.side = side;
    mine.wind = 0;
    mine.strike = 0;
    this.hunt.turnTo(Phase.Winding);
  }

  step(_state: Readonly<RideState>, dt: number): void {
    const { hunt, side } = this;
    const { mine, prey, body, route, gait } = hunt;
    const { way } = body;

    if (!this.hushed && !mine.limbs[Limb.Hand].planted) {
      this.hushed = true;
      hunt.tell(CueKind.Hush, 0.85, side);
    }

    const raised = saturate((mine.time - this.from) / (this.until - this.from));
    const leaves = smoothstep(0.82, 1, raised);
    mine.wind = 0.8 * smoothstep(0, 0.7, raised) * (1 - leaves);
    mine.aim = prey.d;
    body.steer(prey.d + side * lerp(FLANK.aside, FEINT.near, smoothstep(0.2, 0.7, raised) * (1 - leaves)), dt, 1.2);
    body.drive(prey.speed * way + (mine.gap - lerp(FEINT.beside, FEINT.behind, leaves)) * 3, dt, 1.4);

    const back = smoothstep(0, 0.6, mine.wind);
    route.toWorld(mine.s + way * lerp(0.5, -0.5, back), mine.d - way * lerp(0.42, 0.62, back), mine.hand).y += lerp(0.35, 1.72, back);
    if (mine.time < this.until) return;

    gait.withheld = false;
    hunt.finish('feint');
  }
}
