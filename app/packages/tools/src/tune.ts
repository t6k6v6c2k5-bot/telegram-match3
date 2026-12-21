// Подбор нормы ходов и размера целей уровня под диапазоны ботов (ТЗ 5.7).
// Запуск: npm run tune -- --level 5 [--write]   или   npm run tune -- --all --write
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BOT_RANGES, LEVELS, type LevelFile } from '@storm/shared';
import { playLevel, runSeed, type BotKind } from './bots';

const LEVEL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../shared/levels');
const RUNS = 400;

function rate(def: LevelFile, kind: BotKind, runs = RUNS): number {
  let wins = 0;
  for (let i = 0; i < runs; i++) if (playLevel(def, runSeed(def.id, i), kind).won) wins++;
  return (wins * 100) / runs;
}

function variant(level: LevelFile, moves: number, count: number | null): LevelFile {
  return {
    ...level,
    moves,
    goals: level.goals.map((g) => (g.type === 'collect' && count !== null ? { ...g, count } : g)),
  };
}

interface Option {
  moves: number;
  count: number | null;
  weak: number;
  greedy: number;
  score: number;
}

function tune(level: LevelFile, movesList: number[], weakOverride: number | null, verbose: boolean): Option | null {
  const r = BOT_RANGES[level.band];
  const weakTarget = weakOverride ?? (level.band === 'tutorial' ? 55 : 33);
  // Жадный: в обучении чем выше, тем лучше; дальше — середина диапазона.
  const greedyTarget = level.band === 'tutorial' ? 99 : (r.greedy[0] + r.greedy[1]) / 2 + 1;
  const hasCollect = level.goals.some((g) => g.type === 'collect');
  const options: Option[] = [];
  for (const moves of movesList) {
    let count: number | null = null;
    if (hasCollect) {
      let lo = 3;
      let hi = 250;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (rate(variant(level, moves, mid), 'weak', 200) > weakTarget) lo = mid + 1;
        else hi = mid;
      }
      count = lo;
    }
    const v = variant(level, moves, count);
    const weak = rate(v, 'weak');
    const greedy = rate(v, 'greedy');
    const weakMiss = Math.max(0, r.weak[0] + 3 - weak, weak - (r.weak[1] - 3));
    const greedyLow = level.band === 'tutorial' ? 95.5 : r.greedy[0] + 4;
    const greedyHigh = level.band === 'tutorial' ? 100 : r.greedy[1];
    const greedyMiss = Math.max(0, greedyLow - greedy, greedy - greedyHigh);
    const score = weakMiss * 3 + greedyMiss * 3 + Math.abs(weak - weakTarget) / 4 + Math.abs(greedy - greedyTarget) / 2 + Math.abs(moves - level.moves) / 4;
    options.push({ moves, count, weak, greedy, score });
    if (verbose) console.log(`  уровень ${level.id}: ходов ${moves}, цель ${count ?? '—'}: слабый ${weak.toFixed(1)}%, жадный ${greedy.toFixed(1)}%, штраф ${score.toFixed(1)}`);
  }
  options.sort((a, b) => a.score - b.score);
  return options[0] ?? null;
}

const args = process.argv.slice(2);
const write = args.includes('--write');
const li = args.indexOf('--level');
const mi = args.indexOf('--moves');
const ids = li >= 0 ? args[li + 1].split(',').map(Number) : LEVELS.map((l) => l.id);
const wi = args.indexOf('--weak');
const weakOverride = wi >= 0 ? Number(args[wi + 1]) : null;
const verbose = args.includes('--verbose');
for (const id of ids) {
  const level = LEVELS.find((l) => l.id === id);
  if (!level) throw new Error('нет уровня ' + id);
  // По умолчанию пробуем текущую норму; --moves 10,12,14 задаёт список явно.
  const movesList = mi >= 0 ? args[mi + 1].split(',').map(Number) : [level.moves];
  const best = tune(level, movesList, weakOverride, verbose);
  if (!best) continue;
  console.log(`уровень ${id}: выбрано ходов ${best.moves}, цель ${best.count ?? '—'} (слабый ${best.weak.toFixed(1)}%, жадный ${best.greedy.toFixed(1)}%)`);
  if (write) {
    const file = path.join(LEVEL_DIR, 'level-' + String(id).padStart(3, '0') + '.json');
    const json = JSON.parse(fs.readFileSync(file, 'utf8')) as LevelFile;
    json.moves = best.moves;
    json.goals = variant(json, best.moves, best.count).goals;
    fs.writeFileSync(file, JSON.stringify(json, null, 2) + '\n');
  }
}
