import { Vector3 } from 'three';
import { clamp, lerp, saturate, smoothstep } from '../../core/math';
import type { RideState } from '../../core/types';
import type { Act, Hunt } from './Act';
import { POUNCE } from './tuning';
import { Attack, BikePiece, CueKind, Limb, Phase, Reel, Struck } from './types';

export interface PouncePlan {
  side: number;
  gather: number;
  window: number;
  flight: number;
  offset: number;
  grace: number;
}

const SPREAD = 0.27;
const PALM = 0.11;
const REACH = 0.62;
const PEAK = 0.95;
const PERCH = 0.42;
const SPAN = 6.4;
const FURTHEST = 9.5;
const PAST = 1.55;
const HIGHER = 0.86;
const CATCH = 0.69;
const CLOSING = 0.94;
const SADDLE = 0.72;
const CLUTCH = [-0.75, 0.5] as const;
const BRUSH = 0.35;
const LOOKED = 1.5;
const LONGEST = 2;
const CREEP = 3;
const CROUCH = [1.2, 3] as const;
const ELBOW = 1.05;

export class Pounce implements Act {
  readonly kind = Attack.Pounce;
  tellAt = 0;
  hitAt = 0;

  private side = 1;
  private offset = 0;
  private flight = 0.65;
  private grace = 0;
  private from = 0;
  private gapFrom = 0;
  private screamed = false;
  private launched = false;
  private hushed = false;
  private brushed = false;
  private startS = 0;
  private startD = 0;
  private endS = 0;
  private endD = 0;
  private lastS = 0;
  private readonly left = new Vector3();
  private readonly right = new Vector3();

  constructor(private readonly hunt: Hunt) {}

  begin({ side, gather, window, flight, offset, grace }: PouncePlan): void {
    const { mine, gait } = this.hunt;
    this.side = side;
    this.offset = offset;
    this.flight = flight;
    this.grace = grace;
    this.from = mine.time;
    this.gapFrom = mine.gap;
    this.screamed = false;
    this.launched = false;
    this.hushed = false;
    this.brushed = false;
    this.tellAt = mine.time + gather;
    this.hitAt = this.tellAt + window + grace;
    gait.withheld = true;
    gait.hurry = 1.32;
    mine.side = side;
    mine.wind = 0;
    mine.strike = 0;
    this.hunt.turnTo(Phase.Winding);
  }

  step(state: Readonly<RideState>, dt: number): void {
    const { hunt } = this;
    const { mine } = hunt;

    if (!this.hushed && !mine.limbs[Limb.Hand].planted) {
      this.hushed = true;
      hunt.tell(CueKind.Hush, 0.9, this.side);
    }

    if (this.launched) this.fly(state, dt);
    else this.gather(state, dt);
  }

  private gather(state: Readonly<RideState>, dt: number): void {
    const { hunt } = this;
    const { mine, prey, body, gait } = hunt;

    if (!this.screamed) {
      mine.aim = prey.foresee(this.hitAt - mine.time) + this.offset;

      if (mine.time >= this.tellAt) {
        this.screamed = true;
        this.settle(state);
        gait.hurry = 1.12;
        hunt.tell(CueKind.Scream, 1);
      }
    }

    const launchAt = this.hitAt - this.flight;
    const run = saturate((mine.time - this.from) / (launchAt - this.from));
    const gap = lerp(this.gapFrom, clamp(this.gapFrom, SPAN * 0.7, SPAN), smoothstep(0, 0.8, run));
    const closing = clamp((mine.gap - gap) * 2.6, -4, 9);
    const least = CREEP * smoothstep(...CROUCH, mine.gap);
    body.drive(Math.max(least, prey.speed * body.way + closing), dt, 1.7);
    const beside = Math.sign(mine.d - prey.d) || this.side;
    const line = this.screamed ? mine.aim : mine.aim + this.side * 0.5;
    body.steer(lerp(prey.d + beside * ELBOW, line, smoothstep(0.5, 1.7, mine.gap)), dt, 1.3);
    mine.wind = run;
    this.hunch();
    if (mine.time >= launchAt) this.launch();
  }

  private settle(state: Readonly<RideState>): void {
    const { hunt } = this;
    const { mine, prey, escape } = hunt;
    const ahead = mine.aim - prey.d;
    escape.survey(state, ahead, LOOKED, prey.heading);
    this.side = escape.readable(ahead, this.side);
    mine.side = this.side;
    const window = hunt.windowFor(escape.from(this.side), hunt.briefest(POUNCE.least));
    this.hitAt = mine.time + (window ?? LONGEST) + this.grace;
    hunt.committed(this.tellAt, this.hitAt);
  }

  private hunch(): void {
    const { mine, route, body } = this.hunt;
    route.toWorld(mine.s - body.way * lerp(-0.4, 0.45, mine.wind), mine.d - body.way * 0.5, mine.hand);
    mine.hand.y += lerp(0.35, 0.75, mine.wind);
  }

  private launch(): void {
    const { hunt, flight } = this;
    const { mine, prey, body, gait, shape } = hunt;
    this.launched = true;
    this.startS = mine.s;
    this.startD = mine.d;
    const away = prey.speed * body.way;
    const further = away * flight + 0.5 * clamp(prey.accel, -6, 3) * flight * flight;
    const coming = away > 0 ? Math.max(0, further) : away * flight;
    const reach = clamp((prey.s - mine.s) * body.way + coming - REACH, 0.1, FURTHEST + Math.abs(prey.speed) * flight);
    this.endS = mine.s + body.way * reach;
    this.endD = mine.aim + (body.baseAt(this.endS) - body.base);
    this.lastS = mine.s;
    gait.leap(mine, body, flight * PAST);
    shape.renew();
    hunt.turnTo(Phase.Striking);
    hunt.tell(CueKind.Launch, 1);
  }

  private catches(): boolean {
    const { mine, prey, body } = this.hunt;
    const along = (prey.s - mine.s) * body.way - SADDLE;
    const [least, most] = CLUTCH;

    return Math.abs(prey.d - mine.d) < CATCH && along > least && along < most;
  }

  private fly(state: Readonly<RideState>, dt: number): void {
    const { hunt } = this;
    const { mine, body, route, shape } = hunt;
    const u = (mine.time - (this.hitAt - this.flight)) / this.flight;
    const s = lerp(this.startS, this.endS, u);
    body.carry(s, lerp(this.startD, this.endD, smoothstep(0, 1, u)), Math.abs(s - this.lastS) / dt);
    this.lastS = s;
    mine.strike = saturate(u);
    mine.lift = Math.max(0, u < 1 ? PERCH * u + 4 * PEAK * u * (1 - u) : PERCH * (1 - ((u - 1) / (PAST - 1)) ** 2));
    body.publish(mine, dt);

    const ahead = mine.s + body.way * REACH;
    const out = smoothstep(0, 0.7, u);
    route.toWorld(ahead, mine.d - SPREAD * out, this.right);
    route.toWorld(ahead, mine.d + SPREAD * out, this.left);
    this.right.y += mine.lift + HIGHER - 0.3 * u;
    this.left.y += mine.lift + HIGHER - 0.3 * u;
    mine.hand.copy(this.right);
    shape.mount(state);
    const touch = shape.sweep(this.left, this.right, PALM);

    if (hunt.prey.riding && u >= CLOSING && this.catches()) {
      hunt.seize();

      return;
    }

    if (!this.brushed && touch.clearance <= 0 && hunt.prey.riding) {
      this.brushed = true;
      const side = Math.sign(mine.d - hunt.prey.d) || 1;
      hunt.strikeRider(Struck.Graze, BikePiece.None, side, BRUSH, [side * 0.7, 0.1, -0.3]);
    }

    if (u < PAST && (mine.lift > 0 || u < 1)) return;

    mine.lift = 0;
    hunt.gait.withheld = false;
    hunt.finish(this.brushed ? 'graze' : 'miss');
    hunt.reel(Reel.Tumble);
  }
}
