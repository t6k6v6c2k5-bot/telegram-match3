// Проверка уровня четырьмя ботами по правилам ТЗ 5.7.
import { BOT_RANGES, type LevelFile } from '@storm/shared';
import { BOT_KINDS, playLevel, runSeed, type BotKind } from './bots';
import { wilson } from './stats';

export interface BotResult {
  wins: number;
  runs: number;
  rate: number;
  low: number;
  high: number;
  /** Интервал Уилсона целиком внутри диапазона, расширенного на 2 пункта. */
  inRange: boolean;
  avgMovesOnWin: number;
}

export interface LevelCheck {
  id: number;
  band: string;
  moves: number;
  goals: string;
  bots: Record<BotKind, BotResult>;
  /** Расчётливый не ниже жадного (с допуском 2 пункта на шум выборки). */
  calcNotBelowGreedy: boolean;
  skillGap: number;
  skillGapOk: boolean;
  /** Доли побед сильного бота по 10 группам зёрен. */
  strongGroups: number[];
  groupsOk: boolean;
  accepted: boolean;
  problems: string[];
}

const TOLERANCE = 2;

export function goalsText(level: LevelFile): string {
  return level.goals
    .map((g) => (g.type === 'collect' ? `вид ${g.color}×${g.count}` : g.type === 'ice' ? 'лёд' : g.type === 'crates' ? 'ящики' : 'жёлуди'))
    .join(' + ');
}

export function checkLevel(level: LevelFile, runs: number, kinds: BotKind[] = BOT_KINDS): LevelCheck {
  const ranges = BOT_RANGES[level.band];
  const bots = {} as Record<BotKind, BotResult>;
  const strongWins: boolean[] = [];
  for (const kind of BOT_KINDS) {
    let wins = 0;
    let moves = 0;
    const n = kinds.includes(kind) ? runs : 0;
    for (let i = 0; i < n; i++) {
      const r = playLevel(level, runSeed(level.id, i), kind);
      if (r.won) {
        wins++;
        moves += r.movesUsed;
      }
      if (kind === 'strong') strongWins.push(r.won);
    }
    const [low, high] = wilson(wins, n);
    const range = kind === 'weak' ? ranges.weak : kind === 'strong' ? ranges.strong : kind === 'greedy' ? ranges.greedy : [0, 100];
    bots[kind] = {
      wins,
      runs: n,
      rate: n ? (wins * 100) / n : 0,
      low,
      high,
      inRange: n > 0 && low >= range[0] - TOLERANCE && high <= range[1] + TOLERANCE,
      avgMovesOnWin: wins ? moves / wins : 0,
    };
  }
  const problems: string[] = [];
  const full = kinds.length === BOT_KINDS.length;
  if (!bots.weak.inRange) problems.push(`слабый вне ${ranges.weak[0]}–${ranges.weak[1]}%`);
  if (!bots.greedy.inRange) problems.push(`жадный вне ${ranges.greedy[0]}–${ranges.greedy[1]}%`);
  const calcNotBelowGreedy = bots.calc.rate >= bots.greedy.rate - TOLERANCE;
  const skillGap = bots.strong.rate - bots.weak.rate;
  const skillGapOk = skillGap >= ranges.skillGap;
  const strongGroups: number[] = [];
  const groupSize = Math.max(1, Math.floor(runs / 10));
  for (let g = 0; g < 10 && full; g++) {
    const part = strongWins.slice(g * groupSize, (g + 1) * groupSize);
    strongGroups.push((part.filter(Boolean).length * 100) / Math.max(1, part.length));
  }
  const groupsOk = strongGroups.every((v) => v >= ranges.strong[0] - 10 && v <= ranges.strong[1] + 10);
  if (full) {
    if (!bots.strong.inRange) problems.push(`сильный вне ${ranges.strong[0]}–${ranges.strong[1]}%`);
    if (!calcNotBelowGreedy) problems.push('расчётливый ниже жадного');
    if (!skillGapOk) problems.push(`разница сильный − слабый меньше ${ranges.skillGap} п.`);
    if (!groupsOk) problems.push('разброс сильного по группам зёрен больше 10 п.');
  }
  return {
    id: level.id,
    band: level.band,
    moves: level.moves,
    goals: goalsText(level),
    bots,
    calcNotBelowGreedy,
    skillGap,
    skillGapOk,
    strongGroups,
    groupsOk,
    accepted: problems.length === 0,
    problems,
  };
}
