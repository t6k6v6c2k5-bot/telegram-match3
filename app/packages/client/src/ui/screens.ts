// Экраны вне поля: главная, настройки, выбор вида разряда. Грузятся отдельной частью.
import { formatDuration, type DischargeKind, type Lang } from '@storm/shared';
import type { Settings } from '../core/progress';
import { assetUrl, type AssetName } from '../view/assets';
import { button, el, getLang, iconButton, img, nine, t } from './dom';
import type { Win, Windows } from './windows';

export interface HomeView {
  level: number;
  /** Все уровни пройдены. */
  allDone: boolean;
  /** Глава 1–6: небо главной — небо текущей главы. */
  chapter: number;
  lives: number;
  maxLives: number;
  /** Через сколько мс вернётся жизнь; 0 — полные. */
  nextLifeIn: number;
  coins: number;
  sparks: number;
  onPlay: () => void;
  onSettings: () => void;
}

function counter(icon: 'icon_heart' | 'icon_coin' | 'icon_spark', label: string): { box: HTMLElement; value: HTMLElement; note: HTMLElement } {
  const value = el('b');
  const note = el('small');
  const box = el('div', 'counter', img(icon), value, note);
  box.setAttribute('aria-label', label);
  nine(box, 'ui_pill', 60, 20);
  return { box, value, note };
}

/** Главный экран: «Играть», номер уровня, счётчики и Громыч. Ничего другого на нём нет. */
export class Home {
  root = el('div', 'layer');
  private lives = counter('icon_heart', t('a11y.lives'));
  private coins = counter('icon_coin', t('a11y.coins'));
  private sparks = counter('icon_spark', t('a11y.sparks'));
  private mid = el('div', 'home-mid');
  private bottom = el('div', 'home-bottom');

  constructor() {
    this.root.id = 'home';
    this.root.append(el('div', 'counters'), this.mid, this.bottom);
  }

  render(v: HomeView): void {
    this.root.style.backgroundImage = 'url("' + assetUrl(('bg_sky' + v.chapter) as AssetName) + '")';
    const bar = this.root.firstElementChild as HTMLElement;
    this.lives.box.setAttribute('aria-label', t('a11y.lives'));
    this.coins.box.setAttribute('aria-label', t('a11y.coins'));
    this.sparks.box.setAttribute('aria-label', t('a11y.sparks'));
    bar.replaceChildren(this.lives.box, this.coins.box, this.sparks.box, el('div', 'space'), iconButton('icon_gear', t('btn.settings'), v.onSettings));
    this.coins.value.textContent = String(v.coins);
    this.sparks.value.textContent = String(v.sparks);
    this.tick(v.lives, v.maxLives, v.nextLifeIn);
    const hero = img(v.lives > 0 ? 'rumble_happy' : 'rumble_sleepy', 'hero');
    const note = v.lives <= 0 ? t('voice.no_lives', { time: formatDuration(getLang(), v.nextLifeIn) }) : v.allDone ? t('voice.all_done') : '';
    this.mid.replaceChildren(hero, el('h1', '', t('title.game')), el('p', 'tagline', t('title.tagline')), el('div', 'level', t('hud.level', { n: v.level })));
    if (note) this.mid.append(el('div', 'note', note));
    this.bottom.replaceChildren(button('primary', t('btn.play'), v.onPlay));
  }

  /** Счётчик жизней и время до следующей — обновляется по часам. */
  tick(lives: number, maxLives: number, nextIn: number): void {
    this.lives.value.textContent = String(lives);
    this.lives.note.textContent = lives >= maxLives ? '' : formatDuration(getLang(), nextIn);
    const note = this.mid.querySelector('.note');
    if (note && lives <= 0) note.textContent = t('voice.no_lives', { time: formatDuration(getLang(), nextIn) });
  }
}

function toggle(on: boolean, onChange: (on: boolean) => void): HTMLButtonElement {
  const b = el('button', 'toggle');
  b.type = 'button';
  let state = on;
  const paint = (): void => {
    b.classList.toggle('on', state);
    b.setAttribute('aria-pressed', String(state));
    b.textContent = t(state ? 'settings.on' : 'settings.off');
  };
  paint();
  b.addEventListener('click', () => {
    state = !state;
    paint();
    onChange(state);
  });
  return b;
}

export interface SettingsView {
  settings: () => Settings;
  lang: () => Lang;
  reduced: () => boolean;
  version: string;
  onChange: (patch: Partial<Settings>) => void;
  onClose: () => void;
}

/** Настройки: первая строка — язык; звук, вибрация, реплики, «меньше движения», «Об игре». */
export function openSettings(w: Windows, v: SettingsView): Win {
  return w.open(() => {
    const settings = v.settings();
    const seg = el('div', 'seg');
    const langs: Lang[] = ['ru', 'en'];
    for (const code of langs) {
      const b = el('button', code === v.lang() ? 'on' : '', t('settings.lang.' + code));
      b.type = 'button';
      b.addEventListener('click', () => v.onChange({ lang: code }));
      seg.append(b);
    }
    const row = (label: string, control: HTMLElement): HTMLElement => el('div', 'row', el('span', '', label), control);
    const rows = el(
      'div',
      'rows',
      row(t('settings.lang'), seg),
      row(t('settings.sound'), toggle(settings.sound, (on) => v.onChange({ sound: on }))),
      row(t('settings.haptics'), toggle(settings.haptics, (on) => v.onChange({ haptics: on }))),
      row(t('settings.voice'), toggle(settings.voice, (on) => v.onChange({ voice: on }))),
      row(t('settings.motion'), toggle(v.reduced(), (on) => v.onChange({ reduceMotion: on }))),
    );
    const about = el('div', 'about', el('b', '', t('settings.about')), t('about.text', { v: v.version }) + ' ', t('about.ai'));
    return {
      name: 'settings',
      title: t('settings.title'),
      body: [rows, about],
      actions: [button('primary', t('btn.close'), v.onClose)],
      onBack: v.onClose,
    };
  });
}

const DEMO = 5;

/** Движущийся показ зоны на карточке вида разряда: сетка 5×5 из плашек. */
function demo(kind: DischargeKind): HTMLElement {
  const grid = el('div', 'demo');
  const flash = [1, 7, 9, 12, 15, 18, 23];
  for (let i = 0; i < DEMO * DEMO; i++) {
    const x = i % DEMO;
    const y = Math.floor(i / DEMO);
    const inside = kind === 'lightning' ? x === 2 || y === 2 : kind === 'vortex' ? true : flash.includes(i);
    const cell = el('i', inside ? 'z' : '');
    if (inside) cell.style.animationDelay = (kind === 'flash' ? flash.indexOf(i) * 0.08 : (Math.abs(x - 2) + Math.abs(y - 2)) * 0.07) + 's';
    grid.append(cell);
  }
  return grid;
}

export interface PickView {
  kinds: readonly DischargeKind[];
  recommended: DischargeKind;
  selected: DischargeKind;
  onStart: (kind: DischargeKind) => void;
  onBack: () => void;
}

/** Выбор вида разряда перед уровнем: карточки с показом зоны и меткой «Советую». */
export function openPick(w: Windows, v: PickView): Win {
  let chosen = v.selected;
  return w.open(() => {
    const cards = el('div', 'cards');
    const paint = (): void => {
      for (const c of Array.from(cards.children)) {
        const on = (c as HTMLElement).dataset.kind === chosen;
        c.classList.toggle('on', on);
        c.setAttribute('aria-pressed', String(on));
      }
    };
    for (const kind of v.kinds) {
      const card = el(
        'button',
        'card',
        kind === v.recommended ? el('span', 'pick', t('voice.my_pick')) : null,
        demo(kind),
        el('span', 'name', t('discharge.' + kind)),
        el('span', 'desc', t('discharge.' + kind + '.desc')),
      );
      card.type = 'button';
      card.dataset.kind = kind;
      card.addEventListener('click', () => {
        chosen = kind;
        paint();
      });
      cards.append(card);
    }
    paint();
    return {
      name: 'pick',
      title: t('pick.title'),
      body: [cards],
      actions: [button('primary', t('btn.play'), () => v.onStart(chosen))],
      onBack: v.onBack,
    };
  });
}
