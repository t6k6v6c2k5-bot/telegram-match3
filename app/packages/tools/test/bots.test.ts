import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createLevel, replay, stepQuiet } from '@storm/engine';
import { LEVELS, getLevel } from '@storm/shared';
import { BOT_KINDS, BotRng, LAB_LEVELS, benchReplay, candidates, checkLevel, chooseAction, pickDischarge, playChaos, playLevel, runSeed, wilson, type GoldenFile } from '../src/index';

describe('боты', () => {
  it('каждый бот делает только допустимые действия, журнал повторяется', () => {
    for (const kind of BOT_KINDS) {
      for (const id of [1, 9, 16]) {
        const level = getLevel(id);
        const seed = runSeed(id, 3);
        const run = playLevel(level, seed, kind);
        const r = replay(level, seed, run.journal);
        expect(r.ok).toBe(true);
        if (r.ok) expect(r.outcome.status === 'won').toBe(run.won);
      }
    }
  });
  it('все кандидаты допустимы', () => {
    for (const level of LEVELS.slice(0, 6)) {
      const s = createLevel(level, 11);
      for (const a of candidates(s)) expect(stepQuiet(s, a)).not.toBe(s);
      expect(chooseAction(s, 'greedy', new BotRng(1))).not.toBeNull();
    }
  });
  it('жадный выигрывает чаще слабого', () => {
    const level = getLevel(1);
    const c = checkLevel(level, 60, ['weak', 'greedy']);
    expect(c.bots.greedy.wins).toBeGreaterThan(c.bots.weak.wins);
  });
  it('выбор вида разряда: «Вспышка» для сбора фишек с уровня 12', () => {
    expect(pickDischarge(getLevel(12))).toBe('flash');
    expect(pickDischarge(getLevel(5))).toBe('lightning');
    expect(pickDischarge(getLevel(13))).toBe('lightning');
  });
  it('интервал Уилсона', () => {
    const [lo, hi] = wilson(200, 400);
    expect(lo).toBeCloseTo(45.1, 0);
    expect(hi).toBeCloseTo(54.9, 0);
    expect(wilson(0, 0)).toEqual([0, 100]);
    expect(wilson(400, 400)[1]).toBe(100);
  });
  it('беспорядочный игрок на стендовых уровнях даёт повторяемый журнал', () => {
    for (const level of LAB_LEVELS) {
      const run = playChaos(level, 77);
      expect(replay(level, 77, run.journal)).toEqual({ ok: true, outcome: run.outcome });
    }
  });
});

describe('замер replay', () => {
  it('медиана ≤ 2 мс, 99-й процентиль ≤ 10 мс (цель ТЗ 8.3)', () => {
    const golden = JSON.parse(fs.readFileSync(new URL('../../engine/test/golden/journals.json', import.meta.url), 'utf8')) as GoldenFile;
    const r = benchReplay(golden, 100, 10);
    console.log(`replay: медиана ${r.medianMs.toFixed(3)} мс, 99-й процентиль ${r.p99Ms.toFixed(3)} мс (${r.samples} замеров)`);
    expect(r.journals).toBe(100);
    expect(r.medianMs).toBeLessThanOrEqual(2);
    expect(r.p99Ms).toBeLessThanOrEqual(10);
  });
});
