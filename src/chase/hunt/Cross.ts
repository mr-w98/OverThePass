import { clamp, lerp, smoothstep } from '../../core/math';
import type { RideState } from '../../core/types';
import type { Act, Hunt } from './Act';
import { CROSS, LANE, RUN, RUSH } from './tuning';
import { Attack, Phase } from './types';

enum Stage {
  Pass = 0,
  Cut = 1,
  Fade = 2,
}

export class Cross implements Act {
  readonly kind = Attack.None;
  readonly tellAt = Infinity;
  readonly hitAt = Infinity;

  private stage = Stage.Pass;
  private stageAt = 0;
  private side = 1;
  private ahead: number = CROSS.ahead[0];

  constructor(private readonly hunt: Hunt) {}

  begin(side: number): void {
    const { hunt } = this;
    this.side = side;
    this.ahead = hunt.fate.range(...CROSS.ahead);
    hunt.mine.side = side;
    this.turn(Stage.Pass);
    hunt.turnTo(Phase.Chasing);
  }

  private turn(stage: Stage): void {
    this.stage = stage;
    this.stageAt = this.hunt.mine.time;
  }

  step(_state: Readonly<RideState>, dt: number): void {
    const { hunt, side, ahead } = this;
    const { mine, prey, body } = hunt;
    const rider = prey.speed * body.way;
    const since = mine.time - this.stageAt;
    const beside = (mine.d - prey.d) * side;

    if (this.stage === Stage.Pass) {
      const goal = lerp(CROSS.behind, -ahead, smoothstep(0.9, 1.3, beside));
      this.line(prey.d + prey.drift * 0.2 + side * CROSS.aside, dt, 1.9);
      body.drive(Math.min(rider + clamp((mine.gap - goal) * CROSS.eager, -4, CROSS.surplus), body.limit * RUSH.grip), dt, RUSH.push);

      const late = since > CROSS.patience;
      if (mine.gap < -ahead + CROSS.early || (late && mine.gap < -CROSS.nearest)) this.turn(Stage.Cut);
      else if (late || !hunt.opening(CROSS.closes)) this.turn(Stage.Fade);

      return;
    }

    if (this.stage === Stage.Cut) {
      this.line(prey.d - side * CROSS.over, dt, CROSS.haste);
      body.drive(rider + clamp((mine.gap + ahead) * 2, -2, 6), dt, 2);

      if (beside < -CROSS.clear || since > CROSS.longest) {
        this.side = beside < 0 ? -side : side;
        mine.side = this.side;
        this.turn(Stage.Fade);
      }

      return;
    }

    this.line(prey.d + prey.drift * 0.25 + side * CROSS.aside, dt, 2.2);
    body.drive(Math.max(0, rider - CROSS.back * smoothstep(0, 0.5, since)), dt, 1.5);
    if (mine.gap > -CROSS.rejoins) hunt.finish('crossed');
  }

  private line(d: number, dt: number, haste: number): void {
    const { body } = this.hunt;
    const middle = body.base - LANE;
    body.steer(clamp(d, middle - RUN.edge, middle + RUN.edge), dt, haste);
  }
}
