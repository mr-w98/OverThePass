import { Vector3 } from 'three';
import { clamp, lerp, saturate, smoothstep } from '../../core/math';
import type { RideState } from '../../core/types';
import type { Act, Hunt } from './Act';
import type { Ways } from './Escape';
import { FLANK, SWIPE } from './tuning';
import { Attack, BikePiece, CueKind, Phase, Reel, Struck } from './types';

const PALM = 0.09;
const FOREARM = 0.42;
const THROUGH = 1.38;
const SKIM = 0.1;
const LOOKED = 1.7;
const LONGEST = 2.1;

export interface SwipePlan {
  side: number;
  beats: number;
  cadence: number;
  bars: boolean;
}

interface Reach {
  readonly from: number;
  readonly past: number;
  readonly ahead: number;
  readonly beyond: number;
  readonly quick: number;
  readonly height: number;
  readonly low: number;
}

const BODY: Reach = { from: 0.18, past: -SWIPE.reach, ahead: -0.24, beyond: 0.36, quick: 0.6, height: SWIPE.height + 0.05, low: SWIPE.height - 0.02 };
const BARS: Reach = { from: 0.4, past: 0.12, ahead: 0.36, beyond: 0.5, quick: 0.8, height: 1.25, low: 1.17 };

export class Swipe implements Act {
  readonly kind = Attack.Swipe;
  tellAt = 0;
  lockAt = 0;
  hitAt = 0;

  private side = 1;
  private reach = BODY;
  private from = 0;
  private poise = 0;
  private hushed = false;
  private locked = false;
  private swung = false;
  private struck = false;
  private hooked = false;
  private anchor = 0;
  private rate = 0;
  private readonly wrist = new Vector3();
  private readonly start = new Vector3();

  constructor(private readonly hunt: Hunt) {}

  begin({ side, beats, cadence, bars }: SwipePlan): void {
    const { mine, gait } = this.hunt;
    this.side = side;
    this.hushed = false;
    this.locked = false;
    this.swung = false;
    this.struck = false;
    this.hooked = false;
    this.reach = bars ? BARS : BODY;
    this.from = mine.time;
    this.poise = clamp(mine.gap, SWIPE.looms, FLANK.gap);
    gait.withheld = true;
    gait.pace = cadence;
    this.tellAt = mine.time + gait.untilHand(mine);
    this.hitAt = this.tellAt + beats / cadence;
    this.lockAt = this.tellAt + SWIPE.lock;
    mine.side = side;
    mine.aim = this.hunt.prey.d;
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
    if (!this.hushed && !mine.limbs[2].planted) {
      this.hushed = true;
      hunt.tell(CueKind.Hush, 1, side);
    }

    if (!this.locked) {
      const left = this.hitAt - mine.time;
      mine.aim = prey.foresee(left);

      if (mine.time >= this.lockAt) {
        this.locked = true;
        this.settle(state);
      }
    }

    const swingAt = this.hitAt - SWIPE.swing;
    if (!this.swung && mine.time >= swingAt) this.commit();

    const lunge = this.swung ? smoothstep(swingAt, this.hitAt, mine.time) : 0;
    const aside = lerp(FLANK.aside, SWIPE.lunge, lunge);
    const gap = lerp(lerp(this.poise, FLANK.gap, smoothstep(...SWIPE.drops, mine.wind)), 0.35, lunge);
    body.steer(mine.aim + side * aside, dt, 1 + lunge * 1.4);
    body.drive(prey.speed * body.way + (mine.gap - gap) * 3.2, dt, 1.4);
    mine.wind = saturate((mine.time - this.from) / (swingAt - this.from));

    if (!this.swung) {
      this.draw();

      return;
    }

    mine.strike = saturate((mine.time - swingAt) / SWIPE.swing);
    this.swing(state, (mine.time - swingAt) / SWIPE.swing);
  }

  private commit(): void {
    const { hunt } = this;
    const { mine, prey } = hunt;
    this.swung = true;
    this.anchor = prey.s;
    this.rate = prey.speed * hunt.body.way;
    this.start.subVectors(mine.hand, mine.position);
    hunt.shape.renew();
    hunt.turnTo(Phase.Striking);
    hunt.tell(CueKind.Swish, 1, this.side);
  }

  private draw(): void {
    const { mine, route, body } = this.hunt;
    const { way } = body;
    const back = smoothstep(0, 0.6, mine.wind);
    route.toWorld(mine.s + way * lerp(0.5, -0.5, back), mine.d - way * lerp(0.42, 0.62, back), mine.hand);
    mine.hand.y += lerp(0.35, 1.72, back);
  }

  private swing(state: Readonly<RideState>, u: number): void {
    const { hunt, side, wrist } = this;
    const { mine, route, shape, body } = hunt;
    const { way } = body;
    const passed = mine.time - (this.hitAt - SWIPE.swing);
    const s = this.anchor + this.rate * passed;
    const { reach } = this;
    const after = saturate((u - 1) / (THROUGH - 1));
    const across = u < 1 ? lerp(1.25, reach.from, smoothstep(0, 1, u)) : lerp(reach.from, reach.past, smoothstep(0, 1, after));
    const ahead = u < 1 ? lerp(-1.05, reach.ahead, smoothstep(0, reach.quick, u)) : lerp(reach.ahead, reach.beyond, after);
    const height = u < 1 ? lerp(1.7, reach.height, smoothstep(0, reach.quick, u)) : lerp(reach.height, reach.low, after);
    route.toWorld(s + way * ahead, mine.aim + side * across, mine.hand);
    mine.hand.y += height;
    if (u < 0.35) mine.hand.lerp(wrist.addVectors(mine.position, this.start), 1 - smoothstep(0, 0.35, u));

    wrist.copy(mine.position);
    wrist.y += 1.3;
    wrist.sub(mine.hand).setLength(FOREARM).add(mine.hand);

    shape.mount(state);
    const touch = shape.sweep(mine.hand, wrist, PALM);

    if (!this.struck && touch.clearance <= 0) {
      this.struck = true;
      this.hooked = touch.struck === Struck.Body && hunt.fate.next() < SWIPE.hooks * hunt.tide;
      const power = touch.struck === Struck.Body ? 0.85 : 0.75;
      hunt.strikeRider(touch.struck, touch.piece, side, power, [side * 0.9, 0.05, -0.45]);
    }

    if (u < THROUGH) return;

    this.end(touch.clearance);
  }

  private end(clearance: number): void {
    const { hunt, side } = this;
    const { gait, prey } = hunt;

    if (this.hooked && prey.riding) {
      hunt.seize();

      return;
    }

    gait.withheld = false;

    if (this.struck) {
      hunt.finish('hit');

      return;
    }

    if (clearance < SKIM) hunt.strikeRider(Struck.Graze, BikePiece.None, side, 0.3 * (1 - clearance / SKIM) + 0.1, [side * 0.3, 0, -0.1]);
    hunt.finish(clearance < SKIM ? 'graze' : 'miss');
    hunt.reel(Reel.Stumble);
  }
}
