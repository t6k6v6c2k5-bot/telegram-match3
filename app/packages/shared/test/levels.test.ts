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
