// Подбор нормы ходов и размера целей уровня под середину диапазонов ботов (ТЗ 5.7).
// npm run tune -- --level 11,12 --moves 8,10,12 [--weak 37] [--greedy 91] [--write] [--verbose]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LEVELS, type LevelFile } from '@storm/shared';
import { fitCount, rateOf, withCount } from './explore';

const LEVEL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../shared/levels');
const args = process.argv.slice(2);
const arg = (name: string): string | undefined => {
  const i = args.indexOf('--' + name);
  return i >= 0 ? args[i + 1] : undefined;
};
const ids = (arg('level') ?? LEVELS.map((l) => l.id).join(',')).split(',').map(Number);

for (const id of ids) {
  const level = LEVELS.find((l) => l.id === id) as LevelFile;
  const tutorial = level.band === 'tutorial';
  const weakTarget = Number(arg('weak') ?? (tutorial ? 55 : 37));
  const greedyTarget = Number(arg('greedy') ?? (tutorial ? 99 : 91));
  const movesList = (arg('moves') ?? String(level.moves)).split(',').map(Number);
  let best: { moves: number; count: number | null; weak: number; greedy: number; score: number } | null = null;
  for (const moves of movesList) {
    const count = fitCount(level, moves, level.chargeThreshold, weakTarget);
    const v = withCount(level, moves, level.chargeThreshold, count);
    const weak = rateOf(v, 'weak', 400);
    const greedy = rateOf(v, 'greedy', 400);
    const score = Math.abs(weak - weakTarget) / 2 + Math.abs(greedy - greedyTarget) + Math.abs(moves - level.moves) / 8;
    if (args.includes('--verbose')) console.log(`  ур. ${id}: ходов ${moves}, цель ${count ?? '—'}: слабый ${weak.toFixed(1)}, жадный ${greedy.toFixed(1)}`);
    if (!best || score < best.score) best = { moves, count, weak, greedy, score };
  }
  if (!best) continue;
  console.log(`ур. ${id}: выбрано ходов ${best.moves}, цель ${best.count ?? '—'} (слабый ${best.weak.toFixed(1)}, жадный ${best.greedy.toFixed(1)})`);
  if (args.includes('--write')) {
    const file = path.join(LEVEL_DIR, 'level-' + String(id).padStart(3, '0') + '.json');
    const json = JSON.parse(fs.readFileSync(file, 'utf8')) as LevelFile;
    json.moves = best.moves;
    json.goals = withCount(json, best.moves, json.chargeThreshold, best.count).goals;
    fs.writeFileSync(file, JSON.stringify(json, null, 2) + '\n');
  }
}
