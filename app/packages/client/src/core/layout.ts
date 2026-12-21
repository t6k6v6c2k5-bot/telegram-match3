// Вёрстка экрана поля: чистые функции (ТЗ 6.5, 8.6).
import { MARGIN, S, TOK, TOUCH } from './tokens';

export const TIGHT_ON = 700;
export const TIGHT_OFF = 720;
export const FIELD_SHARE = 0.62;
export const FIELD_SHARE_TIGHT = 0.5;
export const MIN_HEIGHT = 480;
/** Нижняя панель (ТЗ 6.5: в тесном режиме 64 px) и верхняя (в тесном режиме не выше 88 px). */
export const BOTTOM_BAR = TOUCH + S[3];
export const TOP_BAR = 112;
export const TOP_BAR_TIGHT = 88;
export const MAX_RENDER_PIXELS = 1_500_000;

export interface Viewport {
  w: number;
  /** Устойчивая высота окна (viewportStableHeight). */
  h: number;
  safeTop: number;
  safeBottom: number;
}

/** Тесный режим с запасом в 20 px, чтобы вёрстка не дёргалась на границе. */
export function tightMode(prev: boolean, stableHeight: number, textScale = 1): boolean {
  if (textScale > 1) return true;
  if (stableHeight < TIGHT_ON) return true;
  if (stableHeight >= TIGHT_OFF) return false;
  return prev;
}

/** Размер клетки = меньшее из (ширина − 16) ÷ столбцы и доля высоты ÷ строки. */
export function cellSize(width: number, height: number, cols: number, rows: number, tight: boolean): number {
  const byWidth = (width - MARGIN) / cols;
  const byHeight = (height * (tight ? FIELD_SHARE_TIGHT : FIELD_SHARE)) / rows;
  return Math.max(1, Math.floor(Math.min(byWidth, byHeight)));
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface FieldLayout {
  tight: boolean;
  cell: number;
  board: Rect;
  /** Толщина рамы вокруг поля. */
  frame: number;
  top: Rect;
  bottom: Rect;
  rumble: Rect;
  bubble: Rect;
}

export function fieldLayout(vp: Viewport, cols: number, rows: number, prevTight: boolean, textScale = 1): FieldLayout {
  const usable = vp.h - vp.safeTop - vp.safeBottom;
  const tight = tightMode(prevTight, vp.h, textScale);
  let cell = cellSize(vp.w, usable, cols, rows, tight);
  const topH = tight ? TOP_BAR_TIGHT : TOP_BAR;
  const top: Rect = { x: MARGIN, y: vp.safeTop + S[1], w: vp.w - 2 * MARGIN, h: topH - S[1] };
  const bottom: Rect = { x: 0, y: vp.h - vp.safeBottom - BOTTOM_BAR, w: vp.w, h: BOTTOM_BAR };
  const midTop = vp.safeTop + topH;
  const mid = bottom.y - midTop;
  const frame = S[1];
  let rumbleSize = tight ? 64 : 96;
  const need = (c: number, r: number): number => c * rows + 2 * frame + r + S[1];
  while (need(cell, rumbleSize) > mid && rumbleSize > TOUCH) rumbleSize -= S[1];
  while (need(cell, rumbleSize) > mid && cell > 1) cell--;
  const boardW = cell * cols;
  const boardH = cell * rows;
  const groupH = need(cell, rumbleSize);
  const groupY = midTop + Math.max(0, Math.floor((mid - groupH) / 2));
  const board: Rect = {
    x: Math.floor((vp.w - boardW) / 2),
    y: groupY + rumbleSize + S[1] + frame,
    w: boardW,
    h: boardH,
  };
  const rumbleX = Math.min(vp.w - MARGIN - rumbleSize, board.x + boardW - rumbleSize);
  const rumble: Rect = { x: rumbleX, y: groupY, w: rumbleSize, h: rumbleSize };
  const bubble: Rect = { x: MARGIN, y: groupY, w: rumbleX - S[1] - MARGIN, h: rumbleSize };
  return { tight, cell, board, frame, top, bottom, rumble, bubble };
}

/** Плотность пикселей: не выше 2 (в лёгкой графике 1), буфер отрисовки не больше 1,5 млн пикселей. */
export function renderDensity(width: number, height: number, deviceRatio: number, light: boolean): number {
  let density = Math.min(light ? 1 : 2, Math.max(1, deviceRatio));
  const area = Math.max(1, width * height);
  if (area * density * density > MAX_RENDER_PIXELS) density = Math.sqrt(MAX_RENDER_PIXELS / area);
  return Math.max(0.5, Math.floor(density * 100) / 100);
}

export type Blocker = 'rotate' | 'small' | null;

/** Плашка поверх игры: окно шире высоты — «Поверни телефон», ниже 480 px — «Окно мало». */
export function blocker(width: number, height: number): Blocker {
  if (width > height) return 'rotate';
  if (height < MIN_HEIGHT) return 'small';
  return null;
}

export const MAX_COLS = TOK.board.maxCols;
