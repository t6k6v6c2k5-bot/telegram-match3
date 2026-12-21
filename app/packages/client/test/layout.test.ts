import { describe, expect, it } from 'vitest';
import { blocker, cellSize, fieldLayout, renderDensity, tightMode, BOTTOM_BAR, MAX_RENDER_PIXELS } from '../src/core/layout';
import { cellAt, Gesture, type Grid } from '../src/core/gesture';
import { TOK } from '../src/core/tokens';

describe('размер клетки (ТЗ 6.5)', () => {
  it('таблица окон: 8×8', () => {
    expect(cellSize(320, 500, 8, 8, true)).toBe(31);
    expect(cellSize(360, 570, 8, 8, true)).toBe(35);
    expect(cellSize(390, 760, 8, 8, false)).toBe(46);
    expect(cellSize(412, 830, 8, 8, false)).toBe(49);
    expect(cellSize(768, 950, 8, 8, false)).toBe(73);
  });

  it('наименьшая клетка не меньше токена minCell', () => {
    expect(cellSize(320, 500, 8, 8, true)).toBeGreaterThanOrEqual(TOK.touch.minCell);
  });

  it('тесный режим: включается ниже 700, выключается с 720, между — держится', () => {
    expect(tightMode(false, 699)).toBe(true);
    expect(tightMode(false, 700)).toBe(false);
    expect(tightMode(true, 710)).toBe(true);
    expect(tightMode(false, 710)).toBe(false);
    expect(tightMode(true, 720)).toBe(false);
    expect(tightMode(false, 900, 1.25)).toBe(true);
  });

  it('блоки не накладываются и не выходят за экран на всех размерах', () => {
    const sizes = [
      [320, 500],
      [320, 568],
      [360, 640],
      [390, 844],
      [412, 915],
      [768, 1024],
    ];
    for (const [w, h] of sizes) {
      for (const [cols, rows] of [
        [6, 6],
        [7, 7],
        [8, 8],
        [8, 7],
        [7, 6],
      ]) {
        const l = fieldLayout({ w, h, safeTop: 0, safeBottom: 0 }, cols, rows, false);
        const tag = w + '×' + h + ' ' + cols + '×' + rows;
        expect(l.board.x, tag).toBeGreaterThanOrEqual(8);
        expect(l.board.x + l.board.w, tag).toBeLessThanOrEqual(w - 8);
        expect(l.top.y + l.top.h, tag).toBeLessThanOrEqual(l.rumble.y);
        expect(l.rumble.y + l.rumble.h, tag).toBeLessThanOrEqual(l.board.y);
        expect(l.board.y + l.board.h + l.frame, tag).toBeLessThanOrEqual(l.bottom.y);
        expect(l.bottom.y + l.bottom.h, tag).toBeLessThanOrEqual(h);
        expect(l.board.h, tag).toBeLessThanOrEqual(h * (l.tight ? 0.5 : 0.62));
        expect(l.bubble.w, tag).toBeGreaterThan(120);
        expect(l.cell, tag).toBeGreaterThanOrEqual(31);
        if (l.tight) {
          expect(l.bottom.h).toBe(64);
          expect(l.top.y + l.top.h).toBeLessThanOrEqual(88);
        }
      }
    }
    expect(BOTTOM_BAR).toBe(64);
  });

  it('безопасные отступы сдвигают панели', () => {
    const l = fieldLayout({ w: 390, h: 844, safeTop: 47, safeBottom: 34 }, 8, 8, false);
    expect(l.top.y).toBeGreaterThanOrEqual(47);
    expect(l.bottom.y + l.bottom.h).toBe(844 - 34);
  });

  it('буфер отрисовки не больше 1,5 млн пикселей, плотность не выше 2; в лёгкой графике — 1', () => {
    for (const [w, h] of [
      [320, 568],
      [360, 640],
      [390, 844],
      [412, 915],
      [768, 1024],
    ]) {
      for (const dpr of [1, 2, 3]) {
        const d = renderDensity(w, h, dpr, false);
        expect(d).toBeLessThanOrEqual(2);
        expect(w * h * d * d).toBeLessThanOrEqual(MAX_RENDER_PIXELS);
        expect(renderDensity(w, h, dpr, true)).toBeLessThanOrEqual(1);
      }
    }
  });

  it('плашки «Поверни телефон» и «Окно мало»', () => {
    expect(blocker(844, 390)).toBe('rotate');
    expect(blocker(320, 400)).toBe('small');
    expect(blocker(390, 844)).toBeNull();
  });
});

describe('касания и жесты (ТЗ 6.5)', () => {
  const grid = (cell: number): Grid => ({ x: 16, y: 100, cell, cols: 8, rows: 8, mask: new Uint8Array(64).fill(1) });

  it('1 000 касаний со смещением до 30% клетки попадают в нужную клетку', () => {
    let rnd = 12345;
    const next = (): number => {
      rnd = (Math.imul(rnd, 1664525) + 1013904223) >>> 0;
      return rnd / 4294967296;
    };
    for (const cell of [31, 35, 46, 49, 73]) {
      const g = grid(cell);
      for (let i = 0; i < 1000; i++) {
        const target = Math.floor(next() * 64);
        const cx = g.x + ((target % 8) + 0.5) * cell;
        const cy = g.y + (Math.floor(target / 8) + 0.5) * cell;
        const angle = next() * Math.PI * 2;
        const r = next() * 0.3 * cell;
        expect(cellAt(g, cx + Math.cos(angle) * r, cy + Math.sin(angle) * r)).toBe(target);
      }
    }
  });

  it('жесты под углом до 30° к оси распознаются в нужную сторону', () => {
    for (const cell of [31, 35, 46, 49, 73]) {
      const g = grid(cell);
      const from = 27;
      const cx = g.x + (3 + 0.5) * cell;
      const cy = g.y + (3 + 0.5) * cell;
      const dirs: [number, number, number][] = [
        [1, 0, 28],
        [-1, 0, 26],
        [0, 1, 35],
        [0, -1, 19],
      ];
      for (const [dx, dy, to] of dirs) {
        for (const deg of [-30, -15, 0, 15, 30]) {
          const base = Math.atan2(dy, dx) + (deg * Math.PI) / 180;
          const ge = new Gesture(g);
          ge.down(cx, cy, 0);
          const out = ge.move(cx + Math.cos(base) * 20, cy + Math.sin(base) * 20, 50);
          expect(out.find((o) => o.t === 'swap')).toEqual({ t: 'swap', a: from, b: to });
        }
      }
    }
  });

  it('жест начинается после сдвига на 12 px; до этого фишка тянется не дальше 3 px', () => {
    const g = grid(46);
    const ge = new Gesture(g);
    ge.down(40, 120, 0);
    const pull = ge.move(51, 120, 10);
    expect(pull).toEqual([{ t: 'pull', cell: 0, dx: 3, dy: 0 }]);
    expect(ge.move(52, 120, 20).some((o) => o.t === 'swap')).toBe(true);
  });

  it('два касания: выбор, затем соседняя — обмен от первой выбранной', () => {
    const ge = new Gesture(grid(46));
    ge.down(40, 120, 0);
    expect(ge.up(41, 121, 50)).toContainEqual({ t: 'select', cell: 0 });
    ge.down(40 + 46, 120, 300);
    expect(ge.up(40 + 46, 120, 350)).toContainEqual({ t: 'swap', a: 0, b: 1 });
    expect(ge.selected).toBe(-1);
  });

  it('несоседняя фишка переносит выделение и срывом не считается; 2 с без второй фишки — срыв', () => {
    const ge = new Gesture(grid(46));
    ge.down(40, 120, 0);
    ge.up(40, 120, 10);
    ge.down(40 + 46 * 3, 120, 500);
    const out = ge.up(40 + 46 * 3, 120, 520);
    expect(out).toContainEqual({ t: 'deselect', cell: 0, failed: false });
    expect(out).toContainEqual({ t: 'select', cell: 3 });
    expect(ge.tick(2000)).toEqual([]);
    expect(ge.tick(2520)).toEqual([{ t: 'deselect', cell: 3, failed: true }]);
  });

  it('касание мимо поля и в вырезанную клетку ничего не выбирает', () => {
    const g = grid(46);
    (g.mask as Uint8Array)[0] = 0;
    expect(cellAt(g, 5, 5)).toBe(-1);
    expect(cellAt(g, 16 + 10, 100 + 10)).toBe(-1);
    expect(cellAt(g, 16 + 40, 100 + 20)).toBe(1);
  });
});
