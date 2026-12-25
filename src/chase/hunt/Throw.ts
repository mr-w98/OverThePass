import { Vector3 } from 'three';
import { clamp, lerp, saturate, smoothstep } from '../../core/math';
import type { RideState } from '../../core/types';
import type { Act, Hunt } from './Act';
import { Javelin, POST } from './Javelin';
import { THROW } from './tuning';
import { Attack, BikePiece, CueKind, Phase, type PostSpot, Struck } from './types';

enum Stage {
  Fetch = 0,
  Drag = 1,
  Hurl = 2,
}

export interface ThrowPlan {
  post: PostSpot;
  near: boolean;
  offset: number;
  drag: number;
  window: number;
}

const ARM = 0.72;
const REACHING = 0.42;
const NEAREST = 13;
const CLOSE = 6.5;
const SLACKENS = 11;
const HURRIES = 11;
const SPACING = 16;
const HURLED = 1.9;
const FURTHEST = 36;
const PATIENCE = 2.4;
const LONGEST = 3.4;
const CHEST = 1.46;
const SCRAPE_EVERY = 0.28;
const WHIRL = [11, 17] as const;
const SKIM = 0.16;
const BEYOND = 1.4;
const OVERDUE = 1.2;
const IN_LANE = 16;
const BERTH = 1.3;
const SHOVED = 5;
const SHOVES = 3;
const LOOKED = 1.5;

export class Throw implements Act {
  readonly kind = Attack.Throw;
  tellAt = Infinity;
  hitAt = Infinity;
  readonly javelin: Javelin;

  private stage = Stage.Fetch;
  private plan!: ThrowPlan;
  private stageAt = 0;
  private began = 0;
  private hushed = false;
  private released = false;
  private raise = 0.5;
  private flight = 0.9;
  private judging = false;
  private scrapeAt = 0;
  private side = 1;
  private readonly target = new Vector3();
  private readonly pointing = new Vector3();
  private readonly grip = new Vector3();
  private readonly veer = new Vector3();

  constructor(private readonly hunt: Hunt) {
    this.javelin = new Javelin(hunt.route);
  }

  begin(plan: ThrowPlan): void {
    const { mine } = this.hunt;
    this.plan = plan;
    this.stage = Stage.Fetch;
    this.began = mine.time;
    this.hushed = false;
    this.released = false;
    this.tellAt = Infinity;
    this.hitAt = Infinity;
    this.side = Math.sign(plan.post.d);
    mine.side = this.side;
    mine.wind = 0;
    mine.strike = 0;
    this.hunt.turnTo(Phase.Winding);
  }

  get flying(): boolean {
    return this.judging;
  }

  step(state: Readonly<RideState>, dt: number): void {
    if (this.stage === Stage.Fetch) this.fetch(dt);
    else if (this.stage === Stage.Drag) this.drag(state, dt);
    else this.hurl(dt);
  }

  private run(line: number, dt: number, haste: number, spacing: number = this.plan.near ? THROW.trails : SPACING): void {
    const { body, stamina, prey, mine } = this.hunt;
    const rider = prey.speed * body.way;
    const near = rider + clamp((mine.gap - spacing) * 1.6, -SLACKENS, HURRIES);
    const most = this.plan.near ? Math.max(stamina.pace, rider + HURRIES) : stamina.pace;
    body.drive(Math.min(most, body.limit, Math.max(2, near)), dt, this.plan.near ? 2.4 : 1);
    body.steer(line, dt, haste);
  }

  private fetch(dt: number): void {
    const { hunt, plan } = this;
    const { mine, body, gait, route } = hunt;
    const { post } = plan;
    const left = (post.s - mine.s) * body.way;
    const reaching = smoothstep(body.speed * REACHING, 0.4, left);
    const abeam = Math.abs(post.d - this.side * ARM - hunt.prey.d);
    this.run(post.d - this.side * ARM, dt, 1.35, plan.near ? -THROW.ahead - THROW.abeam * abeam : SPACING);
    mine.wind = 0.3 * reaching;
    route.toWorld(post.s, post.d, this.grip).y += 0.72;
    route.toWorld(mine.s + body.way * 0.45, mine.d - body.way * 0.4, mine.hand).y += 0.35;
    mine.hand.lerp(this.grip, reaching * (left < 1.6 ? 1 : 0.8));

    if (!this.hushed && left < body.speed * REACHING * 1.6) {
      gait.withheld = true;
      this.hushed = true;
      hunt.tell(CueKind.Hush, 0.7, this.side);
    }

    if (left > 0.35) {
      if (left < body.speed * 6 || mine.time - this.began < PATIENCE) return;

      this.abandon('far');

      return;
    }

    if (Math.abs(post.d - mine.d) > 1.35) {
      this.abandon('missed');

      return;
    }

    this.wrench();
  }

  private wrench(): void {
    const { hunt, plan } = this;
    const { mine, body } = hunt;
    const { missile } = mine;
    hunt.take(plan.post.id);
    missile.id = mine.attackId;
    missile.held = true;
    missile.flying = false;
    missile.position.copy(this.grip);
    missile.velocity.copy(mine.velocity);
    this.javelin.point(missile, this.pointing.set(0, 1, 0));
    this.stage = Stage.Drag;
    this.stageAt = mine.time;
    this.scrapeAt = mine.time + 0.3;
    body.speed *= 0.9;
    body.lurch(-this.side * 0.9);
    hunt.tell(CueKind.Wrench, 1, this.side);
  }

  private drag(state: Readonly<RideState>, dt: number): void {
    const { hunt, plan } = this;
    const { mine, prey, body, escape } = hunt;
    const held = mine.time - this.stageAt;
    const clear = prey.d + this.side * Math.max(THROW.keeps, (mine.d - prey.d) * this.side);
    this.run(lerp(plan.near ? clear : mine.d, lerp(mine.d, prey.d, 0.55), plan.near ? smoothstep(0.6, 4, mine.gap) : 1), dt, 0.8);
    mine.wind = lerp(0.3, 0.9, saturate(held / plan.drag));
    this.carry(0);

    if (mine.time > this.scrapeAt) {
      this.scrapeAt = mine.time + SCRAPE_EVERY;
      hunt.tell(CueKind.Drag, 0.5 + 0.4 * smoothstep(8, 26, body.speed));
    }

    if (held < plan.drag) return;

    const open = hunt.opening(HURLED);
    const waiting = !open || (mine.gap > FURTHEST && mine.closing > 0.5);

    if (held > plan.drag + (waiting ? LONGEST : PATIENCE)) {
      this.drop();

      return;
    }

    if (mine.gap < (plan.near ? CLOSE : NEAREST) || mine.gap > FURTHEST || !prey.riding || !open) return;

    const aim = prey.foresee(LOOKED) + plan.offset;
    const ahead = aim - prey.d;
    escape.survey(state, ahead, LOOKED, prey.heading);
    const side = escape.readable(ahead, mine.d > prey.d ? 1 : -1);
    const window = hunt.windowFor(escape.from(side), plan.window);
    if (window === null) return;

    this.flight = lerp(THROW.flight[0], THROW.flight[1], smoothstep(NEAREST, FURTHEST, mine.gap));
    this.raise = Math.max(THROW.raise, window - this.flight);
    plan.window = this.raise + this.flight;
    this.stage = Stage.Hurl;
    this.stageAt = mine.time;
    this.tellAt = mine.time;
    this.hitAt = mine.time + plan.window;
    mine.aim = aim;
    mine.side = side;
    const surge = lerp(clamp(prey.accel, -5, 3) * 0.35 * plan.window ** 2, hunt.habit.surge, 0.4);
    hunt.route.toWorld(prey.s + body.way * (prey.speed * body.way * plan.window + surge), mine.aim + body.baseAt(prey.s + prey.speed * plan.window) - body.baseAt(prey.s), this.target).y += CHEST;
    hunt.turnTo(Phase.Striking);
    hunt.tell(CueKind.Hurl, 1);
    hunt.committed(this.tellAt, this.hitAt);
  }

  private hurl(dt: number): void {
    const { hunt } = this;
    const { mine, fate } = hunt;
    const since = mine.time - this.stageAt;
    this.run(mine.d, dt, 1);
    mine.strike = saturate(since / this.plan.window);

    if (since < this.raise) {
      this.carry(smoothstep(0, this.raise, since));

      return;
    }

    if (!this.released) {
      this.released = true;
      this.judging = true;
      hunt.shape.renew();
      this.javelin.hurl(mine.missile, this.target, this.plan.window - since, mine.s, fate.range(...WHIRL));
    }

    mine.hand.addVectors(mine.position, this.pointing.set(0, 1.1, 0)).addScaledVector(mine.velocity, 0.05);
    if (since < this.plan.window + OVERDUE) return;

    this.judging = false;
    this.settle('miss');
  }

  private carry(raised: number): void {
    const { mine, route, body } = this.hunt;
    const { way } = body;
    const { missile } = mine;
    route.toWorld(mine.s + way * lerp(-0.55, 0.35, raised), mine.d - way * 0.52, mine.hand);
    mine.hand.y += lerp(0.78, 1.95, Math.sin(raised * Math.PI * 0.5));
    route.toWorld(mine.s + way * lerp(-1.5, 1.2, raised), mine.d - way * lerp(0.72, 0.4, raised), this.pointing);
    this.pointing.y += lerp(0.04, 2.1, raised);
    this.pointing.sub(mine.hand).normalize();
    missile.position.copy(mine.hand).addScaledVector(this.pointing, POST.half * 0.72);
    missile.velocity.copy(mine.velocity);
    this.javelin.point(missile, this.pointing);
  }

  track(state: Readonly<RideState>, dt: number): void {
    const { hunt, javelin } = this;
    const { mine, shape, prey, body } = hunt;
    const { missile } = mine;
    if (!missile.flying) return;

    const loud = javelin.step(missile, dt);
    if (loud > 0) hunt.tellAt(CueKind.Clatter, loud, missile.position);

    if (!this.judging) {
      this.skitter(dt);

      return;
    }

    const past = (javelin.s - prey.s) * body.way;

    if (prey.riding && past > -5) {
      shape.mount(state);
      const touch = shape.sweep(javelin.tip, javelin.butt, POST.radius);

      if (touch.clearance <= 0) {
        this.judging = false;
        this.strike(touch.struck, touch.piece);

        return;
      }
    }

    if (past < BEYOND && loud === 0) return;

    this.judging = false;
    const { clearance } = shape.touch;
    const aside = mine.d - prey.d;
    hunt.tellAt(CueKind.Pass, clamp(1 - clearance / 2.4, 0.1, 1), missile.position, Math.sign(aside) || 1);
    if (clearance < SKIM) hunt.strikeRider(Struck.Graze, BikePiece.None, shape.touch.side, 0.3, [shape.touch.side * 0.25, 0, -0.1]);
    this.settle(clearance < SKIM ? 'graze' : 'miss');
  }

  private skitter(dt: number): void {
    const { hunt, javelin, veer } = this;
    const { mine, prey, body, route } = hunt;
    const { position, velocity } = mine.missile;
    const ahead = (javelin.s - prey.s) * body.way;
    if (!javelin.grounded || ahead < -1 || ahead > IN_LANE) return;

    const apart = javelin.d - prey.d;
    const side = Math.abs(apart) > 0.15 ? Math.sign(apart) : Math.sign(-prey.drift) || 1;
    const lacking = BERTH - Math.abs(apart);
    if (lacking <= 0) return;

    const { yaw } = route.frameAt(javelin.s);
    const push = Math.min(SHOVED, lacking * 9) * dt * SHOVES;
    velocity.addScaledVector(veer.set(-Math.cos(yaw), 0, Math.sin(yaw)), side * push);
    position.addScaledVector(veer, side * lacking * dt * 1.5);
  }

  private strike(struck: Struck, piece: BikePiece): void {
    const { hunt, javelin } = this;
    const { mine, shape, prey, fate } = hunt;
    const { missile } = mine;
    const { side } = shape.touch;
    const swift = saturate((missile.velocity.length() - Math.abs(prey.speed)) / 18);
    hunt.strikeRider(struck, piece, side, lerp(0.7, 1, swift), [side * 0.45, 0.05, -0.8]);
    missile.velocity.multiplyScalar(0.55);
    missile.velocity.y = Math.abs(missile.velocity.y) * 0.3 + fate.range(1, 2.2);
    hunt.tellAt(CueKind.Clatter, 0.9, javelin.tip);
    this.settle('hit');
  }

  private settle(result: string): void {
    const { hunt } = this;
    if (!hunt.acting(this)) return;

    hunt.gait.withheld = false;
    hunt.finish(result);
  }

  private drop(): void {
    const { hunt, javelin } = this;
    const { mine } = hunt;
    const { missile } = mine;
    javelin.hurl(missile, this.target.copy(missile.position).addScaledVector(mine.velocity, 0.4), 0.4, mine.s, 5);
    this.judging = false;
    this.abandon();
  }

  private abandon(why = 'dropped'): void {
    const { hunt } = this;
    hunt.gait.withheld = false;
    hunt.finish(why);
  }

  release(): void {
    const { hunt } = this;
    const { missile } = hunt.mine;
    if (missile.held) this.drop();
    this.judging = false;
  }

  forget(): void {
    this.judging = false;
    this.stage = Stage.Fetch;
  }

  shift(dx: number, dy: number, dz: number): void {
    this.javelin.shift(dx, dy, dz);

    for (const spot of [this.target, this.grip]) {
      spot.x += dx;
      spot.y += dy;
      spot.z += dz;
    }
  }
}
