// Проверка разряда (ТЗ 3.3): тот же уровень на тех же зёрнах с разрядом и без него.
import { levelClass, type LevelFile } from '@storm/shared';
import { playLevel, runSeed, type BotKind } from './bots';

export const DISCHARGE_BOTS: BotKind[] = ['greedy', 'calc', 'strong'];

export interface DischargeResult {
  id: number;
  band: string;
  cls: string;
  threshold: number;
  runs: number;
  /** Доля побед с разрядом и без него, проценты, по ботам. */
  withRate: Record<string, number>;
  withoutRate: Record<string, number>;
  /** Прибавка побед от разряда: среднее по трём ботам, пункты; парное сравнение, интервал 95%. */
  uplift: number;
  upliftLow: number;
  upliftHigh: number;
  /** Ходов до победы у жадного бота при запасе в 40 ходов. */
  movesWith: number;
  movesWithout: number;
  /** На сколько процентов разряд сокращает число ходов до победы. */
  movesCut: number;
  rule: string;
  ok: boolean;
}

function movesToWin(level: LevelFile, runs: number): number {
  let total = 0;
  const long = { ...level, moves: 40 };
  for (let i = 0; i < runs; i++) {
    const r = playLevel(long, runSeed(level.id, i), 'greedy');
    total += r.won ? r.movesUsed : 40;
  }
  return total / runs;
}

export function dischargeCheck(level: LevelFile, runs: number, threshold = level.chargeThreshold): DischargeResult {
  const on: LevelFile = { ...level, chargeThreshold: threshold };
  const off: LevelFile = { ...level, chargeThreshold: 0 };
  const withRate: Record<string, number> = {};
  const withoutRate: Record<string, number> = {};
  const diffs: number[] = [];
  for (const kind of DISCHARGE_BOTS) {
    let a = 0;
    let b = 0;
    for (let i = 0; i < runs; i++) {
      const seed = runSeed(level.id, i);
      const w = playLevel(on, seed, kind).won ? 1 : 0;
      const o = playLevel(off, seed, kind).won ? 1 : 0;
      a += w;
      b += o;
      diffs.push(w - o);
    }
    withRate[kind] = (a * 100) / runs;
    withoutRate[kind] = (b * 100) / runs;
  }
  const mean = diffs.reduce((x, y) => x + y, 0) / diffs.length;
  const sd = Math.sqrt(diffs.reduce((x, y) => x + (y - mean) * (y - mean), 0) / Math.max(1, diffs.length - 1));
  const half = (1.959964 * sd) / Math.sqrt(diffs.length);
  const movesRuns = Math.min(runs, 200);
  const movesWith = movesToWin(on, movesRuns);
  const movesWithout = movesToWin(off, movesRuns);
  const movesCut = ((movesWithout - movesWith) * 100) / movesWithout;
  const uplift = mean * 100;
  const tutorial = level.band === 'tutorial';
  return {
    id: level.id,
    band: level.band,
    cls: levelClass(level),
    threshold,
    runs,
    withRate,
    withoutRate,
    uplift,
    upliftLow: (mean - half) * 100,
    upliftHigh: (mean + half) * 100,
    movesWith,
    movesWithout,
    movesCut,
    rule: tutorial ? 'ходов меньше на ≥ 8%' : 'побед больше на 3–8 п.',
    ok: tutorial ? movesCut >= 8 : uplift >= 3 && uplift <= 8,
  };
}
