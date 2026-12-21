import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ENGINE_VERSION, replay, type Journal, type LevelDef, type Outcome } from '../src/index';

interface Golden {
  engineVersion: string;
  levels: LevelDef[];
  entries: { levelId: number; seed: number; by: string; journal: Journal; outcome: Outcome }[];
}
const golden = JSON.parse(fs.readFileSync(new URL('./golden/journals.json', import.meta.url), 'utf8')) as Golden;

describe('эталонные журналы', () => {
  it('в эталоне 200 журналов текущей версии движка', () => {
    expect(golden.entries.length).toBe(200);
    expect(golden.engineVersion).toBe(ENGINE_VERSION);
  });
  it('replay даёт записанный итог для каждого журнала', () => {
    for (const e of golden.entries) {
      const def = golden.levels.find((l) => l.id === e.levelId) as LevelDef;
      expect(replay(def, e.seed, e.journal), `уровень ${e.levelId}, зерно ${e.seed}, ${e.by}`).toEqual({ ok: true, outcome: e.outcome });
    }
  });
  it('эталон покрывает победы, проигрыши, разряды, бустеры и «+5 ходов»', () => {
    const o = golden.entries.map((e) => e.outcome);
    expect(o.some((x) => x.status === 'won')).toBe(true);
    expect(o.some((x) => x.status === 'lost')).toBe(true);
    expect(o.some((x) => x.discharges > 0)).toBe(true);
    expect(o.some((x) => x.hammersUsed > 0 && x.glovesUsed > 0)).toBe(true);
    expect(o.some((x) => x.shuffleBoostersUsed > 0)).toBe(true);
    expect(o.some((x) => x.extraMovesUsed > 0)).toBe(true);
    expect(o.some((x) => x.undoUsed > 0)).toBe(true);
    expect(golden.entries.every((e) => e.journal.actions.length <= 120)).toBe(true);
  });
});
