import { type GameSettings, Preset, type SettingsStore } from '../core/settings';
import { create, createCursor, createKeys } from './dom';
import { CONTROLS, type Choice, type ChoiceOption, Cost, GRAPHICS, KEYS, type Option, type OptionGroup, type RangeOption, SOUND, defaultsFor } from './options';

type Tab = 'graphics' | 'controls' | 'sound';

const TABS: [Tab, string, OptionGroup[]][] = [
  ['graphics', '그래픽', GRAPHICS],
  ['controls', '조작', CONTROLS],
  ['sound', '소리', SOUND],
];

const COSTS: Record<Cost, string> = {
  [Cost.None]: '없음',
  [Cost.Light]: '작음',
  [Cost.Medium]: '보통',
  [Cost.Heavy]: '큼',
};

interface Row {
  option: Option;
  root: HTMLElement;
  focus: HTMLElement;
  render(settings: GameSettings): void;
  adjust(direction: number, fine: boolean): void;
}

export class SettingsPanel {
  private readonly tabs = new Map<Tab, HTMLButtonElement>();
  private readonly list = create('div', 'rows');
  private readonly cursor = createCursor();
  private readonly help = create('p', 'help');
  private readonly rate = create('b');
  private readonly reset = create('button', '', '기본값으로');
  private rows: Row[] = [];
  private tab: Tab = 'graphics';
  private index = 0;
  private base: Exclude<Preset, Preset.Custom> = Preset.High;
  private opened = false;

  constructor(
    private readonly root: HTMLElement,
    private readonly store: SettingsStore,
    private readonly leave: () => void,
  ) {
    this.remember(store.current);
    this.build();
    this.open('graphics');

    store.subscribe((settings) => {
      this.remember(settings);
      this.render(settings);
    });
    addEventListener('resize', () => {
      this.render(this.store.current);
      this.settle();
    });
  }

  private remember(settings: GameSettings): void {
    if (settings.graphics.preset !== Preset.Custom) this.base = settings.graphics.preset;
  }

  private build(): void {
    const header = create('div', 'head');
    const tabs = create('div', 'tabs');
    const [earlier, later] = createKeys(['Q', 'E']);
    tabs.setAttribute('role', 'tablist');
    earlier.classList.add('keyboard-only');
    later.classList.add('keyboard-only');
    header.append(earlier, tabs, later);

    for (const [name, label] of TABS) {
      const button = create('button', 'tab', label);
      button.type = 'button';
      button.setAttribute('role', 'tab');
      button.addEventListener('click', () => {
        this.open(name);
        this.focusRow();
      });
      this.tabs.set(name, button);
      tabs.append(button);
    }

    const meter = create('div', 'meter');
    meter.append(this.rate);
    header.append(meter);

    const foot = create('div', 'foot');
    const actions = create('div', 'actions');
    const back = create('button', '', '뒤로');
    const [escape] = createKeys(['Esc']);
    escape.classList.add('keyboard-only');
    back.append(escape);
    back.type = 'button';
    back.addEventListener('click', this.leave);
    this.reset.type = 'button';
    this.reset.addEventListener('click', () => {
      this.store.update(defaultsFor(this.tab, this.base));
    });

    const prompt = create('div', 'prompt keyboard-only');

    for (const [keys, text] of [
      [['↑', '↓'], '고르기'],
      [['←', '→'], '바꾸기'],
    ] as const) {
      const hint = create('span');
      hint.append(...createKeys(keys), text);
      prompt.append(hint);
    }

    actions.append(back, this.reset, prompt);
    foot.append(this.help, actions);
    this.list.setAttribute('role', 'tabpanel');
    this.root.append(header, this.list, foot);
  }

  private open(tab: Tab): void {
    this.tab = tab;
    this.index = 0;
    this.rows = [];

    for (const [name, button] of this.tabs) {
      button.setAttribute('aria-selected', String(name === tab));
      button.tabIndex = name === tab ? 0 : -1;
    }

    const content: Node[] = [this.cursor];

    for (const group of TABS.find(([name]) => name === tab)?.[2] ?? []) {
      if (group.title) content.push(create('h3', '', group.title));

      for (const option of group.options) {
        const row = option.kind === 'range' ? this.rangeRow(option) : this.choiceRow(option);
        this.rows.push(row);
        content.push(row.root);
      }
    }

    if (tab === 'controls') content.push(create('h3', '', '키보드'), this.keyList());

    this.list.replaceChildren(...content);
    this.list.scrollTop = 0;
    this.render(this.store.current);
    this.select(0);
  }

  private keyList(): HTMLElement {
    const list = create('dl', 'keylist');

    for (const [keys, text] of KEYS) {
      const item = create('div');
      const term = create('dt');
      term.append(...createKeys(keys));
      item.append(term, create('dd', '', text));
      list.append(item);
    }

    return list;
  }

  private frame(option: Option): { root: HTMLElement; name: HTMLElement; detail: HTMLElement } {
    const root = create('div', 'row');
    const name = create('div', 'name', option.label);
    const detail = create('small');
    name.id = 'option-' + option.id;
    if (option.detail) name.append(detail);
    root.append(name);

    root.addEventListener('pointerenter', (event) => {
      if (event.pointerType === 'mouse') this.select(this.rows.findIndex((row) => row.root === root));
    });
    root.addEventListener('pointerdown', () => {
      this.select(this.rows.findIndex((row) => row.root === root));
    });
    root.addEventListener('focusin', () => {
      this.select(this.rows.findIndex((row) => row.root === root));
    });

    return { root, name, detail };
  }

  private choiceRow(option: ChoiceOption): Row {
    const { root, name, detail } = this.frame(option);
    const control = create('div', 'choice');
    const previous = create('button', 'step');
    const next = create('button', 'step next');
    const value = create('div', 'value');
    const dashes = create('div', 'dashes');
    let choices: Choice[] = [];
    let at = 0;

    const put = (index: number): void => {
      const choice = choices[index];
      if (choice) this.store.update(option.write(this.store.current, choice.value));
    };

    control.tabIndex = 0;
    control.setAttribute('role', 'spinbutton');
    control.setAttribute('aria-labelledby', name.id);
    previous.type = 'button';
    previous.tabIndex = -1;
    previous.setAttribute('aria-label', '이전 값');
    previous.addEventListener('click', () => {
      put(at - 1);
    });
    next.type = 'button';
    next.tabIndex = -1;
    next.setAttribute('aria-label', '다음 값');
    next.addEventListener('click', () => {
      put(at + 1);
    });
    control.append(previous, value, next, dashes);
    root.append(control);

    return {
      option,
      root,
      focus: control,
      adjust: (direction) => {
        put(at + direction);
      },
      render: (settings) => {
        choices = option.choices(settings);
        at = Math.max(0, choices.findIndex((choice) => choice.value === option.read(settings)));
        value.textContent = choices[at].label;
        detail.textContent = option.detail?.(settings) ?? '';
        previous.disabled = at === 0;
        next.disabled = at === choices.length - 1;
        control.setAttribute('aria-valuenow', String(at + 1));
        control.setAttribute('aria-valuemin', '1');
        control.setAttribute('aria-valuemax', String(choices.length));
        control.setAttribute('aria-valuetext', choices[at].label);

        while (dashes.childElementCount > choices.length) {
          dashes.lastElementChild?.remove();
        }

        while (dashes.childElementCount < choices.length) {
          const dash = create('button');
          const index = dashes.childElementCount;
          dash.type = 'button';
          dash.tabIndex = -1;
          dash.addEventListener('click', () => {
            put(index);
          });
          dashes.append(dash);
        }

        [...dashes.children].forEach((dash, index) => {
          dash.setAttribute('aria-label', choices[index].label);
          dash.setAttribute('aria-checked', String(index === at));
        });
      },
    };
  }

  private rangeRow(option: RangeOption): Row {
    const { root, name, detail } = this.frame(option);
    const control = create('div', 'range');
    const input = create('input');
    const output = create('output');

    input.type = 'range';
    input.min = String(option.low);
    input.max = String(option.high);
    input.step = String(option.step);
    input.setAttribute('aria-labelledby', name.id);
    control.append(input, output);
    root.append(control);

    const put = (value: number): void => {
      const stepped = Math.round(value / option.step) * option.step;
      const bounded = Math.min(option.high, Math.max(option.low, Number(stepped.toFixed(4))));
      this.store.update(option.write(this.store.current, bounded));
    };

    input.addEventListener('input', () => {
      put(Number(input.value));
    });

    return {
      option,
      root,
      focus: input,
      adjust: (direction, fine) => {
        const stride = fine ? option.step : option.stride;
        const value = option.read(this.store.current) / stride;
        put((direction > 0 ? Math.floor(value + 1.0001) : Math.ceil(value - 1.0001)) * stride);
      },
      render: (settings) => {
        const value = option.read(settings);
        const text = option.format(value);
        input.value = String(value);
        input.style.setProperty('--fill', (((value - option.low) / (option.high - option.low)) * 100).toFixed(1) + '%');
        input.setAttribute('aria-valuetext', text);
        output.textContent = text;
        detail.textContent = option.detail?.(settings) ?? '';
      },
    };
  }

  private render(settings: GameSettings): void {
    for (const row of this.rows) {
      row.render(settings);
    }

    this.explain();
  }

  private select(index: number): void {
    if (index < 0) return;

    this.index = index;
    this.rows.forEach((row, at) => {
      row.root.classList.toggle('current', at === index);
    });
    this.settle();
    this.explain();
  }

  private explain(): void {
    const row = this.rows[this.index];
    if (!row) return;

    const { option } = row;
    let text = option.help;

    if (option.kind === 'choice' && !text) {
      const value = option.read(this.store.current);
      text = option.choices(this.store.current).find((choice) => choice.value === value)?.help ?? '';
    }

    this.help.replaceChildren(create('span', '', text));

    if (this.tab === 'graphics' && option.id !== 'preset') {
      const cost = create('span', 'cost', '성능 부담 ');
      cost.append(create('b', '', COSTS[option.cost]));
      this.help.append(cost);
    }
  }

  private settle(): void {
    const row = this.rows[this.index]?.root;
    if (row) this.list.style.setProperty('--at', String(row.offsetTop + row.offsetHeight / 2));
  }

  private reveal(): void {
    const row = this.rows[this.index]?.root;
    if (!row) return;

    const margin = row.offsetHeight * 1.6;
    const top = this.index === 0 ? 0 : row.offsetTop - margin;
    const bottom = row.offsetTop + row.offsetHeight + margin;

    if (top < this.list.scrollTop) this.list.scrollTop = Math.max(0, top);
    if (bottom > this.list.scrollTop + this.list.clientHeight) this.list.scrollTop = bottom - this.list.clientHeight;
  }

  private focusRow(): void {
    this.rows[this.index]?.focus.focus({ preventScroll: true });
    this.reveal();
  }

  private turn(step: number): void {
    const names = TABS.map(([name]) => name);
    const at = (names.indexOf(this.tab) + step + names.length) % names.length;
    this.open(names[at]);
    this.focusRow();
  }

  enter(): void {
    if (this.opened) this.open(this.tab);

    this.opened = true;
    this.focusRow();
  }

  key(code: string, fine: boolean): boolean {
    const onButton = document.activeElement instanceof HTMLButtonElement && this.root.contains(document.activeElement);

    switch (code) {
      case 'ArrowUp':
      case 'KeyW':
        this.select(onButton ? this.index : Math.max(0, this.index - 1));
        this.focusRow();
        return true;
      case 'ArrowDown':
      case 'KeyS':
        this.select(onButton ? this.index : Math.min(this.rows.length - 1, this.index + 1));
        this.focusRow();
        return true;
      case 'ArrowLeft':
      case 'KeyA':
        this.rows[this.index]?.adjust(-1, fine);
        return true;
      case 'ArrowRight':
      case 'KeyD':
        this.rows[this.index]?.adjust(1, fine);
        return true;
      case 'KeyQ':
        this.turn(-1);
        return true;
      case 'KeyE':
        this.turn(1);
        return true;
      case 'Enter':
      case 'Space':
        if (onButton) (document.activeElement as HTMLButtonElement).click();
        return true;
      default:
        return false;
    }
  }

  measure(fps: string, frame: string): void {
    this.rate.textContent = fps + ' fps  ' + frame + ' ms';
  }

  setGpu(name: string): void {
    this.rate.title = name;
  }
}
