// Распознавание хода: жест по фишке или два касания — оба способа всегда (ТЗ 6.5).

export interface Grid {
  x: number;
  y: number;
  cell: number;
  cols: number;
  rows: number;
  mask: ArrayLike<number>;
}

export const DRAG_START_PX = 12;
export const PULL_MAX_PX = 3;
export const SELECT_TIMEOUT_MS = 2000;

/** Касание относится к клетке, к центру которой оно ближе; дальше 3/4 клетки от любого центра — мимо поля. */
export function cellAt(g: Grid, px: number, py: number): number {
  let best = -1;
  let bestD = g.cell * g.cell * 0.5625;
  for (let i = 0; i < g.cols * g.rows; i++) {
    if (!g.mask[i]) continue;
    const cx = g.x + ((i % g.cols) + 0.5) * g.cell;
    const cy = g.y + (Math.floor(i / g.cols) + 0.5) * g.cell;
    const d = (px - cx) * (px - cx) + (py - cy) * (py - cy);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

export function neighbor(g: Grid, cell: number, dx: number, dy: number): number {
  const x = (cell % g.cols) + dx;
  const y = Math.floor(cell / g.cols) + dy;
  if (x < 0 || y < 0 || x >= g.cols || y >= g.rows) return -1;
  const i = y * g.cols + x;
  return g.mask[i] ? i : -1;
}

export function adjacent(g: Grid, a: number, b: number): boolean {
  const ax = a % g.cols;
  const bx = b % g.cols;
  return Math.abs(ax - bx) + Math.abs(Math.floor(a / g.cols) - Math.floor(b / g.cols)) === 1;
}

export type GestureOut =
  | { t: 'press'; cell: number }
  | { t: 'pull'; cell: number; dx: number; dy: number }
  | { t: 'release'; cell: number }
  | { t: 'select'; cell: number }
  /** failed — сорвавшийся жест: касание без второй фишки в течение 2 с. */
  | { t: 'deselect'; cell: number; failed: boolean }
  | { t: 'swap'; a: number; b: number };

export class Gesture {
  grid: Grid;
  selected = -1;
  private selectedAt = 0;
  private downCell = -1;
  private downX = 0;
  private downY = 0;
  private dragging = false;

  constructor(grid: Grid) {
    this.grid = grid;
  }

  down(x: number, y: number, _time: number): GestureOut[] {
    const cell = cellAt(this.grid, x, y);
    this.downCell = cell;
    this.downX = x;
    this.downY = y;
    this.dragging = cell >= 0;
    return cell >= 0 ? [{ t: 'press', cell }] : [];
  }

  move(x: number, y: number, _time: number): GestureOut[] {
    if (!this.dragging) return [];
    const dx = x - this.downX;
    const dy = y - this.downY;
    const cell = this.downCell;
    if (dx * dx + dy * dy < DRAG_START_PX * DRAG_START_PX) {
      const len = Math.hypot(dx, dy);
      const k = len > PULL_MAX_PX ? PULL_MAX_PX / len : 1;
      return [{ t: 'pull', cell, dx: dx * k, dy: dy * k }];
    }
    // Жест начат: направление — по большей оси.
    this.dragging = false;
    this.downCell = -1;
    const horizontal = Math.abs(dx) >= Math.abs(dy);
    const target = neighbor(this.grid, cell, horizontal ? Math.sign(dx) : 0, horizontal ? 0 : Math.sign(dy));
    const out: GestureOut[] = [{ t: 'release', cell }];
    if (this.selected >= 0) {
      out.push({ t: 'deselect', cell: this.selected, failed: false });
      this.selected = -1;
    }
    if (target >= 0) out.push({ t: 'swap', a: cell, b: target });
    return out;
  }

  up(_x: number, _y: number, time: number): GestureOut[] {
    if (!this.dragging) return [];
    this.dragging = false;
    const cell = this.downCell;
    this.downCell = -1;
    const out: GestureOut[] = [{ t: 'release', cell }];
    const prev = this.selected;
    if (prev < 0) {
      this.selected = cell;
      this.selectedAt = time;
      out.push({ t: 'select', cell });
    } else if (prev === cell) {
      this.selected = -1;
      out.push({ t: 'deselect', cell, failed: false });
    } else if (adjacent(this.grid, prev, cell)) {
      this.selected = -1;
      out.push({ t: 'deselect', cell: prev, failed: false }, { t: 'swap', a: prev, b: cell });
    } else {
      // Касание несоседней фишки срывом не считается: выделение переходит на неё.
      this.selected = cell;
      this.selectedAt = time;
      out.push({ t: 'deselect', cell: prev, failed: false }, { t: 'select', cell });
    }
    return out;
  }

  /** Вызывается по часам: выделение без второй фишки дольше 2 с снимается — это сорвавшийся жест. */
  tick(time: number): GestureOut[] {
    if (this.selected >= 0 && !this.dragging && time - this.selectedAt >= SELECT_TIMEOUT_MS) {
      const cell = this.selected;
      this.selected = -1;
      return [{ t: 'deselect', cell, failed: true }];
    }
    return [];
  }

  cancel(): GestureOut[] {
    const out: GestureOut[] = [];
    if (this.dragging && this.downCell >= 0) out.push({ t: 'release', cell: this.downCell });
    if (this.selected >= 0) out.push({ t: 'deselect', cell: this.selected, failed: false });
    this.dragging = false;
    this.downCell = -1;
    this.selected = -1;
    return out;
  }
}
