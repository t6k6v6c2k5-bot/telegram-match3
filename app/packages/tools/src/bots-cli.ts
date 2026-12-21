// npm run bots -- --level N --runs 400     — один уровень
// npm run bots:all                         — все уровни, отчёт в reports/bots.md
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ENGINE_VERSION } from '@storm/engine';
import { BOT_RANGES, LEVELS } from '@storm/shared';
import { BOT_KINDS, BOT_TITLES } from './bots';
import { checkLevel, type LevelCheck } from './check';
import { pct } from './stats';

const args = process.argv.slice(2);
function arg(name: string): string | undefined {
  const i = args.indexOf('--' + name);
  return i >= 0 ? args[i + 1] : undefined;
}

const runs = Number(arg('runs') ?? 400);
const all = args.includes('--all');
const json = args.includes('--json');
const ids = all ? LEVELS.map((l) => l.id) : (arg('level') ?? '1').split(',').map(Number);
const reportPath = arg('report');
const self = fileURLToPath(import.meta.url);

function cell(c: LevelCheck, kind: (typeof BOT_KINDS)[number]): string {
  const b = c.bots[kind];
  const mark = kind === 'calc' ? (c.calcNotBelowGreedy ? '✓' : '✗') : b.inRange ? '✓' : '✗';
  return `${pct(b.rate)}% [${pct(b.low)}–${pct(b.high)}] ${mark}`;
}

function printLevel(c: LevelCheck): void {
  const r = BOT_RANGES[c.band as keyof typeof BOT_RANGES];
  console.log(`Уровень ${c.id} (${c.band}), ходов ${c.moves}, цель: ${c.goals}; прохождений ${c.bots.weak.runs}`);
  for (const kind of BOT_KINDS) {
    const range = kind === 'weak' ? r.weak : kind === 'greedy' ? r.greedy : kind === 'strong' ? r.strong : null;
    const want = range ? `${range[0]}–${range[1]}%` : 'не ниже жадного';
    console.log(`  ${BOT_TITLES[kind].padEnd(12)} ${cell(c, kind).padEnd(28)} нужно ${want}; ходов до победы ${c.bots[kind].avgMovesOnWin.toFixed(1)}`);
  }
  console.log(`  Сильный − слабый: ${pct(c.skillGap)} п. (нужно ≥ ${r.skillGap}) ${c.skillGapOk ? '✓' : '✗'}; группы зёрен сильного: ${c.strongGroups.map((v) => v.toFixed(0)).join(' ')} ${c.groupsOk ? '✓' : '✗'}`);
  console.log(`  Итог: ${c.accepted ? 'ПРИНЯТ' : 'НЕ ПРИНЯТ — ' + c.problems.join('; ')}`);
}

function runChild(levelIds: number[]): Promise<LevelCheck[]> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--import', 'tsx', self, '--level', levelIds.join(','), '--runs', String(runs), '--json'], {
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    let out = '';
    child.stdout.on('data', (d: Buffer) => (out += d.toString()));
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve(JSON.parse(out) as LevelCheck[]) : reject(new Error('child exit ' + code))));
  });
}

function report(checks: LevelCheck[]): string {
  const lines: string[] = [];
  lines.push('# Боты по уровням');
  lines.push('');
  lines.push(`Прохождений каждого бота на уровень: ${runs}. В скобках — интервал Уилсона 95%. ✓ — интервал целиком внутри диапазона полосы, расширенного на 2 пункта (ТЗ 5.7); для расчётливого — «не ниже жадного» (с допуском 2 пункта).`);
  lines.push('');
  lines.push('«Урок» — доля прохождений жадного бота, где новый бонус или препятствие встретились в первые 3 хода (нужно ≥ 90%).');
  lines.push('');
  lines.push('Диапазоны: уровни 1–10 — слабый 40–70%, жадный 93–100%, сильный 95–100%, разница сильный − слабый ≥ 15 п.; уровни 11–50 — слабый 25–50%, жадный 84–97%, сильный 90–100%, разница ≥ 30 п.');
  lines.push('');
  lines.push('| Ур. | Ходов | Цель | Слабый | Жадный | Расчётливый | Сильный | Разница | Группы зёрен | Урок | Итог |');
  lines.push('|---|---|---|---|---|---|---|---|---|---|---|');
  for (const c of checks) {
    const groups = c.strongGroups.length ? `${Math.min(...c.strongGroups).toFixed(0)}–${Math.max(...c.strongGroups).toFixed(0)}% ${c.groupsOk ? '✓' : '✗'}` : '—';
    lines.push(`| ${c.id} | ${c.moves} | ${c.goals} | ${cell(c, 'weak')} | ${cell(c, 'greedy')} | ${cell(c, 'calc')} | ${cell(c, 'strong')} | ${pct(c.skillGap)} ${c.skillGapOk ? '✓' : '✗'} | ${groups} | ${c.lesson === null ? '—' : pct(c.lesson) + '% ' + (c.lesson >= 90 ? '✓' : '✗')} | ${c.accepted ? 'принят' : 'не принят'} |`);
  }
  lines.push('');
  const bad = checks.filter((c) => !c.accepted);
  lines.push(`Принято уровней: ${checks.length - bad.length} из ${checks.length}.`);
  for (const c of bad) lines.push(`- Уровень ${c.id}: ${c.problems.join('; ')}.`);
  lines.push('');
  return lines.join('\n');
}

async function main(): Promise<void> {
  let checks: LevelCheck[];
  if (json || ids.length === 1) {
    checks = ids.map((id) => {
      const level = LEVELS.find((l) => l.id === id);
      if (!level) throw new Error('нет уровня ' + id);
      return checkLevel(level, runs);
    });
  } else {
    const jobs = Math.max(1, Math.min(Number(arg('jobs') ?? os.cpus().length), ids.length));
    const chunks: number[][] = Array.from({ length: jobs }, () => []);
    ids.forEach((id, i) => chunks[i % jobs].push(id));
    checks = (await Promise.all(chunks.map(runChild))).flat().sort((a, b) => a.id - b.id);
  }
  if (json) {
    process.stdout.write(JSON.stringify(checks));
    return;
  }
  for (const c of checks) printLevel(c);
  const text = report(checks);
  if (ids.length > 1) console.log('\n' + text);
  if (reportPath) {
    fs.mkdirSync(path.dirname(path.resolve(reportPath)), { recursive: true });
    fs.writeFileSync(reportPath, text);
    if (all) {
      const summary = { engineVersion: ENGINE_VERSION, runs, levels: checks.map((c) => ({ id: c.id, fingerprint: c.fingerprint, accepted: c.accepted })) };
      fs.writeFileSync(reportPath.replace(/\.md$/, '.json'), JSON.stringify(summary, null, 2) + '\n');
    }
    console.log('Отчёт записан: ' + reportPath);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
