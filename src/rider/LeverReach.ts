import { clamp, saturate, smoothstep } from '../core/math';
import type { RideState } from '../core/types';

const ASKED = 0.015;
const READY_TIME = 0.5;
const RELEASE_TIME = 1.1;
const RESTING = 0.7;
const BEYOND = 1.03;
const HELD = 0.015;

const REACH_TIME = 0.1;
const SETTLE_TIME = 0.24;
const RETURN_TIME = 0.3;
const REACH_RATE = 54;
const SETTLE_RATE = 28;
const RETURN_RATE = 25;
const PRESS_RATE = 44;
const EASE_RATE = 12;
const PULL_RATE = 36;
const YIELD_RATE = 24;
const CLUTCH_RATE = 46;
const TRAILING = 0.92;
const BRISK = 4.5;

class Follower {
  velocity = 0;

  constructor(public value: number) {}

  follow(target: number, rate: number, dt: number): number {
    const fade = Math.exp(-rate * dt);
    const away = this.value - target;
    const drift = this.velocity + rate * away;
    const value = target + (away + drift * dt) * fade;
    this.velocity = (this.velocity - rate * drift * dt) * fade;
    this.value = clamp(value, 0, 1);
    if (this.value !== value) this.velocity = 0;

    return this.value;
  }

  rest(value: number): void {
    this.value = value;
    this.velocity = 0;
  }
}

export class FingerReach {
  private readonly over = new Follower(1);
  private readonly pressed = new Follower(RESTING);
  private aim = 1;

  constructor(private readonly pace: number) {}

  get haste(): number {
    return saturate(Math.abs(this.over.velocity) / BRISK);
  }

  get cover(): number {
    return this.over.value;
  }

  get touch(): number {
    return this.pressed.value;
  }

  get contact(): number {
    return smoothstep(0.88, 1, this.cover) * smoothstep(0.8, 1, this.touch);
  }

  update(wanted: boolean, holding: boolean, ready: boolean, dt: number): void {
    const near = wanted || holding || ready;
    const time = wanted ? REACH_TIME : near ? SETTLE_TIME : RETURN_TIME;
    const step = (dt * this.pace) / time;
    this.aim += clamp((near ? 1 : 0) - this.aim, -step, step);
    this.over.follow(this.aim, (wanted ? REACH_RATE : near ? SETTLE_RATE : RETURN_RATE) * this.pace, dt);
    this.pressed.follow(wanted || holding ? BEYOND : RESTING, (wanted ? PRESS_RATE : EASE_RATE) * this.pace, dt);
  }

  rest(): void {
    this.aim = 1;
    this.over.rest(1);
    this.pressed.rest(RESTING);
  }
}

export class LeverReach {
  readonly fingers: readonly [FingerReach, FingerReach] = [new FingerReach(1), new FingerReach(TRAILING)];

  private readonly front = new Follower(0);
  private readonly left = new Follower(0);
  private readiness = 1;
  private ready = true;

  get cover(): number {
    return this.fingers[0].cover;
  }

  get touch(): number {
    return this.fingers[0].touch * this.fingers[0].cover;
  }

  get loosen(): number {
    return this.fingers[1].haste;
  }

  get pull(): number {
    return this.front.value;
  }

  get clutch(): number {
    return this.left.value;
  }

  update(asked: number, state: Pick<RideState, 'brake' | 'brakeRear' | 'throttle' | 'clutch'>, dt: number): void {
    const wanted = Math.max(asked, state.brake) > ASKED;
    this.prepare(wanted, state, dt);

    for (const finger of this.fingers) {
      finger.update(wanted, this.pull > HELD, this.ready, dt);
    }

    const pull = saturate(state.brake) * this.fingers[0].contact;
    this.front.follow(pull, pull > this.pull ? PULL_RATE : YIELD_RATE, dt);
    this.left.follow(saturate(state.clutch), CLUTCH_RATE, dt);
  }

  private prepare(wanted: boolean, { throttle, brakeRear }: Pick<RideState, 'throttle' | 'brakeRear'>, dt: number): void {
    if (wanted) {
      this.readiness = 1;
    } else if (brakeRear < ASKED) {
      const closing = (1 - smoothstep(0.1, 0.3, throttle)) / READY_TIME;
      const opening = smoothstep(0.3, 0.75, throttle) / RELEASE_TIME;
      this.readiness = saturate(this.readiness + (closing - opening) * dt);
    }

    if (this.readiness === 1) this.ready = true;
    if (this.readiness === 0) this.ready = false;
  }

  reset(): void {
    for (const finger of this.fingers) {
      finger.rest();
    }

    this.front.rest(0);
    this.left.rest(0);
    this.readiness = 1;
    this.ready = true;
  }
}
