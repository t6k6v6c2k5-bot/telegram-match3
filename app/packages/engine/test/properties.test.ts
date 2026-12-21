import fs from 'node:fs';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  anyMatch,
  createLevel,
  hashState,
  legalMoves,
  newJournal,
  outcomeOf,
  replay,
  serializeState,
  deserializeState,
  step,
  type Action,
  type GameState,
  type LevelDef,
} from '../src/index';
import { Shadow, invariantError } from './helpers';

interface Golden {
  levels: LevelDef[];
}
const golden = JSON.parse(fs.readFileSync(new URL('./golden/journals.json', import.meta.url), 'utf8')) as Golden;
const LEVELS = golden.levels;

/** Действие по трём случайным числам: чаще ход, иногда бустер или «+5 ходов». */
function pick(s: GameState, r: [number, number, number]): Action {
  const n = s.level.n;
  if (s.status === 2) return r[0] % 5 === 0 ? { t: 'undo' } : { t: 'extraMoves' };
  const roll = r[0] % 20;
  if (roll === 0) return { t: 'booster', kind: 'hammer', a: r[1] % n };
  if (roll === 1) return { t: 'booster', kind: 'glove', a: r[1] % n, b: r[2] % n };
  if (roll === 2) return { t: 'booster', kind: 'shuffle' };
  if (roll === 3) return { t: 'swap', a: r[1] % n, b: r[2] % n }; // обычно недопустимый
  if (roll === 4 && r[1] % 3 === 0) return { t: 'undo' };
  const moves = legalMoves(s);
  if (moves.length === 0) return { t: 'booster', kind: 'shuffle' };
  const m = moves[r[1] % moves.length];
  const [a, b] = r[2] % 2 === 0 ? [m.a, m.b] : [m.b, m.a];
  const full = s.level.threshold > 0 && s.charge >= s.level.threshold;
  return full && m.match ? { t: 'discharge', a, b } : { t: 'swap', a, b };
}

const game = fc.record({
  level: fc.integer({ min: 0, max: LEVELS.length - 1 }),
  seed: fc.integer({ min: 0, max: 0xffffffff }),
  kind: fc.integer({ min: 0, max: 2 }),
  help: fc.integer({ min: 0, max: 5 }),
  picks: fc.array(fc.tuple(fc.nat(1000), fc.nat(1000), fc.nat(1000)), { minLength: 1, maxLength: 60 }),
});

describe('свойства движка (fast-check)', () => {
  it('для любых ходов: клетки сохраняются, вне поля пусто, события полны, после хода есть ход или перемешивание, повтор журнала даёт тот же итог', () => {
    fc.assert(
      fc.property(game, (g) => {
        const def = LEVELS[g.level];
        const kinds = def.dischargeKinds;
        let s = createLevel(def, g.seed, { dischargeKind: kinds[g.kind % kinds.length], helpMoves: g.help });
        const cells = s.level.mask.reduce((a, b) => a + b, 0);
        const journal = newJournal(s, 1);
        const shadow = new Shadow(s);
        expect(invariantError(s)).toBe('');
        for (const r of g.picks) {
          if (s.status === 1 || journal.actions.length >= 120) break;
          const action = pick(s, r);
          const before = hashState(s);
          const res = step(s, action);
          expect(hashState(s)).toBe(before); // вход не изменён
          if (res.state === s) {
            expect(res.events.length).toBe(1);
            expect(res.events[0].t).toBe('reject');
            if (s.status === 2) break;
            continue;
          }
          journal.actions.push(action);
          shadow.apply(res.events);
          s = res.state;
          expect(shadow.matches(s)).toBe(true);
          expect(invariantError(s)).toBe('');
          expect(s.level.mask.reduce((a, b) => a + b, 0)).toBe(cells);
          if (s.status === 0) {
            // После любого хода: готовых рядов нет, и ход есть (иначе было бы перемешивание или проигрыш).
            expect(anyMatch(s.piece, s.level)).toBe(false);
            expect(legalMoves(s).length).toBeGreaterThanOrEqual(1);
          }
          if (s.status === 1) expect(res.events[res.events.length - 1].t).toBe('win');
        }
        const again = replay(def, g.seed, journal);
        expect(again).toEqual({ ok: true, outcome: outcomeOf(s) });
        expect(replay(def, g.seed, journal)).toEqual(again);
        expect(hashState(deserializeState(serializeState(s)))).toBe(hashState(s));
      }),
      { numRuns: 400, seed: 20261221 },
    );
  });

  it('на поле без ящиков и цепей пустых клеток не бывает', () => {
    const plain = LEVELS.filter((l) => !/[CD]/.test(l.layout.join('')) && !(l.chains ?? []).join('').includes('1'));
    fc.assert(
      fc.property(fc.integer({ min: 0, max: plain.length - 1 }), fc.integer({ min: 0, max: 0xffffffff }), fc.array(fc.nat(1000), { maxLength: 40 }), (li, seed, picks) => {
        let s = createLevel(plain[li], seed);
        for (const r of picks) {
          if (s.status !== 0) break;
          s = step(s, pick(s, [5, r, r])).state;
          for (let i = 0; i < s.level.n; i++) expect(s.piece[i] !== 0).toBe(s.level.mask[i] === 1);
        }
      }),
      { numRuns: 200, seed: 7 },
    );
  });
});
