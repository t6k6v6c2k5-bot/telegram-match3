// Модель поля для отрисовки. Строится из состояния один раз (после createLevel или
// восстановления) и дальше меняется только событиями step (ТЗ 8.1, «Договор движка»).
import { ACORN, BOMB, CRATE, EMPTY, RAINBOW, ROCKET_H, ROCKET_V } from '@storm/engine';
import type { BonusPiece, DischargeKind, GameState } from '@storm/engine';

export interface BoardModel {
  w: number;
  h: number;
  n: number;
  mask: Uint8Array;
  piece: Int8Array;
  ice: Int8Array;
  crate: Int8Array;
  chain: Int8Array;
  /** Номер спрайта в клетке, 0 — пусто. */
  id: Int32Array;
  nextId: number;
  /** Верхняя существующая строка каждого столбца. */
  topRow: Int8Array;
}

export function modelFromState(s: GameState): BoardModel {
  const L = s.level;
  const m: BoardModel = {
    w: L.w,
    h: L.h,
    n: L.n,
    mask: Uint8Array.from(L.mask),
    piece: Int8Array.from(s.piece),
    ice: Int8Array.from(s.ice),
    crate: Int8Array.from(s.crate),
    chain: Int8Array.from(s.chain),
    id: new Int32Array(L.n),
    nextId: 1,
    topRow: new Int8Array(L.w),
  };
  for (let i = 0; i < m.n; i++) if (m.piece[i] !== EMPTY) m.id[i] = m.nextId++;
  for (let x = 0; x < m.w; x++) {
    let top = 0;
    while (top < m.h && m.mask[top * m.w + x] === 0) top++;
    m.topRow[x] = top;
  }
  return m;
}

export function bonusCode(b: BonusPiece): number {
  return b === 'rocketH' ? ROCKET_H : b === 'rocketV' ? ROCKET_V : b === 'bomb' ? BOMB : RAINBOW;
}

export function isChipCode(p: number): boolean {
  return p >= 1 && p <= 6;
}

export function isBonusCode(p: number): boolean {
  return p >= ROCKET_H && p <= RAINBOW;
}

export { ACORN, BOMB, CRATE, EMPTY, RAINBOW, ROCKET_H, ROCKET_V };

/**
 * Зона разряда для показа контура до хода (ТЗ 6.5): center — клетка, куда придёт взятая фишка,
 * color — её вид (для «Вспышки»).
 */
export function dischargeZone(m: BoardModel, kind: DischargeKind, center: number, color: number): number[] {
  const cx = center % m.w;
  const cy = (center - cx) / m.w;
  const out: number[] = [];
  for (let i = 0; i < m.n; i++) {
    if (m.mask[i] === 0) continue;
    const x = i % m.w;
    const y = (i - x) / m.w;
    let inside: boolean;
    if (kind === 'lightning') inside = x === cx || y === cy;
    else if (kind === 'vortex') inside = Math.abs(x - cx) <= 2 && Math.abs(y - cy) <= 2;
    else inside = i === center || (m.piece[i] === color && isChipCode(color));
    if (inside) out.push(i);
  }
  return out;
}
