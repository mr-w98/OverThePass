import type { DamageState } from '../core/types';
import { DRAWING_BOX, FRAME_LINES, FRAME_SHAPES, PART_DETAILS, PART_SHAPES, SEAT_SHAPE } from './bikeDrawing';
import { Condition, ConditionPart, PARTS, PART_INFO, SOUND } from './condition';
import { create, createKeys, element } from './dom';

const SPACE = 'http://www.w3.org/2000/svg';
const DRAW_ORDER: readonly ConditionPart[] = [
  ConditionPart.Exhaust,
  ConditionPart.Engine,
  ConditionPart.Rear,
  ConditionPart.Side,
  ConditionPart.Tank,
  ConditionPart.Front,
  ConditionPart.Headlight,
  ConditionPart.Bars,
  ConditionPart.Gauge,
  ConditionPart.Mirrors,
  ConditionPart.Indicators,
];
const NOTE_TIME = 3.6;
const FADE_TIME = 0.26;
const NOISE = 0.004;

const shape = (name: 'svg' | 'g' | 'path', className = '', d = ''): SVGElement => {
  const node = document.createElementNS(SPACE, name);
  if (className) node.setAttribute('class', className);
  if (d) node.setAttribute('d', d);

  return node;
};

export class ConditionHud {
  readonly condition = new Condition();

  private readonly root = element('condition');
  private readonly note = create('span', 'condition-note');
  private readonly groups = new Map<ConditionPart, SVGElement>();
  private readonly known = new Map<ConditionPart, number>();
  private readonly growth = new Map<ConditionPart, number>();
  private remaining = 0;
  private primed = false;

  constructor(open: () => void) {
    this.root.append(this.note, this.draw(), create('span', 'condition-key keyboard-only'));
    this.root.querySelector('.condition-key')?.append(...createKeys(['B']));
    this.root.addEventListener('click', open);
    this.reset();
  }

  private draw(): SVGElement {
    const drawing = shape('svg');
    drawing.setAttribute('viewBox', DRAWING_BOX);
    drawing.setAttribute('aria-hidden', 'true');
    drawing.append(shape('path', 'shade', FRAME_LINES + FRAME_SHAPES + SEAT_SHAPE + Object.values(PART_SHAPES).join('')));

    const frame = shape('g', 'frame');
    frame.append(shape('path', 'lines', FRAME_LINES), shape('path', '', FRAME_SHAPES));

    const seat = shape('g', 'part');
    seat.append(shape('path', '', SEAT_SHAPE));

    for (const part of DRAW_ORDER) {
      const group = shape('g', 'part');
      const detail = PART_DETAILS[part];
      group.append(shape('path', '', PART_SHAPES[part]));
      if (detail) group.append(shape('path', 'detail', detail));
      this.groups.set(part, group);
      drawing.append(group);
      if (part === ConditionPart.Engine) drawing.append(frame, seat);
    }

    return drawing;
  }

  reset(): void {
    this.primed = false;
    this.known.clear();
    this.dismiss();

    for (const part of PARTS) {
      this.paint(part, 0);
    }
  }

  dismiss(): void {
    this.remaining = 0;
    this.growth.clear();
    this.root.hidden = true;
    this.root.classList.remove('leaving');

    for (const group of this.groups.values()) {
      group.classList.remove('fresh');

      for (const animation of group.getAnimations()) {
        animation.cancel();
      }
    }
  }

  update(damage: Readonly<DamageState>, elapsed: number): void {
    this.condition.read(damage);
    let hurt = false;

    for (const part of PARTS) {
      const { level, percent } = this.condition.parts[part];
      const before = this.known.get(part) ?? 0;
      const first = before <= SOUND && percent > 0;

      if (this.primed && Math.abs(level - before) <= NOISE && !first) continue;

      this.known.set(part, level);
      this.paint(part, level);

      if (!this.primed || level <= before || percent === 0) continue;

      this.growth.set(part, (this.growth.get(part) ?? 0) + level - Math.max(before, 0));
      this.flash(part);
      hurt = true;
    }

    this.primed = true;

    if (hurt) {
      this.tell();
    } else if (this.remaining > 0) {
      this.wane(elapsed);
    }
  }

  private wane(elapsed: number): void {
    this.remaining -= elapsed;
    this.root.classList.toggle('leaving', this.remaining < FADE_TIME);
    if (this.remaining <= 0) this.dismiss();
  }

  private paint(part: ConditionPart, level: number): void {
    const group = this.groups.get(part);
    if (!group) return;

    group.classList.toggle('hurt', level > SOUND);
    group.classList.toggle('gone', level > 0.994 && PART_INFO[part].loose === true);
    group.style.setProperty('--harm', level.toFixed(2));
  }

  private flash(part: ConditionPart): void {
    const group = this.groups.get(part);
    if (!group || group.getAnimations().length > 0) return;

    group.classList.add('fresh');
    group.animate([{ opacity: 0.15 }, { opacity: 1, offset: 0.3 }, { opacity: 0.35, offset: 0.55 }, { opacity: 1 }], { duration: 720, easing: 'ease-out' });
  }

  private tell(): void {
    const [worst] = [...this.growth].reduce((most, entry) => (entry[1] > most[1] ? entry : most));
    const { text } = this.condition.parts[worst];
    this.note.replaceChildren(PART_INFO[worst].name + ' ', create('b', '', text));
    this.root.setAttribute('aria-label', `${PART_INFO[worst].name} ${text}, 바이크 상태 보기`);
    this.root.classList.remove('leaving');
    this.root.hidden = false;
    this.remaining = NOTE_TIME + FADE_TIME;
  }
}
