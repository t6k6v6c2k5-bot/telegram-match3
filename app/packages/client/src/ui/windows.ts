// Окна поверх поля: появление 300 мс back.out(1.6) снизу с масштабом 0,9 → 1, уход 180 мс (ТЗ 7.7).
import { gsap } from 'gsap';
import type { LoseOffer } from '../core/progress';
import type { AssetName } from '../view/assets';
import { button, CORNER_PANEL, el, iconButton, img, nine, t } from './dom';
import type { Mood } from './hud';

export interface WindowSpec {
  name: string;
  title?: string;
  mascot?: Mood;
  body?: (Node | null)[];
  actions: HTMLElement[];
  row?: boolean;
  corner?: HTMLElement;
  /** Что делает системная кнопка «Назад». */
  onBack: () => void;
}

export interface Win {
  name: string;
  panel: HTMLElement;
  onBack: () => void;
  close(): Promise<void>;
}

export class Windows {
  still = false;
  private stack: Win[] = [];

  constructor(
    private root: HTMLElement,
    private onChange: (open: number) => void,
  ) {}

  get count(): number {
    return this.stack.length;
  }

  top(): Win | null {
    return this.stack[this.stack.length - 1] ?? null;
  }

  open(spec: WindowSpec): Win {
    const panel = el('div', 'window');
    nine(panel, 'ui_panel', 80, CORNER_PANEL);
    if (spec.mascot) panel.append(img(('rumble_' + spec.mascot) as AssetName, 'mascot'));
    if (spec.title) panel.append(el('h2', '', spec.title));
    if (spec.body) panel.append(el('div', 'body', ...spec.body));
    panel.append(el('div', spec.row ? 'actions row' : 'actions', ...spec.actions));
    if (spec.corner) panel.append(el('div', 'corner', spec.corner));
    const scrim = el('div', 'scrim', panel);
    scrim.dataset.window = spec.name;
    scrim.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.root.append(scrim);
    if (this.still) gsap.fromTo(scrim, { opacity: 0 }, { opacity: 1, duration: 0.15 });
    else {
      gsap.fromTo(scrim, { opacity: 0 }, { opacity: 1, duration: 0.2 });
      gsap.fromTo(panel, { y: 80, scale: 0.9 }, { y: 0, scale: 1, duration: 0.3, ease: 'back.out(1.6)' });
    }
    let closed = false;
    const win: Win = {
      name: spec.name,
      panel,
      onBack: spec.onBack,
      close: () =>
        new Promise<void>((resolve) => {
          if (closed) {
            resolve();
            return;
          }
          closed = true;
          this.stack = this.stack.filter((w) => w !== win);
          const done = (): void => {
            scrim.remove();
            this.onChange(this.stack.length);
            resolve();
          };
          if (this.still) gsap.to(scrim, { opacity: 0, duration: 0.12, onComplete: done });
          else {
            gsap.to(panel, { y: 60, scale: 0.94, duration: 0.18, ease: 'power2.in' });
            gsap.to(scrim, { opacity: 0, duration: 0.18, ease: 'power2.in', onComplete: done });
          }
        }),
    };
    this.stack.push(win);
    this.onChange(this.stack.length);
    return win;
  }

  async closeAll(): Promise<void> {
    await Promise.all(this.stack.slice().map((w) => w.close()));
  }
}

export interface WinView {
  stars: number;
  coins: number;
  onNext: () => void;
  sound: (name: 'spark' | 'coin') => void;
}

/** Победа: искры вылетают по очереди (200 мс, пол-оборота, удар 1,3 → 1, шаг 250 мс), монеты набегают. */
export function openWin(w: Windows, v: WinView): Win {
  const slots = [0, 1, 2].map((i) => {
    const icon = img('icon_spark', i < v.stars ? '' : 'empty');
    return { slot: el('div', 'slot', icon), icon };
  });
  const amount = el('span', '', '+0');
  const reward = el('div', 'reward', img('icon_coin'), amount);
  reward.setAttribute('aria-label', t('win.coins'));
  const sparks = el('div', 'sparks', ...slots.map((s) => s.slot));
  sparks.setAttribute('aria-label', t('win.sparks') + ': ' + v.stars);
  const win = w.open({
    name: 'win',
    mascot: 'happy',
    title: t('win.title'),
    body: [el('p', 'said', t('voice.win' + Math.max(1, Math.min(3, v.stars)))), sparks, v.coins > 0 ? reward : null],
    actions: [button('primary', t('btn.next'), v.onNext)],
    onBack: v.onNext,
  });
  const base = w.still ? 0 : 0.35;
  slots.forEach((s, i) => {
    if (i >= v.stars) return;
    if (w.still) return;
    gsap.fromTo(s.icon, { x: -60, y: -90, rotation: -180, scale: 0.3, opacity: 0 }, { x: 0, y: 0, rotation: 0, scale: 1.3, opacity: 1, duration: 0.2, delay: base + i * 0.25, ease: 'power2.in', onComplete: () => v.sound('spark') });
    gsap.to(s.icon, { scale: 1, duration: 0.18, delay: base + i * 0.25 + 0.2, ease: 'back.out(3)' });
  });
  const count = { n: 0 };
  gsap.to(count, {
    n: v.coins,
    duration: w.still ? 0 : 0.6,
    delay: w.still ? 0 : base + v.stars * 0.25,
    ease: 'power1.out',
    onStart: () => v.sound('coin'),
    onUpdate: () => (amount.textContent = '+' + Math.round(count.n)),
  });
  return win;
}

export interface LoseView {
  dead: boolean;
  offer: LoseOffer;
  extra: number;
  onExtend: () => void;
  onRetry: () => void;
  onHome: () => void;
  /** Цена «Страховки» или null, если её не предложить. */
  undo: number | null;
  onUndo: () => void;
}

/** Проигрыш: одно окно с одним предложением — «+5 ходов»; серых кнопок с ценой нет. */
export function openLose(w: Windows, v: LoseView): Win {
  const actions: HTMLElement[] = [];
  const body: Node[] = [el('p', 'said', t(v.dead ? 'lose.dead' : 'voice.lose'))];
  if (v.offer.kind !== 'none') {
    body.push(el('p', '', t('voice.offer_moves', { n: v.extra })));
    const tag = v.offer.kind === 'free' ? el('span', 'tag', t('lose.free')) : el('span', 'tag', String(v.offer.price));
    actions.push(button('primary', t('btn.more_moves', { n: v.extra }), v.onExtend, v.offer.kind === 'paid' ? img('icon_coin') : null, tag));
    actions.push(button('second', t('btn.retry'), v.onRetry));
  } else {
    actions.push(button('primary', t('btn.retry'), v.onRetry));
  }
  if (v.undo !== null) actions.push(button('second', t('btn.undo'), v.onUndo, img('icon_coin'), el('span', 'tag', String(v.undo))));
  return w.open({ name: 'lose', mascot: 'sad', title: t('lose.title'), body, actions, onBack: v.onHome });
}

export function openPause(w: Windows, onResume: () => void, onQuit: () => void, onSettings: () => void): Win {
  return w.open({
    name: 'pause',
    mascot: 'sleepy',
    title: t('pause.title'),
    actions: [button('primary', t('btn.resume'), onResume), button('second', t('btn.quit'), onQuit)],
    corner: iconButton('icon_gear', t('btn.settings'), onSettings),
    onBack: onResume,
  });
}

/** Выход с уровня — одно подтверждение «Жизнь пропадёт. Выйти?». */
export function openQuitConfirm(w: Windows, onQuit: () => void, onStay: () => void): Win {
  return w.open({
    name: 'quit',
    mascot: 'sad',
    body: [el('p', 'said', t('voice.quit_confirm'))],
    actions: [button('second', t('btn.quit'), onQuit), button('primary', t('btn.resume'), onStay)],
    row: true,
    onBack: onStay,
  });
}
