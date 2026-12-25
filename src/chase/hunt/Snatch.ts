import { Vector3 } from 'three';
import { clamp, lerp, saturate, smoothstep } from '../../core/math';
import type { RideState } from '../../core/types';
import { HOLDS } from '../creature/holds';
import type { Act, Hunt } from './Act';
import type { Ways } from './Escape';
import { SNATCH, SWIPE } from './tuning';
import { Attack, CueKind, Phase, Reel } from './types';

export interface SnatchPlan {
  side: number;
  beats: number;
  cadence: number;
}

const LOOKED = 1.8;
const LONGEST = 2.1;
const SPENT = 1.45;
const [TAIL] = HOLDS;

export class Snatch implements Act {
  readonly kind = Attack.Snatch;
  tellAt = 0;
  hitAt = 0;

  private side = 1;
  private from = 0;
  private lockAt = 0;
  private hushed = false;
  private locked = false;
  private darting = false;
  private judged = false;
  private readonly drawn = new Vector3();
  private readonly start = new Vector3();

  constructor(private readonly hunt: Hunt) {}

  begin({ side, beats, cadence }: SnatchPlan): void {
    const { mine, gait, prey } = this.hunt;
    this.side = side;
    this.hushed = false;
    this.locked = false;
    this.darting = false;
    this.judged = false;
    this.from = mine.time;
    gait.withheld = true;
    gait.pace = cadence;
    this.tellAt = mine.time + gait.untilHand(mine);
    this.hitAt = this.tellAt + beats / cadence;
    this.lockAt = this.tellAt + SWIPE.lock;
    mine.side = side;
    mine.aim = prey.d;
    mine.wind = 0;
    mine.strike = 0;
    this.hunt.turnTo(Phase.Winding);
  }

  openings(state: Readonly<RideState>, side: number, offset: number): Ways {
    const { escape, prey } = this.hunt;
    const ways = escape.survey(state, offset, LOOKED, prey.heading);
    ways.gas = Infinity;
    if (side > 0) ways.left = Infinity;
    else ways.right = Infinity;

    return ways;
  }

  private settle(state: Readonly<RideState>): void {
    const { hunt, side } = this;
    const { mine, prey, gait } = hunt;
    const window = hunt.windowFor(this.openings(state, side, mine.aim - prey.d), 0);

    while (this.hitAt - this.tellAt < (window ?? LONGEST) - 0.02) {
      this.hitAt += gait.period;
    }

    hunt.committed(this.tellAt, this.hitAt);
  }

  step(state: Readonly<RideState>, dt: number): void {
    const { hunt, side } = this;
    const { mine, prey, body } = hunt;
    const { way } = body;

    if (!this.hushed && !mine.limbs[2].planted) {
      this.hushed = true;
      hunt.tell(CueKind.Hush, 0.9, side);
    }

    if (!this.locked) {
      mine.aim = prey.foresee(this.hitAt - mine.time);

      if (mine.time >= this.lockAt) {
        this.locked = true;
        this.settle(state);
      }
    }

    const dartAt = this.hitAt - SNATCH.dart;

    if (!this.darting && mine.time >= dartAt) {
      this.darting = true;
      this.drawn.subVectors(mine.hand, mine.position);
      hunt.turnTo(Phase.Striking);
      hunt.tell(CueKind.Swish, 0.7, side);
    }

    const near = this.darting ? 0.4 : 0;
    body.steer(mine.aim + side * lerp(SNATCH.beside, SNATCH.aside, smoothstep(0, 0.8, mine.gap)), dt, 1.3);
    body.drive(prey.speed * way + clamp((mine.gap - SNATCH.gap + near) * 3.2, -6, 9), dt, 1.7);
    mine.wind = saturate((mine.time - this.from) / (dartAt - this.from));

    if (!this.darting) {
      this.draw();

      return;
    }

    this.dart((mine.time - dartAt) / SNATCH.dart);
  }

  private draw(): void {
    const { mine, route, body } = this.hunt;
    const { way } = body;
    const out = smoothstep(0.1, 0.85, mine.wind);
    const tremble = Math.sin(mine.time * 31) * 0.012 * out;
    route.toWorld(mine.s + way * lerp(0.4, 0.86, out), mine.d - way * lerp(0.42, 0.24, out) + tremble, mine.hand);
    mine.hand.y += lerp(0.35, 1.02, out);
  }

  private dart(u: number): void {
    const { hunt, side } = this;
    const { mine, prey, body, route } = hunt;
    const { way } = body;
    mine.strike = saturate(u);
    const over = saturate((u - 1) / (SPENT - 1));
    route.toWorld(prey.s - way * lerp(TAIL.z, TAIL.z + 0.35, over), mine.aim + side * TAIL.x, mine.hand);
    mine.hand.y += lerp(TAIL.y, 0.08, smoothstep(0, 1, over));

    if (u < 1) {
      mine.hand.lerp(this.start.addVectors(mine.position, this.drawn), 1 - smoothstep(0, 1, u));

      return;
    }

    if (!this.judged) {
      this.judged = true;

      if (prey.riding && Math.abs(prey.d - mine.aim) < SNATCH.catch && mine.gap < SNATCH.reach && mine.gap > -0.5) {
        hunt.clasp();

        return;
      }
    }

    if (u < SPENT) return;

    hunt.gait.withheld = false;
    hunt.finish('miss');
    hunt.reel(Reel.Stumble);
  }
}
