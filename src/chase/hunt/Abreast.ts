import { clamp, lerp, saturate, smoothstep } from '../../core/math';
import type { RideState } from '../../core/types';
import type { Act, Hunt } from './Act';
import { ABREAST } from './tuning';
import { Attack, CueKind, Phase } from './types';

enum Stage {
  Rise = 0,
  Look = 1,
  Leave = 2,
}

export class Abreast implements Act {
  readonly kind = Attack.None;
  readonly tellAt = Infinity;
  readonly hitAt = Infinity;

  private stage = Stage.Rise;
  private stageAt = 0;
  private side = 1;
  private stay = 1.6;
  private left = 0;
  private leered = false;
  private metAt = 0;

  constructor(private readonly hunt: Hunt) {}

  begin(side: number): void {
    const { hunt } = this;
    const { mine, fate } = hunt;
    this.side = side;
    this.stay = fate.range(...ABREAST.stay);
    this.leered = false;
    this.metAt = 0;
    mine.side = side;
    this.turn(Stage.Rise);
    hunt.turnTo(Phase.Abreast);
    hunt.tell(CueKind.Abreast, 0.8, side);
  }

  private turn(stage: Stage): void {
    const { mine } = this.hunt;
    this.stage = stage;
    this.stageAt = mine.time;
    this.left = mine.leer;
  }

  private get crowded(): boolean {
    const { mine, prey, escape } = this.hunt;
    const beside = (mine.d - prey.d) * this.side;

    return (beside < ABREAST.tight && mine.gap < ABREAST.behind) || escape.roomAt(prey.s + prey.speed * 0.6, prey.d, this.side) < ABREAST.tight + 0.45 || !this.hunt.opening(ABREAST.away + 0.7);
  }

  step(_state: Readonly<RideState>, dt: number): void {
    const { hunt, side } = this;
    const { mine, prey, body } = hunt;
    const { way } = body;
    const since = mine.time - this.stageAt;
    const beside = (mine.d - prey.d) * side;
    const abreast = -ABREAST.ahead + ABREAST.closer * mine.leer;
    const goal = this.stage === Stage.Rise && mine.gap > 0 ? lerp(ABREAST.behind, abreast, smoothstep(0.7, 1.15, beside)) : abreast;
    const leaving = this.stage === Stage.Leave;
    if (side < 0) hunt.gait.inward = ABREAST.under * mine.leer;
    body.steer(prey.d + prey.drift * 0.16 + side * (ABREAST.aside - ABREAST.lean * mine.leer), dt, 1.9);

    if (leaving) {
      mine.leer = this.left * (1 - smoothstep(0, ABREAST.away, since));
      const pulled = smoothstep(ABREAST.away * 0.4, ABREAST.away * 1.6, since);
      body.drive(Math.max(0, prey.speed * way - lerp(ABREAST.back, ABREAST.lingers, smoothstep(0.2, 2, mine.gap)) * pulled), dt, 1.5);
      if (mine.gap > ABREAST.clear) hunt.finish('passed');

      return;
    }

    body.drive(prey.speed * way + clamp((mine.gap - goal) * lerp(2.4, 4.2, mine.leer), -6, ABREAST.rise), dt, 2.6);

    if (!prey.riding || prey.speed * way < ABREAST.slowest * 0.7 || (since > 0.25 && this.crowded)) {
      this.turn(Stage.Leave);

      return;
    }

    if (this.stage === Stage.Rise) {
      if (mine.gap < goal + 0.7) this.turn(Stage.Look);
      else if (since > ABREAST.patience) this.turn(Stage.Leave);

      return;
    }

    if (!this.leered) {
      if (since < ABREAST.settle) return;

      this.leered = true;
      hunt.tell(CueKind.Leer, 1, side);
    }

    mine.leer = Math.max(mine.leer, smoothstep(0, 1, saturate((since - ABREAST.settle) / ABREAST.turn)));
    if (this.metAt === 0 && mine.leer >= 1 && mine.gap > goal - ABREAST.met) this.metAt = mine.time;
    if ((this.metAt > 0 && mine.time - this.metAt > this.stay) || since > ABREAST.longest) this.turn(Stage.Leave);
  }
}
