// Единственный источник чисел дизайна — design/tokens.json (ТЗ 7.4.1).
import raw from '../../../../../design/tokens.json';

export const TOK = raw;
export type ColorName = keyof typeof raw.color;

export function hex(name: ColorName): string {
  return raw.color[name];
}

export function hexToNum(value: string): number {
  return parseInt(value.slice(1), 16);
}

export function num(name: ColorName): number {
  return hexToNum(raw.color[name]);
}

export function rgba(name: ColorName, alpha: number): string {
  const n = num(name);
  return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + alpha + ')';
}

/** Цвет из строки токена (#RRGGBB) с прозрачностью — для холста и CSS. */
export function hexRgba(value: string, alpha: number): string {
  const n = hexToNum(value);
  return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + alpha + ')';
}

/** Чёрный для теней. */
export function shade(alpha: number): string {
  return 'rgba(0,0,0,' + alpha + ')';
}

/** Тёплый белый — ядро света бонусов; бело-фиолетовый — ядро разряда (ТЗ 7.7). */
export const WHITE = (255 << 16) | (255 << 8) | 255;

/** Шкала отступов: S[0]=4 … S[5]=32. */
export const S = raw.space;
export const MARGIN = raw.screenMargin;
export const TOUCH = raw.touch.minButton;
export const FONT_DISPLAY = raw.font.display.family;
export const FONT_TEXT = raw.font.text.family;
/** Размеры шрифта: FS[0]=14 … FS[4]=40. */
export const FS = raw.font.sizes;

const TOKEN_NAMES = ['strawberry', 'orange', 'banana', 'pear', 'blueberry', 'grape'] as const;
export type TokenName = (typeof TOKEN_NAMES)[number];

/** Имя фишки по виду 1..6. */
export function tokenName(kind: number): TokenName {
  return TOKEN_NAMES[(kind - 1) % TOKEN_NAMES.length];
}

function hslToNum(h: number, s: number, l: number): number {
  const a = s * Math.min(l, 1 - l);
  const f = (k: number): number => {
    const x = (k + h / 30) % 12;
    return Math.round(255 * (l - a * Math.max(-1, Math.min(x - 3, 9 - x, 1))));
  };
  return (f(0) << 16) | (f(8) << 8) | f(4);
}

/** Цвет вспышки и осколков фишки вида 1..6 — из тона и светлоты в токенах. */
export function tokenTint(kind: number): number {
  const t = raw.tokens[tokenName(kind)];
  return hslToNum(t.hue, 0.9, Math.max(0.5, t.L / 100));
}

/** Переменные CSS из токенов; тот же текст вставляется в страницу при сборке. */
export function cssVariables(): string {
  const lines: string[] = [];
  for (const [name, value] of Object.entries(raw.color)) lines.push('--c-' + name + ':' + value);
  raw.space.forEach((v, i) => lines.push('--s' + (i + 1) + ':' + v + 'px'));
  raw.font.sizes.forEach((v) => lines.push('--fs' + v + ':' + v + 'px'));
  lines.push('--margin:' + raw.screenMargin + 'px');
  lines.push('--r-button:' + raw.radius.button + 'px', '--r-panel:' + raw.radius.panel + 'px');
  lines.push('--touch:' + raw.touch.minButton + 'px', '--gap:' + raw.touch.gap + 'px');
  raw.icon.sizes.forEach((v) => lines.push('--icon' + v + ':' + v + 'px'));
  lines.push('--font-display:"' + raw.font.display.family + '",system-ui,sans-serif');
  lines.push('--font-text:"' + raw.font.text.family + '",system-ui,sans-serif');
  lines.push('--lh:' + raw.font.lineHeight);
  lines.push('--outline:' + raw.font.outline.width + 'px ' + rgba(raw.font.outline.color as ColorName, raw.font.outline.opacity));
  const shadow = (e: { y: number; blur: number; opacity: number }): string =>
    '0 ' + e.y + 'px ' + e.blur + 'px ' + shade(e.opacity);
  lines.push('--e1:' + shadow(raw.elevation.e1), '--e2:' + shadow(raw.elevation.e2), '--e3:' + shadow(raw.elevation.e3));
  lines.push('--scrim:' + rgba('ink-900', raw.elevation.e3.scrim));
  lines.push('--plate:' + rgba(raw.board.plateColor as ColorName, raw.board.plateOpacity));
  lines.push('--mascot:' + raw.mascot.body);
  return ':root{' + lines.join(';') + '}';
}
