// Замер времени replay на 100 эталонных журналах (цель ТЗ 8.3: медиана ≤ 2 мс, 99-й процентиль ≤ 10 мс).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { replay, type LevelDef } from '@storm/engine';
import type { GoldenFile } from './make-golden';

export interface BenchResult {
  journals: number;
  samples: number;
  medianMs: number;
  p99Ms: number;
  maxMs: number;
  coldFirstMs: number;
}

export function benchReplay(golden: GoldenFile, journals = 100, rounds = 30): BenchResult {
  // Каждый второй журнал: и боты на уровнях игры, и длинные стендовые с бустерами.
  const entries = golden.entries.filter((_, i) => i % 2 === 0).slice(0, journals);
  const levels = new Map<number, LevelDef>(golden.levels.map((l) => [l.id, l]));
  const times: number[] = [];
  let coldFirstMs = 0;
  for (let round = 0; round < rounds; round++) {
    for (const e of entries) {
      // Каждый раз новый объект уровня, как на сервере: разбор уровня входит в замер.
      const def = JSON.parse(JSON.stringify(levels.get(e.levelId))) as LevelDef;
      const t0 = performance.now();
      const r = replay(def, e.seed, e.journal);
      const dt = performance.now() - t0;
      if (!r.ok || r.outcome.hash !== e.outcome.hash) throw new Error('итог не совпал с эталоном');
      if (round === 0 && times.length === 0) coldFirstMs = dt;
      times.push(dt);
    }
  }
  times.sort((a, b) => a - b);
  const at = (q: number): number => times[Math.min(times.length - 1, Math.floor(times.length * q))];
  return { journals: entries.length, samples: times.length, medianMs: at(0.5), p99Ms: at(0.99), maxMs: times[times.length - 1], coldFirstMs };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../engine/test/golden/journals.json');
  const golden = JSON.parse(fs.readFileSync(file, 'utf8')) as GoldenFile;
  const r = benchReplay(golden);
  console.log(`replay: журналов ${r.journals}, замеров ${r.samples}`);
  console.log(`  медиана ${r.medianMs.toFixed(3)} мс (цель ≤ 2), 99-й процентиль ${r.p99Ms.toFixed(3)} мс (цель ≤ 10), максимум ${r.maxMs.toFixed(3)} мс, самый первый вызов ${r.coldFirstMs.toFixed(3)} мс`);
  const ok = r.medianMs <= 2 && r.p99Ms <= 10;
  console.log(ok ? '  Цель 8.3 выполнена.' : '  Цель 8.3 НЕ выполнена.');
  if (!ok) process.exit(1);
}
