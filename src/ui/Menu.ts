import { createCursor } from './dom';

export class Menu {
  private readonly items: HTMLButtonElement[];
  private current = 0;

  constructor(
    private readonly root: HTMLElement,
    private readonly onSelect: (index: number) => void = () => undefined,
    follow = true,
  ) {
    this.items = [...root.querySelectorAll<HTMLButtonElement>('.item')];
    root.prepend(createCursor());

    this.items.forEach((item, index) => {
      item.addEventListener('pointermove', (event) => {
        if (!follow || event.pointerType !== 'mouse' || index === this.current) return;
        if (event.movementX !== 0 || event.movementY !== 0) this.select(index);
      });
      item.addEventListener('click', () => {
        this.select(index);
      });
      item.addEventListener('focus', () => {
        this.select(index);
      });
    });
  }

  open(index = 0): void {
    this.select(index);
    this.items[index]?.focus({ preventScroll: true });
  }

  move(step: number): void {
    const count = this.items.length;
    this.select((this.current + step + count) % count);
    this.items[this.current].focus({ preventScroll: true });
  }

  activate(): void {
    this.items[this.current]?.click();
  }

  selectMatching(selector: string): void {
    const at = this.items.findIndex((item) => item.matches(selector));
    if (at >= 0) this.select(at);
  }

  settle(): void {
    const item = this.items[this.current];
    if (!item) return;

    this.root.style.setProperty('--at', String(item.offsetTop + item.offsetHeight / 2));
  }

  select(index: number): void {
    const changed = index !== this.current;
    this.current = index;
    this.items.forEach((item, at) => {
      item.setAttribute('aria-current', String(at === index));
    });
    this.settle();
    if (changed) this.onSelect(index);
  }
}
