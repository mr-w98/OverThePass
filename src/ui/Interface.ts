import './base.css';
import './screens.css';
import './settings.css';
import './hud.css';
import './inspect.css';
import type { SettingsStore } from '../core/settings';
import { type DamageState, MapId } from '../core/types';
import type { Condition } from './condition';
import { ConditionHud } from './ConditionHud';
import { create, createKeys, element } from './dom';
import { InspectPanel } from './InspectPanel';
import { Menu } from './Menu';
import { Milestone } from './Milestone';
import { KEYS } from './options';
import { Roadway } from './Roadway';
import { SettingsPanel } from './SettingsPanel';
import { type TouchChange, TouchPads } from './TouchPads';

export type Screen = 'loading' | 'title' | 'riding' | 'paused' | 'settings' | 'inspect' | 'crashed' | 'arrived' | 'failed';
export type RideGoal = 'goal' | 'endless' | 'roam';
export type HintId = 'rearBrake' | 'tuck' | 'recover' | 'pause' | 'look';

export interface InterfaceEvents {
  start(mode: RideGoal): void;
  preview(map: MapId): void;
  look(dx: number, dy: number): void;
  lookAhead(): void;
  resume(): void;
  restart(): void;
  toTitle(): void;
  pause(): void;
  recover(): void;
  standUp(): void;
  continueEndless(): void;
  touch(input: TouchChange): void;
  inspect(): void;
  leaveInspect(): void;
}

const LEGEND_KEYS = 6;
const MODES: readonly RideGoal[] = ['goal', 'endless', 'roam'];
const ROAM_ITEM = 2;
const SETTINGS_ITEM = 3;
const LOOK_SLACK = 3;
const POINTER_REST = 1800;
const HINT_TIME = 5200;
const READOUT_INTERVAL = 250;
const MENU_REST = 280;
const QUIET_KEYS = ['Enter', 'NumpadEnter', 'Space', 'KeyR'];

const HINTS: Record<HintId, [string[], string, string]> = {
  rearBrake: [['Space'], '뒷브레이크로 안쪽 파고들기', '커브에서 뒷브레이크를 누르면 안쪽으로 더 들어갑니다'],
  tuck: [['Shift'], '몸 숙여 속도 올리기', '가속을 누르면서 위로 밀면 몸을 숙입니다'],
  recover: [['R'], '도로로 돌아가기', '오른쪽 위 복귀를 누르면 도로로 돌아갑니다'],
  pause: [['Esc'], '일시정지', ''],
  look: [['드래그'], '주변 보기', '화면 위쪽을 밀면 주변이 보입니다'],
};

export class Interface {
  private current: Screen = 'loading';
  private returnTo: 'title' | 'paused' = 'title';
  private mode: RideGoal = 'goal';
  private ridden = 0;
  private readout = 0;
  private leaving = false;
  private restUntil = 0;
  private shownAt = 0;
  private readonly given = new Set<HintId>();
  private hintTimer = 0;
  private pointerTimer = 0;

  private readonly goal = element('goal');
  private readonly starts = ['start', 'start-endless', 'start-ridge'].map((id) => element(id));
  private readonly body = document.body;
  private readonly status = element('status');
  private readonly loadValue = element('load-value');
  private readonly fps = element('fps');
  private readonly rate = this.fps.querySelector('b') as HTMLElement;
  private readonly time = this.fps.querySelector('span') as HTMLElement;
  private readonly milestone = new Milestone();
  private readonly hud: ConditionHud;
  readonly inspection: InspectPanel;
  private readonly hintBox = element('hint');
  private readonly views = [...document.querySelectorAll<HTMLElement>('[data-view]')];
  private readonly menus = new Map<string, Menu>();
  private readonly roadway: Roadway;
  private readonly settings: SettingsPanel;

  constructor(store: SettingsStore, private readonly events: InterfaceEvents) {
    this.roadway = new Roadway(store.current.graphics.fieldOfView);
    this.settings = new SettingsPanel(this.view('settings'), store, () => {
      this.closeSettings();
    });

    this.hud = new ConditionHud(() => {
      this.events.inspect();
    });
    this.inspection = new InspectPanel(this.view('inspect'), () => {
      this.events.leaveInspect();
    });

    for (const view of this.views) {
      const menu = view.dataset.view === 'inspect' ? null : view.querySelector<HTMLElement>('.menu');
      if (menu) this.menus.set(view.dataset.view ?? '', new Menu(menu, view.dataset.view === 'title' ? this.previewItem : undefined));
    }

    for (const start of this.starts) {
      start.append(create('small', 'busy', '불러오는 중'));
    }

    this.fillLegend();
    this.bindActions();
    this.bindDevices();
    this.reflect(store.current.showFps);
    this.guard();

    store.subscribe((next) => {
      this.reflect(next.showFps);
    });
    addEventListener('resize', () => {
      this.roadway.draw(store.current.graphics.fieldOfView);
      this.settle();
    });
    document.fonts.ready
      .then(() => {
        this.settle();
      })
      .catch(() => undefined);
  }

  private readonly previewItem = (index: number): void => {
    if (this.current === 'title' && index < SETTINGS_ITEM) this.events.preview(index === ROAM_ITEM ? MapId.Ridge : MapId.Storm);
  };

  private settle(): void {
    this.menus.get(this.current)?.settle();
    if (this.current === 'inspect') this.inspection.settle();
  }

  private view(name: Screen): HTMLElement {
    const found = this.views.find((view) => view.dataset.view === name);

    if (!found) throw new Error(name);

    return found;
  }

  private fillLegend(): void {
    const legend = document.querySelector('dl.legend');

    for (const [keys, text] of KEYS.slice(0, LEGEND_KEYS - 1).concat([[['B'], '바이크 상태'], [['Esc'], '일시정지']])) {
      const item = create('div');
      const term = create('dt');
      term.append(...createKeys(keys.filter((key) => !/[↑↓←→]/.test(key))));
      item.append(term, create('dd', '', text));
      legend?.append(item);
    }
  }

  private get resting(): boolean {
    return this.leaving || performance.now() < this.restUntil;
  }

  private bindActions(): void {
    element('ui').addEventListener('click', this.swallow, { capture: true });

    const click = (id: string, action: () => void): void => {
      element(id).addEventListener('click', action);
    };

    click('start', () => {
      this.begin('goal');
    });
    click('start-endless', () => {
      this.begin('endless');
    });
    click('start-ridge', () => {
      this.begin('roam');
    });
    click('resume', () => {
      this.events.resume();
    });
    click('recover', () => {
      this.events.resume();
      this.events.recover();
    });
    click('condition-open', () => {
      this.events.inspect();
    });
    click('restart', () => {
      this.restart();
    });
    click('again', () => {
      this.restart();
    });
    click('onward', () => {
      this.mode = 'endless';
      this.milestone.reset();
      this.events.continueEndless();
    });
    click('stand', () => {
      this.events.standUp();
    });

    for (const button of document.querySelectorAll('[data-open="settings"]')) {
      button.addEventListener('click', () => {
        this.openSettings();
      });
    }

    for (const button of document.querySelectorAll('[data-home]')) {
      button.addEventListener('click', () => {
        this.events.toTitle();
      });
    }
  }

  private bindDevices(): void {
    new TouchPads(
      (change) => {
        this.events.touch(change);
      },
      () => {
        this.events.pause();
      },
      () => {
        this.events.recover();
      },
    );

    this.bindLook(element('view'));
    this.body.dataset.input = matchMedia('(pointer: coarse)').matches ? 'touch' : 'keyboard';
    addEventListener(
      'pointerdown',
      (event) => {
        this.body.dataset.input = event.pointerType === 'mouse' ? 'keyboard' : 'touch';
      },
      { capture: true },
    );
    addEventListener('pointermove', this.showPointer, { passive: true });
    addEventListener('keydown', this.handleKey, { capture: true });
    document.addEventListener('contextmenu', (event) => {
      event.preventDefault();
    });
  }

  private bindLook(view: HTMLElement): void {
    let pointer: number | null = null;
    let x = 0;
    let y = 0;
    let moved = 0;

    const release = (event: PointerEvent): void => {
      if (event.pointerId !== pointer) return;

      pointer = null;
      this.events.lookAhead();
    };

    view.addEventListener('pointerdown', (event) => {
      if (pointer !== null || this.current !== 'riding' || event.button > 0) return;

      pointer = event.pointerId;
      x = event.clientX;
      y = event.clientY;
      moved = 0;
      view.setPointerCapture(event.pointerId);
    });
    view.addEventListener('pointermove', (event) => {
      if (event.pointerId !== pointer) return;

      const dx = event.clientX - x;
      const dy = event.clientY - y;
      moved += Math.hypot(dx, dy);
      x = event.clientX;
      y = event.clientY;
      if (moved > LOOK_SLACK) this.events.look(dx / innerHeight, dy / innerHeight);
    });

    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      view.addEventListener(name, release);
    }
  }

  private readonly swallow = (event: MouseEvent): void => {
    const doubled = event.detail > 1 && performance.now() < this.shownAt + MENU_REST;
    if (!event.isTrusted || (!this.resting && !doubled)) return;

    event.preventDefault();
    event.stopImmediatePropagation();
  };

  private readonly showPointer = (event: PointerEvent): void => {
    if (event.pointerType !== 'mouse' || (event.movementX === 0 && event.movementY === 0)) return;

    this.body.dataset.pointer = 'moving';
    window.clearTimeout(this.pointerTimer);
    this.pointerTimer = window.setTimeout(() => {
      delete this.body.dataset.pointer;
    }, POINTER_REST);
  };

  private readonly handleKey = (event: KeyboardEvent): void => {
    this.body.dataset.input = 'keyboard';

    if (this.current === 'loading' && this.body.dataset.screen === 'failed' && ['Enter', 'NumpadEnter', 'Space'].includes(event.code)) {
      event.preventDefault();
      element('retry').click();

      return;
    }

    if (this.current === 'loading' || event.ctrlKey || event.metaKey || event.altKey) return;

    if (this.leaving && !['KeyM', 'KeyF'].includes(event.code) && !/^F\d/.test(event.code)) {
      event.preventDefault();
      event.stopPropagation();

      return;
    }

    if (event.code === 'KeyB' && ['riding', 'paused', 'crashed', 'arrived', 'inspect'].includes(this.current)) {
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;

      if (this.current === 'inspect') this.events.leaveInspect();
      else this.events.inspect();

      return;
    }

    if (this.current === 'riding') return;
    if (['KeyM', 'KeyF', 'Tab'].includes(event.code) || /^F\d/.test(event.code)) return;

    if (this.respond(event)) event.preventDefault();

    event.stopPropagation();
  };

  private respond(event: KeyboardEvent): boolean {
    const { code } = event;

    if (code === 'Escape' || code === 'Backspace') {
      if (!event.repeat) this.goBack();

      return true;
    }

    if ((event.repeat || this.resting) && QUIET_KEYS.includes(code)) return true;
    if (this.current === 'inspect') return this.inspection.key(code);
    if (this.current === 'settings') return this.settings.key(code === 'NumpadEnter' ? 'Enter' : code, event.shiftKey);

    const menu = this.menus.get(this.current);

    switch (code) {
      case 'ArrowUp':
      case 'ArrowLeft':
      case 'KeyW':
      case 'KeyA':
        menu?.move(-1);
        return true;
      case 'ArrowDown':
      case 'ArrowRight':
      case 'KeyS':
      case 'KeyD':
        menu?.move(1);
        return true;
      case 'Enter':
      case 'NumpadEnter':
      case 'Space':
        menu?.activate();
        return true;
      case 'KeyR':
        if (this.current === 'crashed') this.events.standUp();

        return this.current === 'crashed';
      default:
        return false;
    }
  }

  private goBack(): void {
    if (this.current === 'settings') this.closeSettings();
    else if (this.current === 'inspect') this.events.leaveInspect();
    else if (this.current === 'paused') this.events.resume();
  }

  private begin(mode: RideGoal): void {
    this.mode = mode;
    this.clearRide();
    this.events.start(mode);
  }

  await(mode: RideGoal | null): void {
    MODES.forEach((name, index) => {
      this.starts[index].setAttribute('aria-busy', String(name === mode));
    });

    if (mode) this.announce('불러오는 중');
  }

  private restart(): void {
    this.clearRide();
    this.events.restart();
  }

  private clearRide(): void {
    this.ridden = 0;
    this.milestone.reset();
    this.hud.reset();
  }

  private openSettings(): void {
    this.returnTo = this.current === 'paused' ? 'paused' : 'title';
    this.show('settings');
  }

  private closeSettings(): void {
    this.show(this.returnTo);
    const menu = this.menus.get(this.returnTo);
    menu?.select(SETTINGS_ITEM);
  }

  private reflect(showFps: boolean): void {
    this.body.dataset.fps = String(showFps);
  }

  private guard(): void {
    const visible = this.current === 'loading' ? 'title' : this.current;

    for (const view of this.views) {
      view.inert = (this.leaving || view.dataset.view !== visible) && view.dataset.view !== 'failed';
    }
  }

  private setLeaving(leaving: boolean): void {
    this.leaving = leaving;
    this.body.toggleAttribute('data-leaving', leaving);
  }

  get departing(): boolean {
    return this.leaving;
  }

  leave(): void {
    this.setLeaving(true);
    this.guard();
    this.blur();
  }

  private blur(): void {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  }

  get screen(): Screen {
    return this.current;
  }

  get backdrop(): Screen {
    return this.current === 'settings' ? this.returnTo : this.current;
  }

  progress(value: number): void {
    const bounded = Math.min(1, Math.max(0, value));
    this.loadValue.textContent = Math.round(bounded * 100) + '%';
    this.roadway.paint(bounded);
  }

  show(screen: Screen): void {
    if (screen !== 'riding') this.clearHint();
    if (screen !== 'riding') this.milestone.clear();
    if (screen === 'paused') element('ridden').textContent = this.ridden >= 0.1 ? this.ridden.toFixed(1) + ' km 달렸습니다' : '';

    if (screen === 'inspect' || screen === 'title') this.hud.dismiss();

    const interrupting = this.current === 'riding' && (screen === 'crashed' || screen === 'arrived');
    this.shownAt = performance.now();
    this.restUntil = interrupting ? this.shownAt + MENU_REST : 0;
    this.current = screen;
    this.setLeaving(false);
    this.body.dataset.screen = screen;
    this.guard();
    this.blur();

    if (screen === 'settings') this.settings.enter();
    else if (screen === 'inspect') this.inspection.open(this.hud.condition);
    else this.menus.get(screen)?.open(screen === 'title' ? MODES.indexOf(this.mode) : 0);
  }

  announce(text: string): void {
    this.status.textContent = text;
  }

  fail(title: string, text: string): void {
    element('failure-title').textContent = title;
    element('failure-text').textContent = text;
    this.show('failed');
  }

  frame(fps: number, frameMs: number): void {
    const now = performance.now();
    if (now - this.readout < READOUT_INTERVAL || !Number.isFinite(fps) || !Number.isFinite(frameMs) || fps <= 0) return;

    this.readout = now;
    const rate = String(Math.round(fps));
    const time = frameMs.toFixed(1);
    this.rate.textContent = rate;
    this.time.textContent = time + ' ms';

    if (this.current === 'settings') this.settings.measure(rate, time);
  }

  travelled(km: number): void {
    this.ridden = km;
  }

  distance(km: number, time: number): void {
    this.ridden = km;
    const news = this.milestone.follow(km, time, this.mode === 'endless' && this.current === 'riding');
    if (news) this.announce(news);
  }

  get condition(): Condition {
    return this.hud.condition;
  }

  damage(damage: Readonly<DamageState>, elapsed: number): void {
    this.hud.update(damage, elapsed);
  }

  setMap(map: MapId): void {
    const ridge = map === MapId.Ridge;
    this.body.dataset.map = map;
    this.goal.textContent = ridge ? '능선을 넘어 들판으로 내려가세요' : '고개 너머 쉼터에 정차하세요';
    element('view').setAttribute('aria-label', ridge ? '해 질 녘 능선을 달리는 1인칭 주행 화면' : '비 내리는 고갯길을 달리는 1인칭 주행 화면');
    (element('recover').firstElementChild as HTMLElement).textContent = ridge ? '안전한 자리로 돌아가기' : '도로로 돌아가기';
  }

  notice(text: string): void {
    if (this.current !== 'riding') return;

    this.hintBox.replaceChildren(text);
    this.showHint();
    this.announce(text);
  }

  private showHint(): void {
    this.hintBox.classList.add('shown');
    window.clearTimeout(this.hintTimer);
    this.hintTimer = window.setTimeout(() => {
      this.clearHint();
    }, HINT_TIME);
  }

  hint(id: HintId): void {
    if (this.current !== 'riding' || this.given.has(id)) return;

    if (id !== 'recover') this.given.add(id);

    const [keys, name, touchText] = HINTS[id];
    const touch = this.body.dataset.input === 'touch';
    if (touch && !touchText) return;

    this.hintBox.replaceChildren(...(touch ? [touchText] : [...createKeys(keys), name]));
    this.showHint();
  }

  clearHint(): void {
    window.clearTimeout(this.hintTimer);
    this.hintBox.classList.remove('shown');
  }

  setBest(km: number): void {
    element('best').textContent = km >= 0.1 ? '최고 ' + km.toFixed(1) + ' km' : '쉼터를 지나 계속';
  }

  setGpu(name: string): void {
    this.settings.setGpu(name);
  }
}
