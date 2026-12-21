// Чтение поля: ряды, допустимые обмены. Состояние снаружи не меняется
// (внутри обмен пробуется на месте и сразу возвращается).
import {
  ACORN,
  CRATE,
  EMPTY,
  MAX_COLORS,
  RAINBOW,
  ROCKET_H,
  type CompiledLevel,
  type GameState,
  type Move,
} from './types';

export function isChip(p: number): boolean {
  return p >= 1 && p <= MAX_COLORS;
}

export function isBonus(p: number): boolean {
  return p >= ROCKET_H && p <= RAINBOW;
}

/** Есть ли ряд из 3+ через клетку i. */
export function matchAt(piece: Int8Array, L: CompiledLevel, i: number): boolean {
  const c = piece[i];
  if (c < 1 || c > MAX_COLORS) return false;
  const w = L.w;
  const x = L.xs[i];
  const y = L.ys[i];
  let run = 1;
  for (let k = 1; x - k >= 0 && piece[i - k] === c; k++) run++;
  for (let k = 1; x + k < w && piece[i + k] === c; k++) run++;
  if (run >= 3) return true;
  run = 1;
  for (let k = 1; y - k >= 0 && piece[i - k * w] === c; k++) run++;
  for (let k = 1; y + k < L.h && piece[i + k * w] === c; k++) run++;
  return run >= 3;
}

/** Есть ли на поле готовый ряд. */
export function anyMatch(piece: Int8Array, L: CompiledLevel): boolean {
  const w = L.w;
  for (let i = 0; i < L.n; i++) {
    const c = piece[i];
    if (c < 1 || c > MAX_COLORS) continue;
    if (L.xs[i] + 2 < w && piece[i + 1] === c && piece[i + 2] === c) return true;
    if (L.ys[i] + 2 < L.h && piece[i + w] === c && piece[i + 2 * w] === c) return true;
  }
  return false;
}

/** Можно ли двигать содержимое клетки. */
export function movable(s: GameState, i: number): boolean {
  const p = s.piece[i];
  return p !== EMPTY && p !== CRATE && s.chain[i] === 0;
}

export function inBoard(L: CompiledLevel, i: number): boolean {
  return (i | 0) === i && i >= 0 && i < L.n && L.mask[i] === 1;
}

export function adjacent(L: CompiledLevel, a: number, b: number): boolean {
  const dx = Math.abs(L.xs[a] - L.xs[b]);
  const dy = Math.abs(L.ys[a] - L.ys[b]);
  return dx + dy === 1;
}

/**
 * Вид обмена соседних клеток: 0 — недопустим, 1 — даёт ряд, 2 — запускает бонус,
 * 3 — и ряд, и бонус. Клетки должны существовать и быть соседними.
 */
export function swapKind(s: GameState, a: number, b: number): number {
  if (!movable(s, a) || !movable(s, b)) return 0;
  const piece = s.piece;
  const pa = piece[a];
  const pb = piece[b];
  const ba = isBonus(pa);
  const bb = isBonus(pb);
  if (ba && bb) return 2;
  if (ba || bb) {
    const other = ba ? pb : pa;
    if ((ba ? pa : pb) === RAINBOW) return isChip(other) ? 2 : 0;
    if (other === ACORN) return 2;
    piece[a] = pb;
    piece[b] = pa;
    const m = matchAt(piece, s.level, ba ? a : b);
    piece[a] = pa;
    piece[b] = pb;
    return m ? 3 : 2;
  }
  if (pa === pb) return 0;
  piece[a] = pb;
  piece[b] = pa;
  const m = matchAt(piece, s.level, a) || matchAt(piece, s.level, b);
  piece[a] = pa;
  piece[b] = pb;
  return m ? 1 : 0;
}

/**
 * Число допустимых обменов: всего * 256 + дающих ряд.
 * limit — остановиться, когда всего набралось столько (0 — считать все).
 */
export function countMoves(s: GameState, limit: number): number {
  const L = s.level;
  const w = L.w;
  let total = 0;
  let matching = 0;
  for (let i = 0; i < L.n; i++) {
    if (L.mask[i] === 0) continue;
    if (L.xs[i] + 1 < w && L.mask[i + 1] === 1) {
      const k = swapKind(s, i, i + 1);
      if (k !== 0) {
        total++;
        if (k !== 2) matching++;
      }
    }
    if (i + w < L.n && L.mask[i + w] === 1) {
      const k = swapKind(s, i, i + w);
      if (k !== 0) {
        total++;
        if (k !== 2) matching++;
      }
    }
    if (limit > 0 && total >= limit && matching > 0) break;
  }
  return total * 256 + matching;
}

/**
 * Все допустимые обмены (каждая пара один раз, a < b; обратный порядок тоже допустим
 * и отличается только центром разряда и местом, куда встаёт бонус).
 * Список не зависит от числа ходов и заряда: это проверяет step.
 */
export function legalMoves(state: GameState): Move[] {
  const L = state.level;
  const w = L.w;
  const out: Move[] = [];
  for (let i = 0; i < L.n; i++) {
    if (L.mask[i] === 0) continue;
    if (L.xs[i] + 1 < w && L.mask[i + 1] === 1) {
      const k = swapKind(state, i, i + 1);
      if (k !== 0) out.push({ a: i, b: i + 1, match: k !== 2, bonus: k >= 2 });
    }
    if (i + w < L.n && L.mask[i + w] === 1) {
      const k = swapKind(state, i, i + w);
      if (k !== 0) out.push({ a: i, b: i + w, match: k !== 2, bonus: k >= 2 });
    }
  }
  return out;
}

/** Самый частый вид фишек на поле (при равенстве — меньший номер); 0 — фишек нет. */
export function mostFrequentColor(piece: Int8Array, n: number): number {
  let best = 0;
  let bestCount = 0;
  for (let c = 1; c <= MAX_COLORS; c++) {
    let count = 0;
    for (let i = 0; i < n; i++) if (piece[i] === c) count++;
    if (count > bestCount) {
      bestCount = count;
      best = c;
    }
  }
  return best;
}
