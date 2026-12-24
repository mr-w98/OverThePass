import { element } from './dom';

export interface TouchChange {
  steer?: number;
  throttle?: number;
  brake?: number;
  rearBrake?: number;
  tuck?: number;
}

const TUCK_RISE = 10;

export class TouchPads {
  constructor(private readonly send: (change: TouchChange) => void, pause: () => void, recover: () => void) {
    this.bindSteer(element('touch-steer'));
    this.bindThrottle(element('touch-throttle'));
    this.bindHold(element('touch-brake'), 'brake', 0.85);
    this.bindHold(element('touch-rear'), 'rearBrake', 1);

    element('touch-pause').addEventListener('click', pause);
    element('touch-recover').addEventListener('click', recover);
  }

  private bindSteer(pad: HTMLElement): void {
    const slide = (event: PointerEvent): void => {
      const box = pad.getBoundingClientRect();
      const reach = Math.max(-1, Math.min(1, (event.clientX - box.left - box.width / 2) / (box.width * 0.42)));
      pad.style.setProperty('--slide', (reach * box.width * 0.42).toFixed(1) + 'px');
      this.send({ steer: -Math.sign(reach) * Math.abs(reach) ** 1.25 });
    };

    this.track(
      pad,
      slide,
      () => {
        pad.style.setProperty('--slide', '0px');
        this.send({ steer: 0 });
      },
      slide,
    );
  }

  private bindThrottle(pad: HTMLElement): void {
    const lean = (tucked: boolean): void => {
      pad.classList.toggle('tucked', tucked);
      this.send({ tuck: Number(tucked) });
    };

    this.track(
      pad,
      () => {
        this.send({ throttle: 0.85 });
      },
      () => {
        this.send({ throttle: 0 });
        lean(false);
      },
      ({ clientY }) => {
        lean(clientY < pad.getBoundingClientRect().top - TUCK_RISE);
      },
    );
  }

  private bindHold(pad: HTMLElement, name: 'brake' | 'rearBrake', amount: number): void {
    this.track(
      pad,
      () => {
        this.send({ [name]: amount });
      },
      () => {
        this.send({ [name]: 0 });
      },
    );
  }

  private track(pad: HTMLElement, down: (event: PointerEvent) => void, up: () => void, move?: (event: PointerEvent) => void): void {
    let pointer: number | null = null;

    const release = (event: PointerEvent): void => {
      if (event.pointerId !== pointer) return;

      pointer = null;
      pad.classList.remove('held');
      up();
    };

    pad.addEventListener('pointerdown', (event) => {
      if (pointer !== null) return;

      event.preventDefault();
      pointer = event.pointerId;
      pad.setPointerCapture(event.pointerId);
      pad.classList.add('held');
      down(event);
    });
    pad.addEventListener('pointermove', (event) => {
      if (event.pointerId === pointer) move?.(event);
    });
    pad.addEventListener('pointerup', release);
    pad.addEventListener('pointercancel', release);
    pad.addEventListener('lostpointercapture', release);
  }
}
