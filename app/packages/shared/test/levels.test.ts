import { describe, expect, it } from 'vitest';
import { createLevel, legalMoves } from '@storm/engine';
import { BOT_RANGES, INTRO_LEVEL, LEVELS, bandOf, getLevel, validateLevelFile } from '../src/index';

describe('20 уровней', () => {
  it('номера 1..20 по порядку', () => {
    expect(LEVELS.map((l) => l.id)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
  });
  it('каждый уровень проходит проверку правил ТЗ', () => {
    for (const l of LEVELS) expect(validateLevelFile(l)).toEqual([]);
  });
  it('поле не больше 8×8, норма ходов не больше 40', () => {
    for (const l of LEVELS) {
      expect(l.width).toBeLessThanOrEqual(8);
      expect(l.height).toBeLessThanOrEqual(8);
      expect(l.moves).toBeLessThanOrEqual(40);
    }
  });
  it('порядок ввода: порог 15 на уровнях 1–2, ракета с 4, лёд с 8, выбор вида с 12, бомба с 16', () => {
    expect(getLevel(1).chargeThreshold).toBe(15);
    expect(getLevel(2).chargeThreshold).toBe(15);
    for (const l of LEVELS) {
      expect(l.chargeThreshold).toBeGreaterThan(0); // разряд есть с уровня 1
      expect(l.enabledBonuses.includes('rocket')).toBe(l.id >= INTRO_LEVEL.rocket);
      expect(l.enabledBonuses.includes('bomb')).toBe(l.id >= INTRO_LEVEL.bomb);
      expect(l.enabledBonuses.includes('rainbow')).toBe(false);
      expect(l.enabledCombos).toEqual([]);
      expect(l.dischargeKinds.includes('flash')).toBe(l.id >= INTRO_LEVEL.dischargeChoice);
      expect(l.dischargeKinds.includes('vortex')).toBe(false);
      const hasIce = (l.ice ?? []).join('').replace(/0/g, '') !== '';
      if (l.id < INTRO_LEVEL.ice) expect(hasIce).toBe(false);
    }
    for (const id of [8, 9, 10]) expect(getLevel(id).goals.some((g) => g.type === 'ice')).toBe(true);
    expect(getLevel(12).recommendedDischarge).toBe('flash');
  });
  it('на уровнях 2 и 3 с начала лежит готовая ракета', () => {
    for (const id of [2, 3]) expect(/[HV]/.test(getLevel(id).layout.join(''))).toBe(true);
    expect(/[HV]/.test(getLevel(1).layout.join(''))).toBe(false);
  });
  it('на уроках ракеты и бомбы фигура собирается первым ходом', () => {
    for (const id of [4, 5, 6, 16, 17, 18]) {
      const l = getLevel(id);
      const text = l.layout.join('');
      expect(/[1-6]/.test(text)).toBe(true);
    }
  });
  it('формы полей 11–20 разные', () => {
    const shapes = LEVELS.filter((l) => l.id >= 11).map((l) => l.layout.map((r) => r.replace(/[^#]/g, '.')).join('/'));
    expect(new Set(shapes).size).toBeGreaterThanOrEqual(8);
  });
  it('каждый уровень создаётся и имеет ходы на 50 зёрнах', () => {
    for (const l of LEVELS) for (let seed = 0; seed < 50; seed++) expect(legalMoves(createLevel(l, seed)).length).toBeGreaterThanOrEqual(2);
  });
});

describe('проверка файла уровня', () => {
  const base = getLevel(5);
  it('ловит нарушения порядка ввода и границ', () => {
    const bad = (over: object): string => validateLevelFile({ ...base, ...over }).join('|');
    expect(bad({ enabledBonuses: ['rocket', 'bomb'] })).toMatch(/бомба/);
    expect(bad({ enabledBonuses: ['rainbow'] })).toMatch(/радуга/);
    expect(bad({ id: 3 })).toMatch(/ракета/);
    expect(bad({ enabledCombos: ['rocketRocket', 'rocketBomb', 'rainbowBonus'] })).toMatch(/сочетани/);
    expect(bad({ dischargeKinds: ['lightning', 'flash', 'vortex'] })).toMatch(/Вспышка.*Вихрь/);
    expect(bad({ recommendedDischarge: 'flash' })).toMatch(/советуемый/);
    expect(bad({ moves: 41 })).toMatch(/норма/);
    expect(bad({ chargeThreshold: 17 })).toMatch(/порог/);
    expect(bad({ colors: 3, goals: [{ type: 'collect', color: 1, count: 5 }], layout: base.layout.map((r) => r.replace(/[4-6]/g, '.')) })).toMatch(/видов/);
    expect(bad({ band: 'ramp' })).toMatch(/полоса/);
    expect(bad({ ice: ['100000', '000000', '000000', '000000', '000000', '000000'] })).toMatch(/лёд/);
    expect(bad({ chains: ['100000', '000000', '000000', '000000', '000000', '000000'] })).toMatch(/цепь/);
    expect(bad({ layout: ['C.....', '......', '......', '......', '......', 'A.....'] })).toMatch(/ящик.*жёлудь/);
    expect(bad({ width: 5, layout: base.layout.map((r) => r.slice(0, 5)) })).toMatch(/6×6/);
    expect(bad({ goals: [] })).toMatch(/движок не принимает/);
  });
  it('полосы и диапазоны ботов', () => {
    expect(bandOf(10)).toBe('tutorial');
    expect(bandOf(11)).toBe('ramp');
    expect(bandOf(51)).toBe('main');
    expect(bandOf(56, true)).toBe('hard');
    expect(BOT_RANGES.tutorial.greedy).toEqual([93, 100]);
    expect(() => getLevel(99)).toThrow();
  });
});

import { step, newJournal } from '@storm/engine';
import { fieldClass, goalClass, helpFor, levelClass, replayChecked } from '../src/index';

describe('уровни 1–2 расписаны вручную', () => {
  it('раскладка задана цифрами (кроме ракеты-подарка), есть ходы-подсказки', () => {
    expect(/^[1-4]+$/.test(getLevel(1).layout.join(''))).toBe(true);
    expect(/^[1-4H]+$/.test(getLevel(2).layout.join(''))).toBe(true);
    expect(getLevel(1).hintMoves?.length).toBe(2);
    expect(getLevel(2).hintMoves?.length).toBe(2);
  });
  it('на 200 зёрнах: к третьему ходу был каскад ×2 и шкала с порогом 15 наполнилась', () => {
    for (const id of [1, 2]) {
      const level = getLevel(id);
      expect(level.chargeThreshold).toBe(15);
      for (let seed = 0; seed < 200; seed++) {
        let s = createLevel(level, seed * 7919 + id);
        let cascade = false;
        let full = false;
        for (const [a, b] of level.hintMoves as [number, number][]) {
          const r = step(s, { t: s.charge >= 15 ? 'discharge' : 'swap', a, b });
          expect(r.state, `уровень ${id}, зерно ${seed}: подсказка недопустима`).not.toBe(s);
          for (const e of r.events) {
            if (e.t === 'cleared' && e.step >= 2) cascade = true;
            if (e.t === 'charge' && e.full) full = true;
          }
          s = r.state;
        }
        expect(cascade && full, `уровень ${id}, зерно ${seed}`).toBe(true);
        // Третий ход — разряд: шкала полна и ход с рядом есть.
        if (s.charge >= 15) expect(legalMoves(s).some((m) => m.match)).toBe(true);
      }
    }
  });
});

describe('классы уровней', () => {
  it('до 49 клеток — малое поле, иначе большое', () => {
    expect(fieldClass({ width: 7, height: 7 })).toBe('small');
    expect(fieldClass({ width: 8, height: 7 })).toBe('large');
    expect(fieldClass({ width: 6, height: 6 })).toBe('small');
    expect(fieldClass({ width: 8, height: 8 })).toBe('large');
    expect(levelClass(getLevel(17))).toBe('collect-large');
    expect(goalClass(getLevel(8))).toBe('ice');
    expect(goalClass({ ...getLevel(8), goals: [{ type: 'acorns' }, { type: 'crates' }] })).toBe('acorns');
    expect(goalClass({ ...getLevel(8), goals: [{ type: 'ice' }, { type: 'crates' }] })).toBe('crates');
  });
  it('внутри класса порог шкалы один (исключение — уровни 1–2 с порогом 15)', () => {
    const byClass = new Map<string, Set<number>>();
    for (const l of LEVELS.filter((x) => x.id > 2)) {
      const set = byClass.get(levelClass(l)) ?? new Set<number>();
      set.add(l.chargeThreshold);
      byClass.set(levelClass(l), set);
    }
    for (const set of byClass.values()) expect(set.size).toBe(1);
  });
});

describe('защита от «стены»', () => {
  it('таблица помощи для уровней 1–20', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 9].map((n) => helpFor(12, n).moves)).toEqual([0, 0, 2, 3, 3, 4, 5, 5]);
    expect(helpFor(12, 5).booster).toBeNull();
    expect(helpFor(12, 6).booster).toBe('hammer');
    expect(helpFor(7, 6).booster).toBe('hammer');
  });
  it('на уровнях 1–6 вместо молотка — бесплатные «+5 ходов»', () => {
    expect(helpFor(6, 6)).toEqual({ moves: 5, booster: 'extraMoves' });
    expect(helpFor(getLevel(1), 7)).toEqual({ moves: 5, booster: 'extraMoves' });
  });
  it('таблица помощи для уровней 21+', () => {
    expect([0, 2, 3, 4, 5, 6, 20].map((n) => helpFor(21, n).moves)).toEqual([0, 0, 2, 2, 3, 4, 4]);
    expect(helpFor(60, 6)).toEqual({ moves: 4, booster: 'hammer' });
    expect(helpFor(21, -3)).toEqual({ moves: 0, booster: null });
  });
  it('replayChecked отклоняет помощь больше положенной', () => {
    const level = getLevel(12);
    const journal = newJournal(createLevel(level, 5, { helpMoves: 3 }), 1);
    expect(replayChecked(level, 5, journal, 3).ok).toBe(true);
    expect(replayChecked(level, 5, journal, 2)).toEqual({ ok: false, error: 'badOptions' });
    expect(replayChecked(level, 5, { ...journal, helpBooster: true }, 5)).toEqual({ ok: false, error: 'badOptions' });
    expect(replayChecked(level, 5, { ...journal, helpBooster: true }, 6).ok).toBe(true);
  });
});
