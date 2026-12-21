// Записывает 200 эталонных журналов с итогом в packages/engine/test/golden/journals.json.
// Менять эталон можно только отдельным осознанным изменением: npm run golden.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createLevel,
  isChip,
  movable,
  newJournal,
  outcomeOf,
  replay,
  stepQuiet,
  type Action,
  type AttemptOptions,
  type BonusName,
  type DischargeKind,
  type Journal,
  type LevelDef,
  type Outcome,
} from '@storm/engine';
import { LEVELS } from '@storm/shared';
import { BotRng, candidates, playLevel, runSeed, type BotKind } from './bots';
import { LAB_LEVELS } from './lab-levels';

export interface GoldenEntry {
  levelId: number;
  seed: number;
  by: string;
  journal: Journal;
  outcome: Outcome;
}

export interface GoldenFile {
  engineVersion: string;
  levels: LevelDef[];
  entries: GoldenEntry[];
}

/** Беспорядочный игрок: ходы, разряды, все бустеры и «+5 ходов» — чтобы эталон покрывал все правила. */
export function playChaos(def: LevelDef, seed: number): { journal: Journal; outcome: Outcome } {
  const rng = new BotRng(seed ^ 0x51ed270b);
  const kinds = def.dischargeKinds;
  const options: AttemptOptions = {
    dischargeKind: kinds[rng.next(kinds.length)] as DischargeKind,
    helpMoves: rng.next(6),
  };
  if (rng.next(3) === 0) {
    const names: BonusName[] = ['rocket', 'bomb', 'rainbow'];
    options.startBonuses = [names[rng.next(3)], names[rng.next(3)]].slice(0, 1 + rng.next(2));
  }
  let s = createLevel(def, seed, options);
  const journal = newJournal(s, 1 + rng.next(1000));
  if (options.startBonuses) journal.startBonuses = options.startBonuses;
  const n = s.level.n;
  while (journal.actions.length < 110) {
    let action: Action | null = null;
    if (s.status === 1) break;
    if (s.status === 2) {
      if (s.loseReason !== 1 || s.extraMovesUsed >= 4 || rng.next(10) < 3) break;
      action = s.undoUsed === 0 && s.prev !== null && rng.next(3) === 0 ? { t: 'undo' } : { t: 'extraMoves' };
    } else {
      const roll = rng.next(100);
      if (roll < 12) {
        const a = rng.next(n);
        action = { t: 'booster', kind: 'hammer', a };
      } else if (roll < 20) {
        const cells: number[] = [];
        for (let i = 0; i < n; i++) if (movable(s, i) && (isChip(s.piece[i]) || rng.next(2) === 0)) cells.push(i);
        if (cells.length >= 2) action = { t: 'booster', kind: 'glove', a: cells[rng.next(cells.length)], b: cells[rng.next(cells.length)] };
      } else if (roll < 24) {
        action = { t: 'booster', kind: 'shuffle' };
      } else if (roll < 30) {
        action = { t: 'undo' };
      }
      if (!action) {
        const acts = candidates(s);
        if (acts.length === 0) break;
        action = acts[rng.next(acts.length)];
      }
    }
    const next = stepQuiet(s, action);
    if (next === s) continue; // отклонённые действия в журнал не попадают
    journal.actions.push(action);
    s = next;
  }
  return { journal, outcome: outcomeOf(s) };
}

function build(): GoldenFile {
  const entries: GoldenEntry[] = [];
  const plan: BotKind[] = ['weak', 'weak', 'greedy', 'greedy', 'calc', 'strong'];
  for (const level of LEVELS) {
    plan.forEach((kind, k) => {
      const seed = runSeed(level.id, 1000 + k);
      const run = playLevel(level, seed, kind);
      entries.push({ levelId: level.id, seed, by: kind, journal: run.journal, outcome: outcomeOf(run.final) });
    });
  }
  for (const level of LAB_LEVELS) {
    for (let k = 0; k < 10; k++) {
      const seed = runSeed(level.id, k);
      const run = playChaos(level, seed);
      entries.push({ levelId: level.id, seed, by: 'chaos', ...run });
    }
  }
  const levels: LevelDef[] = [...LEVELS, ...LAB_LEVELS];
  for (const e of entries) {
    const def = levels.find((l) => l.id === e.levelId) as LevelDef;
    const r = replay(def, e.seed, e.journal);
    if (!r.ok || r.outcome.hash !== e.outcome.hash) throw new Error('журнал не повторяется: уровень ' + e.levelId);
  }
  return { engineVersion: entries[0].journal.engineVersion, levels, entries };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../engine/test/golden/journals.json');
  const golden = build();
  fs.writeFileSync(file, JSON.stringify(golden) + '\n');
  const won = golden.entries.filter((e) => e.outcome.status === 'won').length;
  console.log(`Эталон: ${golden.entries.length} журналов (побед ${won}), уровней ${golden.levels.length} → ${file}`);
}
