import { create, element } from './dom';

const LONGEST_SPLIT = 900;

const spoken = (seconds: number): string => {
  const whole = Math.round(seconds);
  const minutes = Math.floor(whole / 60);
  const rest = whole % 60;

  return [minutes > 0 ? minutes + '분' : '', rest > 0 || minutes === 0 ? rest + '초' : ''].filter(Boolean).join(' ');
};

export class Milestone {
  private readonly root = element('milestone');
  private readonly split = create('b');
  private passed = -1;
  private since = -1;

  constructor() {
    this.root.append('지난 1 km', this.split);
    this.root.addEventListener('animationend', () => {
      this.clear();
    });
  }

  reset(): void {
    this.passed = -1;
    this.since = -1;
    this.clear();
  }

  clear(): void {
    this.root.classList.remove('passing');
  }

  follow(km: number, time: number, visible: boolean): string | null {
    const reached = Math.floor(km);

    if (this.passed < 0 || reached < this.passed) {
      this.passed = reached;
      this.since = -1;
    }

    if (reached === this.passed || !visible) return null;

    const split = this.since >= 0 && reached === this.passed + 1 ? time - this.since : reached === 1 ? time : -1;
    this.passed = reached;
    this.since = time;
    this.clear();

    if (split > 0 && split < LONGEST_SPLIT) {
      this.split.textContent = spoken(split);
      void this.root.offsetWidth;
      this.root.classList.add('passing');
    }

    return reached + ' km를 지났습니다';
  }
}
