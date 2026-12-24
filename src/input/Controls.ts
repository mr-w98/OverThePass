import type { ControlInput } from '../core/types';
import { clamp, lerp, saturate, smoothstep } from '../core/math';

export type ControlAction = 'pause' | 'recover' | 'mute' | 'confirm' | 'fps';

enum Command {
  Throttle = 0,
  Brake = 1,
  Left = 2,
  Right = 3,
  RearBrake = 4,
  Tuck = 5,
}

const KEYS: Record<string, Command> = {
  KeyW: Command.Throttle,
  ArrowUp: Command.Throttle,
  KeyS: Command.Brake,
  ArrowDown: Command.Brake,
  KeyA: Command.Left,
  ArrowLeft: Command.Left,
  KeyD: Command.Right,
  ArrowRight: Command.Right,
  Space: Command.RearBrake,
  ShiftLeft: Command.Tuck,
  ShiftRight: Command.Tuck,
  KeyC: Command.Tuck,
};

const ACTIONS: Record<string, ControlAction> = {
  Escape: 'pause',
  KeyR: 'recover',
  KeyM: 'mute',
  Enter: 'confirm',
  NumpadEnter: 'confirm',
  KeyF: 'fps',
};

const SCROLLING = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'PageUp', 'PageDown']);
const FORM_TAGS = new Set(['INPUT', 'BUTTON', 'SELECT', 'TEXTAREA']);

const approach = (value: number, target: number, amount: number): number => {
  return value < target ? Math.min(target, value + amount) : Math.max(target, value - amount);
};

export interface TouchInput {
  steer: number;
  throttle: number;
  brake: number;
  rearBrake: number;
  tuck: number;
}

export class Controls {
  readonly input: ControlInput = { throttle: 0, brake: 0, rearBrake: 0, steer: 0, tuck: 0 };
  onAction: (action: ControlAction) => void = () => {
    return;
  };

  private readonly held = new Set<string>();
  private readonly tapped = new Set<Command>();
  private readonly touch: TouchInput = { steer: 0, throttle: 0, brake: 0, rearBrake: 0, tuck: 0 };
  private latestSide = 0;
  private throttleHold = 0;

  constructor(private readonly target: Window) {
    target.addEventListener('keydown', this.handleDown);
    target.addEventListener('keyup', this.handleUp);
    target.addEventListener('blur', this.handleBlur);
    target.document?.addEventListener('visibilitychange', this.handleVisibility);
  }

  update(dt: number, speed: number): void {
    const step = clamp(dt, 0, 0.1);
    this.shapeThrottle(step);
    this.shapeBrake(step);
    this.shapeSteer(step, speed);
    this.shapeExtras(step);
    this.tapped.clear();
  }

  setTouch(partial: Partial<TouchInput>): void {
    if (partial.steer !== undefined) this.touch.steer = clamp(partial.steer, -1, 1);
    if (partial.throttle !== undefined) this.touch.throttle = saturate(partial.throttle);
    if (partial.brake !== undefined) this.touch.brake = saturate(partial.brake);
    if (partial.rearBrake !== undefined) this.touch.rearBrake = saturate(partial.rearBrake);
    if (partial.tuck !== undefined) this.touch.tuck = saturate(partial.tuck);
  }

  releaseAll(): void {
    this.held.clear();
    this.tapped.clear();
    this.touch.steer = 0;
    this.touch.throttle = 0;
    this.touch.brake = 0;
    this.touch.rearBrake = 0;
    this.touch.tuck = 0;
    this.latestSide = 0;
    this.throttleHold = 0;
    this.input.throttle = 0;
    this.input.brake = 0;
    this.input.rearBrake = 0;
    this.input.steer = 0;
    this.input.tuck = 0;
  }

  dispose(): void {
    this.releaseAll();
    this.target.removeEventListener('keydown', this.handleDown);
    this.target.removeEventListener('keyup', this.handleUp);
    this.target.removeEventListener('blur', this.handleBlur);
    this.target.document?.removeEventListener('visibilitychange', this.handleVisibility);
  }

  private active(command: Command): boolean {
    if (this.tapped.has(command)) return true;

    for (const code of this.held) {
      if (KEYS[code] === command) return true;
    }

    return false;
  }

  private shapeThrottle(dt: number): void {
    const open = this.active(Command.Throttle);
    this.throttleHold = open ? this.throttleHold + dt : Math.max(0, this.throttleHold - dt * 2.5);

    const ceiling = 0.6 + 0.2 * smoothstep(0, 1, this.throttleHold) + 0.2 * smoothstep(1.4, 4, this.throttleHold);
    const wanted = Math.max(open ? ceiling : 0, this.touch.throttle);
    const rate = wanted > this.input.throttle ? 2.4 : 3.6;
    this.input.throttle = approach(this.input.throttle, wanted, rate * dt);
  }

  private shapeBrake(dt: number): void {
    const wanted = Math.max(this.active(Command.Brake) ? 1 : 0, this.touch.brake);
    const rate = wanted > this.input.brake ? lerp(6.4, 2.4, smoothstep(0.4, 0.8, this.input.brake)) : 7.5;
    this.input.brake = approach(this.input.brake, wanted, rate * dt);
  }

  private shapeExtras(dt: number): void {
    const rear = Math.max(this.active(Command.RearBrake) ? 1 : 0, this.touch.rearBrake);
    this.input.rearBrake = approach(this.input.rearBrake, rear, (rear > this.input.rearBrake ? 4.6 : 8.5) * dt);

    const tuck = Math.max(this.active(Command.Tuck) ? 1 : 0, this.touch.tuck);
    this.input.tuck = approach(this.input.tuck, tuck, 3.4 * dt);
  }

  private shapeSteer(dt: number, speed: number): void {
    const left = this.active(Command.Left);
    const right = this.active(Command.Right);
    const side = left && right ? this.latestSide : Number(left) - Number(right);

    if (side === 0) {
      const tracking = Math.abs(this.touch.steer) > 0.01 ? 9 : lerp(3.6, 3, smoothstep(12, 30, speed));
      this.input.steer = approach(this.input.steer, this.touch.steer, tracking * dt);

      return;
    }

    const fast = smoothstep(18, 40, speed);
    const start = lerp(0.32, 0.28, smoothstep(3, 14, speed)) * (1 - 0.35 * fast);
    if (this.input.steer * side < start) this.input.steer = start * side;

    const reached = Math.abs(this.input.steer);
    const plateau = lerp(0.62, 0.42, fast);
    const quick = lerp(2.8, 2, smoothstep(3, 14, speed)) * (1 - 0.4 * fast);
    const deep = lerp(1.6, 0.52, smoothstep(3, 13, speed));
    const attack = lerp(quick, deep, smoothstep(plateau - 0.12, plateau + 0.04, reached));
    this.input.steer = approach(this.input.steer, side, attack * dt);
  }

  private readonly handleDown = (event: KeyboardEvent): void => {
    const element = event.target as { tagName?: string } | null;
    const inForm = element?.tagName !== undefined && FORM_TAGS.has(element.tagName);

    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (SCROLLING.has(event.code) && !inForm) event.preventDefault();
    if (event.repeat) return;

    const action = ACTIONS[event.code];

    if (action === 'confirm' && inForm) return;

    if (action) {
      event.preventDefault();
      this.onAction(action);

      return;
    }

    const command = KEYS[event.code];

    if (command === undefined || (inForm && (element?.tagName === 'INPUT' || event.code === 'Space'))) return;

    this.held.add(event.code);
    this.tapped.add(command);

    if (command === Command.Left) this.latestSide = 1;
    if (command === Command.Right) this.latestSide = -1;
  };

  private readonly handleUp = (event: KeyboardEvent): void => {
    this.held.delete(event.code);
  };

  private readonly handleBlur = (): void => {
    this.releaseAll();
  };

  private readonly handleVisibility = (): void => {
    if (this.target.document?.hidden) this.releaseAll();
  };
}
