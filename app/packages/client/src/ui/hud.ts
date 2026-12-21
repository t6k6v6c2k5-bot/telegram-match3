// Экран поля поверх холста: цель, ходы, шкала заряда, Громыч, реплики, пауза (ТЗ 6.5).
import { gsap } from 'gsap';
import type { Goal } from '@storm/engine';
import type { FieldLayout } from '../core/layout';
import { tokenName } from '../core/tokens';
import type { AssetName } from '../view/assets';
import { button, el, iconButton, img, place, t } from './dom';

export type Mood = 'happy' | 'sad' | 'sleepy' | 'surprised' | 'wink';
const LOW_MOVES = 5;
const BUBBLE_MS = 2600;

function goalIcon(g: Goal): AssetName {
  if (g.type === 'collect') return ('token_' + tokenName(g.color)) as AssetName;
  return g.type === 'ice' ? 'ice' : g.type === 'crates' ? 'crate' : 'acorn';
}

function goalText(g: Goal, left: number): string {
  if (left <= 0) return t('goal.done');
  if (g.type === 'collect') return t('goal.collect.' + g.color, { n: left });
  return t('goal.' + g.type, { n: left });
}

export class Hud {
  root = el('div', 'layer');
  overlay = el('div', 'layer');
  still = false;
  private top = el('div', 'hud-top');
  private goalsBox = el('div', 'goals');
  private goalEls: { box: HTMLElement; num: HTMLElement; goal: Goal }[] = [];
  private movesNum = el('span', 'num');
  private movesCap = el('span', 'cap');
  private movesBox = el('div', 'moves', this.movesCap, this.movesNum);
  private arc = img('p_flash', 'arc');
  private tip = img('p_spark', 'tip');
  private pct = el('span', 'pct');
  private coilRight = img('ui_coil', 'coil right');
  private gauge = el('div', 'gauge', img('ui_coil', 'coil'), el('div', 'track', this.arc, this.tip), this.coilRight, this.pct);
  private rumble = el('div', 'rumble');
  private moods: Record<Mood, HTMLImageElement> = {
    happy: img('rumble_happy'),
    sad: img('rumble_sad', 'hidden'),
    sleepy: img('rumble_sleepy', 'hidden'),
    surprised: img('rumble_surprised', 'hidden'),
    wink: img('rumble_wink', 'hidden'),
  };
  private moodTimer = 0;
  private mood: Mood = 'happy';
  private bubble = el('div', 'bubble');
  private bubbleTimer = 0;
  private bottom = el('div', 'bottom');
  private levelTag = el('div', 'level-tag');
  private hand = img('icon_glove', 'hand hidden');
  private toastEl = el('div', 'toast hidden');
  private percent = 0;
  private levelId = 1;
  private lastLayout: FieldLayout | null = null;

  private undoBox = el('div', 'undo-box');
  private onUndo: () => void;

  constructor(onPause: () => void, onUndo: () => void) {
    this.onUndo = onUndo;
    this.top.append(this.goalsBox, this.movesBox, this.gauge);
    this.rumble.append(...Object.values(this.moods));
    this.bottom.append(this.levelTag, el('div', 'bottom-right', this.undoBox, iconButton('icon_pause', t('btn.pause'), onPause)));
    this.root.append(this.top, this.rumble, this.bottom);
    this.overlay.append(this.bubble, this.hand, this.toastEl);
    this.overlay.id = 'overlay';
  }

  setLevel(levelId: number, goals: readonly Goal[], left: ArrayLike<number>, moves: number, charge: number, threshold: number): void {
    this.levelId = levelId;
    this.goalsBox.replaceChildren();
    this.goalsBox.classList.toggle('many', goals.length > 2);
    this.goalEls = goals.map((goal) => {
      const num = el('span', 'num');
      const box = el('div', 'goal', img(goalIcon(goal), 'icon'), num);
      box.setAttribute('role', 'img');
      this.goalsBox.append(box);
      return { box, num, goal };
    });
    goals.forEach((_, i) => this.setGoal(i, left[i], false));
    this.setMoves(moves, false);
    this.gauge.classList.toggle('hidden', threshold <= 0);
    this.setCharge(charge, threshold, threshold > 0 && charge >= threshold, false);
    this.setMood('happy');
    this.retext();
  }

  /** Кнопка «Страховка» рядом с паузой: видна, только если ход можно вернуть и монет хватает. */
  setUndo(price: number | null): void {
    this.undoPrice = price;
    this.undoBox.replaceChildren();
    this.bottom.classList.toggle('has-undo', price !== null);
    if (price === null) return;
    const b = button('second', t('btn.undo') + ' · ' + price, this.onUndo);
    b.classList.add('small');
    b.setAttribute('aria-label', t('btn.undo'));
    b.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.undoBox.append(b);
  }

  private undoPrice: number | null = null;

  /** Тексты заново — после смены языка. */
  retext(): void {
    this.movesCap.textContent = t('hud.moves');
    this.levelTag.textContent = t('hud.level', { n: this.levelId });
    this.gauge.setAttribute('aria-label', t('hud.charge'));
    this.setUndo(this.undoPrice);
    this.goalEls.forEach((g) => g.box.setAttribute('aria-label', goalText(g.goal, g.box.classList.contains('done') ? 0 : Number(g.num.textContent))));
  }

  /** Значок цели подпрыгивает при каждом продвижении. */
  setGoal(index: number, left: number, animate = true): void {
    const g = this.goalEls[index];
    if (!g) return;
    if (left > 0 || !g.box.classList.contains('done')) g.num.textContent = String(Math.max(0, left));
    if (left > 0) g.box.classList.remove('done');
    g.box.setAttribute('aria-label', goalText(g.goal, left));
    const done = left <= 0;
    if (done && !g.box.classList.contains('done')) {
      // Отметка «выполнено» встаёт на место числа и на значок не налезает.
      g.box.classList.add('done');
      g.num.replaceChildren(img('icon_spark', 'tick'));
    }
    if (animate && !this.still) gsap.fromTo(g.box, { y: -6, scale: 1.15 }, { y: 0, scale: 1, duration: 0.28, ease: 'back.out(2)', overwrite: true });
  }

  /** При 5 и менее ходах счётчик краснеет и пульсирует. Возвращает true, если стало «мало». */
  setMoves(left: number, animate = true): boolean {
    this.movesNum.textContent = String(left);
    const low = left <= LOW_MOVES;
    this.movesBox.classList.toggle('low', low);
    if (animate && !this.still) gsap.fromTo(this.movesNum, { scale: 1.2 }, { scale: 1, duration: 0.2, overwrite: true });
    return low;
  }

  /** Шкала заряда: длина искры между катушками равна проценту, рядом число. */
  setCharge(value: number, threshold: number, full: boolean, animate = true): void {
    const p = threshold > 0 ? Math.min(100, Math.round((value * 100) / threshold)) : 0;
    this.percent = p;
    this.pct.textContent = t('hud.percent', { n: p });
    this.gauge.classList.toggle('full', full);
    const d = animate && !this.still ? 0.25 : 0;
    gsap.to(this.arc, { width: p * 1.12 + '%', opacity: p > 0 ? 1 : 0, duration: d, ease: 'power2.out', overwrite: true });
    gsap.to(this.tip, { left: p + '%', opacity: p > 0 ? 1 : 0, duration: d, ease: 'power2.out', overwrite: true });
    if (animate && this.still) gsap.fromTo(this.gauge, { opacity: 0.4 }, { opacity: 1, duration: 0.1 });
  }

  get chargePercent(): number {
    return this.percent;
  }

  /** Точка, из которой искра разряда бежит к фишке. */
  gaugePoint(): { x: number; y: number } {
    const r = (this.lastLayout?.tight ? this.gauge : this.coilRight).getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height * 0.25 };
  }

  /** Изумление — на время: потом Громыч возвращается к прежнему настроению. */
  surprise(ms = 1600): void {
    const back = this.mood === 'surprised' ? 'happy' : this.mood;
    this.setMood('surprised');
    this.moodTimer = window.setTimeout(() => this.setMood(back === 'sleepy' ? 'happy' : back), ms);
  }

  /** Пока открыто окно со своим Громычем, Громыч поля скрыт: двух тучек на экране нет. */
  setRumbleVisible(on: boolean): void {
    this.rumble.classList.toggle('hidden', !on);
    this.bubble.classList.toggle('hidden', !on);
  }

  /** После салюта оставшиеся ходы потрачены: счётчик показывает 0. */
  finishMoves(): void {
    this.movesNum.textContent = '0';
    this.movesBox.classList.remove('low');
  }

  setMood(mood: Mood): void {
    window.clearTimeout(this.moodTimer);
    if (mood === this.mood) return;
    this.moods[this.mood].classList.add('hidden');
    this.moods[mood].classList.remove('hidden');
    this.mood = mood;
  }

  /** Громыч реагирует на ход: подпрыгивает и сжимается (настроение «изумление» заменено движением). */
  cheer(strong = false): void {
    if (this.still) return;
    gsap.fromTo(this.rumble, { y: strong ? -14 : -8, scaleX: 0.94, scaleY: 1.08 }, { y: 0, scaleX: 1, scaleY: 1, duration: 0.5, ease: 'elastic.out(1.1, 0.4)', overwrite: true });
  }

  /** Реплика Громыча: одна строка рядом с ним, никогда не поверх поля. */
  say(text: string, ms = BUBBLE_MS): void {
    window.clearTimeout(this.bubbleTimer);
    // Последнее слово не остаётся висеть одно: перед ним неразрывный пробел.
    const words = text.split(' ');
    const tied = words.length > 2 ? words.slice(0, -1).join(' ') + '\u00a0' + words[words.length - 1] : text;
    const span = el('span', text.length > 24 ? 'wrap' : '', tied);
    this.bubble.replaceChildren(span);
    if (!this.still) gsap.fromTo(span, { scale: 0.6, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.25, ease: 'back.out(1.6)', transformOrigin: '100% 50%' });
    this.cheer();
    this.bubbleTimer = window.setTimeout(() => this.hush(), ms);
  }

  hush(): void {
    window.clearTimeout(this.bubbleTimer);
    this.bubble.replaceChildren();
  }

  /** Надпись каскада «×N»: не закрывает фишки дольше 400 мс. */
  label(text: string, x: number, y: number): void {
    const e = el('div', 'cascade-label', text);
    place(e, x, y);
    this.overlay.append(e);
    if (this.still) {
      window.setTimeout(() => e.remove(), 400);
      return;
    }
    gsap.fromTo(e, { scale: 0.4, opacity: 1 }, { scale: 1.1, duration: 0.16, ease: 'back.out(2)' });
    gsap.to(e, { opacity: 0, y: -24, duration: 0.2, delay: 0.2, onComplete: () => e.remove() });
  }

  /** Рука-подсказка: жест от клетки к клетке или два касания. */
  showHand(ax: number, ay: number, bx: number, by: number, taps: boolean): void {
    this.hideHand();
    const h = this.hand;
    h.classList.remove('hidden');
    const half = h.offsetWidth * 0.3;
    gsap.set(h, { x: 0, y: 0, scale: 1, opacity: 1 });
    place(h, ax - half, ay - half * 0.4);
    const tl = gsap.timeline({ repeat: -1, repeatDelay: 0.5 });
    if (taps) {
      tl.to(h, { scale: 0.82, duration: 0.14, yoyo: true, repeat: 1 })
        .to(h, { x: bx - ax, y: by - ay, duration: 0.3, ease: 'power2.inOut' }, '+=0.2')
        .to(h, { scale: 0.82, duration: 0.14, yoyo: true, repeat: 1 });
    } else {
      tl.to(h, { scale: 0.86, duration: 0.14 }).to(h, { x: bx - ax, y: by - ay, duration: 0.45, ease: 'power2.inOut' }).to(h, { opacity: 0, duration: 0.2 });
    }
    this.handTl = tl;
  }

  private handTl: gsap.core.Timeline | null = null;

  hideHand(): void {
    this.handTl?.kill();
    this.handTl = null;
    this.hand.classList.add('hidden');
  }

  toast(text: string, ms = 6000): void {
    this.toastEl.textContent = text;
    this.toastEl.classList.remove('hidden');
    window.setTimeout(() => this.toastEl.classList.add('hidden'), ms);
  }

  layout(l: FieldLayout): void {
    this.lastLayout = l;
    this.top.classList.toggle('tight', l.tight);
    this.root.classList.toggle('tight', l.tight);
    this.overlay.classList.toggle('tight', l.tight);
    place(this.top, l.top.x, l.top.y, l.top.w, l.top.h);
    place(this.rumble, l.rumble.x, l.rumble.y, l.rumble.w, l.rumble.h);
    place(this.bubble, l.bubble.x, l.bubble.y, l.bubble.w - 8, l.bubble.h);
    place(this.bottom, l.bottom.x, l.bottom.y, l.bottom.w, l.bottom.h);
    place(this.toastEl, l.top.x, l.top.y + l.top.h + 8);
    this.toastEl.style.right = l.top.x + 'px';
  }
}
