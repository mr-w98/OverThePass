import { Menu } from './Menu';
import { type Condition, ConditionPart, PARTS, PART_INFO } from './condition';
import { create, createKeys } from './dom';

export interface InspectView {
  focus(part: ConditionPart | null): void;
  hover(part: ConditionPart | null): void;
  turn(x: number, y: number): void;
  zoom(amount: number): void;
}

interface Row {
  item: HTMLButtonElement;
  text: HTMLElement;
  percent: HTMLElement;
}

interface Mark {
  root: HTMLElement;
  text: HTMLElement;
}

const TURN_STEP = 0.42;
const ZOOM_STEP = 0.16;

export class InspectPanel {
  readonly stage = create('div', 'inspect-stage');
  view: InspectView | null = null;

  private readonly note = create('p', 'note');
  private readonly whole: Row;
  private readonly layer = create('div', 'marks');
  private readonly rows = new Map<ConditionPart, Row>();
  private readonly marks = new Map<ConditionPart, Mark>();
  private readonly menu: Menu;

  constructor(private readonly root: HTMLElement, close: () => void) {
    const title = create('h2', '', '바이크 상태');
    title.id = 'inspected';
    const list = create('nav', 'menu');
    list.setAttribute('aria-label', '부위');
    this.whole = this.createRow('전체', list);

    for (const part of PARTS) {
      this.rows.set(part, this.createRow(PART_INFO[part].name, list));
    }

    const { layer } = this;
    layer.setAttribute('aria-hidden', 'true');

    for (const part of PARTS) {
      const mark = { root: create('div', 'mark'), text: create('span') };
      mark.root.append(create('i'), mark.text);
      layer.append(mark.root);
      this.marks.set(part, mark);
    }

    const back = create('button', 'inspect-close');
    back.type = 'button';
    back.append(create('span', '', '돌아가기'), ...createKeys(['Esc']));
    back.addEventListener('click', close);

    const guide = create('p', 'inspect-guide');
    const mouse = create('span', 'keyboard-only', '끌어서 돌리고, 휠로 가까이 봅니다');
    const touch = create('span', 'touch-only', '끌어서 돌리고, 두 손가락으로 가까이 봅니다');
    guide.append(mouse, touch);

    const column = create('div', 'inspect-column');
    column.append(title, this.note, list);
    root.append(this.stage, layer, column, guide, back);
    this.menu = new Menu(
      list,
      (index) => {
        this.view?.focus(index === 0 ? null : PARTS[index - 1]);
      },
      false,
    );
    this.bindHover();
  }

  private bindHover(): void {
    for (const [part, { item }] of this.rows) {
      item.addEventListener('pointermove', (event) => {
        if (event.pointerType === 'mouse' && (event.movementX !== 0 || event.movementY !== 0)) this.view?.hover(part);
      });
      item.addEventListener('pointerleave', () => {
        this.view?.hover(null);
      });
    }
  }

  private createRow(name: string, list: HTMLElement): Row {
    const item = create('button', 'item');
    const text = create('small');
    const percent = create('b');
    item.type = 'button';
    item.append(create('span', '', name), text, percent);
    list.append(item);

    return { item, text, percent };
  }

  open(condition: Condition): void {
    this.fill(this.whole, condition.percent, '', condition.percent / 100);
    this.note.textContent = condition.percent > 0 ? '' : '망가진 곳이 없습니다';

    for (const part of PARTS) {
      const { level, percent, text } = condition.parts[part];
      const row = this.rows.get(part);
      const mark = this.marks.get(part);
      if (row) this.fill(row, percent, text, level);
      if (!mark) continue;

      mark.root.classList.toggle('hurt', percent > 0);
      mark.root.style.setProperty('--harm', level.toFixed(2));
      mark.text.replaceChildren(PART_INFO[part].name + ' ', create('b', '', percent > 0 ? text + ' ' + percent + '%' : text));
    }

    this.menu.open();
  }

  private fill(row: Row, percent: number, text: string, level: number): void {
    row.item.classList.toggle('hurt', percent > 0);
    row.item.style.setProperty('--harm', level.toFixed(2));
    row.text.textContent = text;
    row.percent.textContent = percent + '%';
  }

  choose(part: ConditionPart | null): void {
    this.menu.select(part ? PARTS.indexOf(part) + 1 : 0);
  }

  highlight(part: ConditionPart | null): void {
    this.layer.classList.toggle('pointed', part !== null);

    for (const [name, mark] of this.marks) {
      mark.root.classList.toggle('current', name === part);
    }
  }

  mark(part: ConditionPart, x: number, y: number, shown: boolean): void {
    const mark = this.marks.get(part);
    if (!mark) return;

    mark.root.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    mark.root.classList.toggle('behind', !shown);
    mark.root.classList.toggle('flipped', x > innerWidth * 0.7);
  }

  get columnWidth(): number {
    const column = this.root.querySelector('.inspect-column .menu');

    return column ? column.getBoundingClientRect().right : 0;
  }

  settle(): void {
    this.menu.settle();
  }

  key(code: string): boolean {
    switch (code) {
      case 'ArrowUp':
      case 'KeyW':
        this.menu.move(-1);
        return true;
      case 'ArrowDown':
      case 'KeyS':
        this.menu.move(1);
        return true;
      case 'ArrowLeft':
      case 'KeyA':
        this.view?.turn(-TURN_STEP, 0);
        return true;
      case 'ArrowRight':
      case 'KeyD':
        this.view?.turn(TURN_STEP, 0);
        return true;
      case 'Equal':
      case 'NumpadAdd':
        this.view?.zoom(-ZOOM_STEP);
        return true;
      case 'Minus':
      case 'NumpadSubtract':
        this.view?.zoom(ZOOM_STEP);
        return true;
      default:
        return ['Enter', 'NumpadEnter', 'Space'].includes(code);
    }
  }
}
