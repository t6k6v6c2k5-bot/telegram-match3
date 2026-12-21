// Мелкие помощники интерфейса: элементы, картинки-спрайты, тексты.
import { translate, type Lang, type TextParams } from '@storm/shared';
import { assetInfo, assetUrl, type AssetName } from '../view/assets';
import { TOK } from '../core/tokens';

let lang: Lang = 'ru';

export function setLang(next: Lang): void {
  lang = next;
  document.documentElement.lang = next;
}

export function getLang(): Lang {
  return lang;
}

export function t(key: string, params?: TextParams, short = false): string {
  return translate(lang, key, params, short);
}

type Kid = Node | string | null | undefined | false;

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  for (const k of kids) if (k) e.append(k);
  return e;
}

export function img(name: AssetName, cls = ''): HTMLImageElement {
  const e = document.createElement('img');
  e.src = assetUrl(name);
  e.alt = '';
  e.decoding = 'async';
  if (cls) e.className = cls;
  return e;
}

/**
 * Спрайт из девяти частей на элементе: corner — размер угла на картинке (внутри её непрозрачной части),
 * size — размер угла на экране. Прозрачные поля картинки выносятся за край элемента.
 */
export function nine(e: HTMLElement, name: AssetName, corner: number, size: number): void {
  const info = assetInfo(name);
  const [l, tp, r, b] = info.box;
  const margins = [tp, info.w - r, info.h - b, l];
  const k = size / corner;
  e.classList.add('nine');
  e.style.setProperty('--src', 'url("' + assetUrl(name) + '")');
  e.style.setProperty('--slice', margins.map((m) => Math.round(m + corner)).join(' '));
  e.style.setProperty('--bw', margins.map((m) => ((m + corner) * k).toFixed(2) + 'px').join(' '));
  e.style.setProperty('--bo', margins.map((m) => (m * k).toFixed(2) + 'px').join(' '));
}

/** Углы 9-частных плашек — не меньше радиуса + 4 px (ТЗ 7.4.1). */
export const CORNER_BUTTON = TOK.radius.button + TOK.space[0];
export const CORNER_PANEL = TOK.radius.panel + TOK.space[0];

export function installSprites(): void {
  document.documentElement.style.setProperty('--img-plate', 'url("' + assetUrl('ui_plate') + '")');
}

let onPress: () => void = () => undefined;

export function setPressHandler(fn: () => void): void {
  onPress = fn;
}

export function button(kind: 'primary' | 'second', label: string, onClick: () => void, ...extra: Kid[]): HTMLButtonElement {
  const b = el('button', 'btn ' + kind, el('span', '', label), ...extra);
  b.type = 'button';
  if (kind === 'primary') nine(b, 'ui_btn_lime', 64, CORNER_BUTTON);
  b.addEventListener('click', () => {
    onPress();
    onClick();
  });
  return b;
}

export function iconButton(icon: AssetName, label: string, onClick: () => void): HTMLButtonElement {
  const b = el('button', 'icon-btn', img(icon));
  b.type = 'button';
  b.setAttribute('aria-label', label);
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    onPress();
    onClick();
  });
  b.addEventListener('pointerdown', (e) => e.stopPropagation());
  return b;
}

export function place(e: HTMLElement, x: number, y: number, w?: number, h?: number): void {
  e.style.left = x + 'px';
  e.style.top = y + 'px';
  if (w !== undefined) e.style.width = w + 'px';
  if (h !== undefined) e.style.height = h + 'px';
}
