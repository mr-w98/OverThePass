import { Vector3 } from 'three';
import { lerp, saturate, smoothstep } from '../../core/math';
import type { RideState } from '../../core/types';
import type { Act, Hunt } from './Act';
import { FLANK } from './tuning';
import { Attack, BikePiece, CueKind, Limb, Phase, Struck } from './types';

const REACHING = 0.42;
const LINGER = 0.24;
const LIGHT = 0.12;
const ARM = 2.05;
const BACK = 0.36;
const SIDE = 0.25;
const COLLAR = 1.2;
const UNHURRIED = 1.1;

export class Paw implements Act {
  readonly kind = Attack.Swipe;
  readonly tellAt = Infinity;
  hitAt = 0;

  private side = 1;
  private aside = 1;
  private from = 0;
  private hushed = false;
  private touched = false;
  private readonly drawn = new Vector3();

  constructor(private readonly hunt: Hunt) {}

  begin(side: number): void {
    const { mine, gait, prey } = this.hunt;
    this.side = side;
    this.aside = Math.abs(mine.d - prey.d);
    this.from = mine.time;
    this.hushed = false;
    this.touched = false;
    gait.withheld = true;
    const beat = gait.pace > 0 ? gait.untilHand(mine) : UNHURRIED;
    this.hitAt = mine.time + (beat < REACHING * 1.3 ? beat + gait.period : beat);

    mine.side = side;
    mine.wind = 0;
    mine.strike = 0;
    this.hunt.turnTo(Phase.Winding);
  }

  step(_state: Readonly<RideState>, dt: number): void {
    const { hunt, side } = this;
    const { mine, prey, body, route } = hunt;
    const { way } = body;
    const reachAt = this.hitAt - REACHING;

    if (!this.hushed && !mine.limbs[Limb.Hand].planted) {
      this.hushed = true;
      hunt.tell(CueKind.Hush, 0.5, side);
    }

    if (mine.phase === Phase.Winding && mine.time >= reachAt) hunt.turnTo(Phase.Striking);

    const out = smoothstep(reachAt, this.hitAt, mine.time) * (1 - smoothstep(this.hitAt + LINGER * 0.4, this.hitAt + LINGER, mine.time));
    body.steer(prey.d + side * Math.min(this.aside, lerp(FLANK.aside, 1.05, out)), dt, 1.2);
    body.drive(prey.speed * way + (mine.gap - lerp(FLANK.gap, 0.4, out)) * 3, dt, 1.4);
    mine.aim = prey.d;
    mine.wind = 0.6 * saturate((mine.time - this.from) / (reachAt - this.from));
    mine.strike = saturate((mine.time - reachAt) / REACHING);
    route.toWorld(mine.s + way * lerp(0.4, 0, mine.wind), mine.d - way * 0.42, this.drawn).y += lerp(0.35, 1.25, mine.wind);
    route.toWorld(prey.s - way * BACK, prey.d + side * SIDE, mine.hand).y += COLLAR;
    mine.hand.lerp(this.drawn, 1 - out);

    if (!this.touched && mine.time >= this.hitAt) {
      this.touched = true;
      if (prey.riding && Math.hypot(mine.gap + 0.3, mine.d - prey.d) < ARM) hunt.strikeRider(Struck.Graze, BikePiece.None, side, LIGHT, [side * 0.4, 0, -0.2]);
    }

    if (mine.time < this.hitAt + LINGER) return;

    hunt.gait.withheld = false;
    hunt.finish('touch');
  }
}
