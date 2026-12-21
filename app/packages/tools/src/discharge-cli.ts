// npm run discharge:check                      — все уровни, отчёт в reports/discharge.md
// npm run discharge:check -- --level 12 --runs 400 [--threshold 30]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { LEVELS } from '@storm/shared';
import { dischargeCheck, type DischargeResult } from './discharge';

const args = process.argv.slice(2);
const arg = (name: string): string | undefined => {
  const i = args.indexOf('--' + name);
  return i >= 0 ? args[i + 1] : undefined;
};
const runs = Number(arg('runs') ?? 400);
const json = args.includes('--json');
const ids = arg('level') ? (arg('level') as string).split(',').map(Number) : LEVELS.map((l) => l.id);
const forced = arg('threshold') ? Number(arg('threshold')) : null;
const self = fileURLToPath(import.meta.url);
const f = (v: number): string => v.toFixed(1);

function runChild(levelIds: number[]): Promise<DischargeResult[]> {
  return new Promise((resolve, reject) => {
    const extra = forced !== null ? ['--threshold', String(forced)] : [];
    const child = spawn(process.execPath, ['--import', 'tsx', self, '--level', levelIds.join(','), '--runs', String(runs), '--json', ...extra], { stdio: ['ignore', 'pipe', 'inherit'] });
    let out = '';
    child.stdout.on('data', (d: Buffer) => (out += d.toString()));
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve(JSON.parse(out) as DischargeResult[]) : reject(new Error('child exit ' + code))));
  });
}

function report(results: DischargeResult[]): string {
  const lines: string[] = ['# Разряд: с разрядом и без него (ТЗ 3.3)', ''];
  lines.push(`Прохождений на бота: ${runs}, одни и те же зёрна (парное сравнение). «Побед» — жадный / расчётливый / сильный, %. Прибавка — среднее по трём ботам, в скобках интервал 95%. Ходы до победы — жадный бот при запасе в 40 ходов.`);
  lines.push('');
  lines.push('Критерий: уровни 1–10 — разряд сокращает число ходов до победы не меньше чем на 8%; уровни 11+ — поднимает долю побед на 3–8 пунктов.');
  lines.push('');
  lines.push('| Ур. | Класс | Порог | Побед с разрядом | Побед без разряда | Прибавка, п. | Ходов с / без | Сокращение ходов | Критерий | Итог |');
  lines.push('|---|---|---|---|---|---|---|---|---|---|');
  for (const r of results) {
    const rates = (x: Record<string, number>): string => `${f(x.greedy)} / ${f(x.calc)} / ${f(x.strong)}`;
    lines.push(`| ${r.id} | ${r.cls} | ${r.threshold} | ${rates(r.withRate)} | ${rates(r.withoutRate)} | ${f(r.uplift)} [${f(r.upliftLow)}; ${f(r.upliftHigh)}] | ${f(r.movesWith)} / ${f(r.movesWithout)} | ${f(r.movesCut)}% | ${r.rule} | ${r.ok ? '✓' : '✗'} |`);
  }
  lines.push('');
  const classes = [...new Set(results.map((r) => r.cls))].sort();
  lines.push('| Класс (цель × поле) | Уровни | Средняя прибавка побед на уровнях 11+, п. | Среднее сокращение ходов |');
  lines.push('|---|---|---|---|');
  for (const cls of classes) {
    const all = results.filter((r) => r.cls === cls);
    const ramp = all.filter((r) => r.band !== 'tutorial');
    const mean = (xs: number[]): string => (xs.length ? f(xs.reduce((a, b) => a + b, 0) / xs.length) : '—');
    lines.push(`| ${cls} | ${all.map((r) => r.id).join(', ')} | ${mean(ramp.map((r) => r.uplift))} | ${mean(all.map((r) => r.movesCut))}% |`);
  }
  lines.push('');
  const bad = results.filter((r) => !r.ok);
  lines.push(`Критерий выполнен на ${results.length - bad.length} из ${results.length} уровней.${bad.length ? ' Не выполнен: ' + bad.map((r) => r.id).join(', ') + '.' : ''}`);
  lines.push('');
  return lines.join('\n');
}

async function main(): Promise<void> {
  let results: DischargeResult[];
  if (json || ids.length === 1) {
    results = ids.map((id) => {
      const level = LEVELS.find((l) => l.id === id);
      if (!level) throw new Error('нет уровня ' + id);
      return dischargeCheck(level, runs, forced !== null && id > 2 ? forced : level.chargeThreshold);
    });
  } else {
    const jobs = Math.max(1, Math.min(os.cpus().length, ids.length));
    const chunks: number[][] = Array.from({ length: jobs }, () => []);
    ids.forEach((id, i) => chunks[i % jobs].push(id));
    results = (await Promise.all(chunks.map(runChild))).flat().sort((a, b) => a.id - b.id);
  }
  if (json) {
    process.stdout.write(JSON.stringify(results));
    return;
  }
  const text = report(results);
  console.log(text);
  if (ids.length === LEVELS.length && forced === null) {
    fs.mkdirSync('reports', { recursive: true });
    fs.writeFileSync('reports/discharge.md', text);
    console.log('Отчёт записан: reports/discharge.md');
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
