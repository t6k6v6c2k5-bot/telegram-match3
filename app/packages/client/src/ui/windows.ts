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

interface Entry {
  win: Win;
  make: () => WindowSpec;
}

function fill(panel: HTMLElement, spec: WindowSpec): void {
  panel.replaceChildren();
  if (spec.mascot) panel.append(img(('rumble_' + spec.mascot) as AssetName, 'mascot'));
  if (spec.title) panel.append(el('h2', '', spec.title));
  if (spec.body) panel.append(el('div', 'body', ...spec.body));
  panel.append(el('div', spec.row ? 'actions row' : 'actions', ...spec.actions));
  if (spec.corner) panel.append(el('div', 'corner', spec.corner));
}

export class Windows {
  still = false;
  private stack: Entry[] = [];

  constructor(
    private root: HTMLElement,
    private onChange: (open: number) => void,
  ) {}

  get count(): number {
    return this.stack.length;
  }

  top(): Win | null {
    const e = this.stack[this.stack.length - 1];
    return e ? e.win : null;
  }

  /** Окно собирается функцией: после смены языка все открытые окна собираются заново. */
  open(make: () => WindowSpec): Win {
    const spec = make();
    const panel = el('div', 'window');
    nine(panel, 'ui_panel', 80, CORNER_PANEL);
    fill(panel, spec);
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
          this.stack = this.stack.filter((e) => e.win !== win);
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
    this.stack.push({ win, make });
    this.onChange(this.stack.length);
    return win;
  }

  /** Перерисовать все открытые окна (смена языка). */
  retext(): void {
    for (const e of this.stack) {
      const spec = e.make();
      e.win.onBack = spec.onBack;
      fill(e.win.panel, spec);
    }
  }

  /** Убрать все окна сразу, без анимации (мягкий перезапуск после сбоя). */
  reset(): void {
    this.stack = [];
    this.root.replaceChildren();
    this.onChange(0);
  }

  async closeAll(): Promise<void> {
    await Promise.all(this.stack.slice().map((e) => e.win.close()));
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
  let icons: HTMLImageElement[] = [];
  let amount: HTMLElement = el('span');
  let shown = false;
  const win = w.open(() => {
    icons = [0, 1, 2].map((i) => img('icon_spark', i < v.stars ? '' : 'empty'));
    amount = el('span', '', '+' + (shown ? v.coins : 0));
    const reward = el('div', 'reward', img('icon_coin'), amount);
    reward.setAttribute('aria-label', t('win.coins'));
    const sparks = el('div', 'sparks', ...icons.map((icon) => el('div', 'slot', icon)));
    sparks.setAttribute('aria-label', t('win.sparks') + ': ' + v.stars);
    return {
      name: 'win',
      // Подмигивание — на победе с тремя искрами.
      mascot: v.stars >= 3 ? 'wink' : 'happy',
      title: t('win.title'),
      body: [el('p', 'said', t('voice.win' + Math.max(1, Math.min(3, v.stars)))), sparks, v.coins > 0 ? reward : null],
      actions: [button('primary', t('btn.next'), v.onNext)],
      onBack: v.onNext,
    };
  });
  shown = true;
  const base = w.still ? 0 : 0.35;
  icons.forEach((icon, i) => {
    if (i >= v.stars || w.still) return;
    gsap.fromTo(icon, { x: -60, y: -90, rotation: -180, scale: 0.3, opacity: 0 }, { x: 0, y: 0, rotation: 0, scale: 1.3, opacity: 1, duration: 0.2, delay: base + i * 0.25, ease: 'power2.in', onComplete: () => v.sound('spark') });
    gsap.to(icon, { scale: 1, duration: 0.18, delay: base + i * 0.25 + 0.2, ease: 'back.out(3)' });
  });
  const count = { n: 0 };
  const first = amount;
  gsap.to(count, {
    n: v.coins,
    duration: w.still ? 0 : 0.6,
    delay: w.still ? 0 : base + v.stars * 0.25,
    ease: 'power1.out',
    onStart: () => v.sound('coin'),
    onUpdate: () => {
      if (amount === first) amount.textContent = '+' + Math.round(count.n);
    },
  });
  return win;
}

export interface LoseView {
  dead: boolean;
  offer: LoseOffer;
  extra: number;
  onExtend: () => void;
  onRetry: () => void;
  /** Системная кнопка «Назад». */
  onBack: () => void;
}

/** Проигрыш: одно окно с одним предложением — «+5 ходов»; серых кнопок с ценой нет. */
export function openLose(w: Windows, v: LoseView): Win {
  return w.open(() => {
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
    return { name: 'lose', mascot: 'sad', title: t('lose.title'), body, actions, onBack: v.onBack };
  });
}

export function openPause(w: Windows, onResume: () => void, onQuit: () => void, onSettings: () => void): Win {
  return w.open(() => ({
    name: 'pause',
    mascot: 'sleepy',
    title: t('pause.title'),
    actions: [button('primary', t('btn.resume'), onResume), button('second', t('btn.quit'), onQuit)],
    corner: iconButton('icon_gear', t('btn.settings'), onSettings),
    onBack: onResume,
  }));
}

/** Выход с уровня — одно подтверждение «Жизнь пропадёт. Выйти?». */
export function openQuitConfirm(w: Windows, onQuit: () => void, onStay: () => void): Win {
  return w.open(() => ({
    name: 'quit',
    mascot: 'sad',
    body: [el('p', 'said', t('voice.quit_confirm'))],
    actions: [button('second', t('btn.quit'), onQuit), button('primary', t('btn.resume'), onStay)],
    row: true,
    onBack: onStay,
  }));
}

/** Сбой: одна фраза и кнопки. */
export function openError(w: Windows, actions: { key: string; primary: boolean; run: () => void }[], onBack: () => void): Win {
  return w.open(() => ({
    name: 'error',
    mascot: 'sad',
    body: [el('p', 'said', t('voice.error'))],
    actions: actions.map((a) => button(a.primary ? 'primary' : 'second', t(a.key), a.run)),
    onBack,
  }));
}
