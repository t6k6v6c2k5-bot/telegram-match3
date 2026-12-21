// Разведка настройки: для уровня перебирает нормы ходов и пороги шкалы, подбирает размер цели
// под долю слабого бота и печатает жадного с разрядом и без.
// npm run explore -- --level 11 --moves 8,10,12 --thresholds 30,40 [--weak 37] [--runs 300]
import { LEVELS, type LevelFile } from '@storm/shared';
import { playLevel, runSeed, type BotKind } from './bots';

export function rateOf(def: LevelFile, kind: BotKind, runs: number): number {
  let wins = 0;
  for (let i = 0; i < runs; i++) if (playLevel(def, runSeed(def.id, i), kind).won) wins++;
  return (wins * 100) / runs;
}

export function withCount(level: LevelFile, moves: number, threshold: number, count: number | null): LevelFile {
  return {
    ...level,
    moves,
    chargeThreshold: threshold,
    goals: level.goals.map((g) => (g.type === 'collect' && count !== null ? { ...g, count } : g)),
  };
}

/** Размер цели, при котором слабый бот выигрывает около weakTarget процентов. */
export function fitCount(level: LevelFile, moves: number, threshold: number, weakTarget: number, runs = 200): number | null {
  if (!level.goals.some((g) => g.type === 'collect')) return null;
  let lo = 3;
  let hi = 250;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (rateOf(withCount(level, moves, threshold, mid), 'weak', runs) > weakTarget) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function main(): void {
  const args = process.argv.slice(2);
  const arg = (name: string, d: string): string => {
    const i = args.indexOf('--' + name);
    return i >= 0 ? args[i + 1] : d;
  };
  const runs = Number(arg('runs', '300'));
  for (const id of arg('level', '11').split(',').map(Number)) {
    const level = LEVELS.find((l) => l.id === id) as LevelFile;
    const weakTarget = Number(arg('weak', level.band === 'tutorial' ? '55' : '37'));
    for (const threshold of arg('thresholds', String(level.chargeThreshold)).split(',').map(Number)) {
      for (const moves of arg('moves', String(level.moves)).split(',').map(Number)) {
        const count = fitCount(level, moves, threshold, weakTarget);
        const v = withCount(level, moves, threshold, count);
        const weak = rateOf(v, 'weak', runs);
        const greedy = rateOf(v, 'greedy', runs);
        const off = rateOf({ ...v, chargeThreshold: 0 }, 'greedy', runs);
        console.log(`ур. ${id} порог ${threshold} ходов ${moves} цель ${count ?? '—'}: слабый ${weak.toFixed(1)} жадный ${greedy.toFixed(1)} без разряда ${off.toFixed(1)} (разница ${(greedy - off).toFixed(1)})`);
      }
    }
  }
}

if (process.argv[1] && process.argv[1].endsWith('explore.ts')) main();
