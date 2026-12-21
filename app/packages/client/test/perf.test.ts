import { describe, expect, it } from 'vitest';
import { nextGfxMode, sampleCounts, startGfxMode } from '../src/core/perf';
import { SHAKE, cascadeShake, shakeAmplitude, shakeInMode, shakeOffset, strongestOffset } from '../src/core/shake';
import { budgetFor, chipParticles, grantParticles, PARTICLES } from '../src/core/budget';
import { cascadeNote } from '../src/core/notes';

describe('переключение графики (ТЗ 8.6)', () => {
  it('60 кадров по 15 мс: одна смена частоты, лёгкая графика не включена', () => {
    const m = nextGfxMode(new Array(60).fill(15), startGfxMode());
    expect(m).toEqual({ fps: 30, light: false, fpsSwitches: 1, lightSwitches: 0 });
  });

  it('60 кадров по 40 мс: смена частоты и лёгкая графика сразу', () => {
    const m = nextGfxMode(new Array(60).fill(40), startGfxMode());
    expect(m).toEqual({ fps: 30, light: true, fpsSwitches: 1, lightSwitches: 1 });
  });

  it('600 кадров, время дрожит между 13 и 15 мс: не больше одной смены частоты', () => {
    const frames = Array.from({ length: 600 }, (_, i) => (i % 2 === 0 ? 13 : 15));
    let mode = startGfxMode();
    for (let i = 0; i < 600; i += 60) mode = nextGfxMode(frames.slice(i, i + 60), mode);
    expect(mode.fpsSwitches).toBeLessThanOrEqual(1);
    expect(mode.lightSwitches).toBe(0);
    expect(nextGfxMode(frames, startGfxMode()).fpsSwitches).toBeLessThanOrEqual(1);
  });

  it('ровные 30 к/с сами лёгкую графику не включают; обратных переходов нет', () => {
    let mode = nextGfxMode(new Array(60).fill(15), startGfxMode());
    mode = nextGfxMode(new Array(60).fill(20), mode);
    expect(mode.light).toBe(false);
    mode = nextGfxMode(new Array(60).fill(40), mode);
    expect(mode.light).toBe(true);
    const after = nextGfxMode(new Array(600).fill(5), mode);
    expect(after).toEqual(mode);
    expect(after.fpsSwitches).toBe(1);
    expect(after.lightSwitches).toBe(1);
  });

  it('второй вход — интервалы между кадрами: медиана больше 25 мс переводит на 30 к/с при быстром скрипте', () => {
    const fast = new Array(60).fill(4);
    expect(nextGfxMode(fast, startGfxMode(), new Array(60).fill(16.7))).toEqual(startGfxMode());
    expect(nextGfxMode(fast, startGfxMode(), new Array(60).fill(25))).toEqual(startGfxMode());
    expect(nextGfxMode(fast, startGfxMode(), new Array(60).fill(30))).toEqual({ fps: 30, light: false, fpsSwitches: 1, lightSwitches: 0 });
    // На ровных 30 к/с интервал 33 мс — это норма, лёгкая графика не включается.
    const at30 = nextGfxMode(fast, startGfxMode(), new Array(60).fill(30));
    expect(nextGfxMode(fast, at30, new Array(60).fill(33.4)).light).toBe(false);
    // Интервалы по 70 мс: не держатся и 30 к/с — оба шага сразу.
    expect(nextGfxMode(fast, startGfxMode(), new Array(60).fill(70))).toEqual({ fps: 30, light: true, fpsSwitches: 1, lightSwitches: 1 });
    expect(nextGfxMode(fast, at30, new Array(60).fill(70)).light).toBe(true);
    // Интервалы дрожат вокруг порога — не больше одной смены частоты.
    const jitter = Array.from({ length: 600 }, (_, i) => (i % 2 === 0 ? 24 : 26));
    expect(nextGfxMode(new Array(600).fill(4), startGfxMode(), jitter).fpsSwitches).toBeLessThanOrEqual(1);
  });

  it('первые 2 с уровня и 1 с после возврата из фона в замер не идут', () => {
    expect(sampleCounts(1999, 5000)).toBe(false);
    expect(sampleCounts(2000, 999)).toBe(false);
    expect(sampleCounts(2000, 1000)).toBe(true);
  });

  it('быстрые кадры и неполное окно ничего не меняют', () => {
    expect(nextGfxMode(new Array(60).fill(8), startGfxMode())).toEqual(startGfxMode());
    expect(nextGfxMode(new Array(59).fill(40), startGfxMode())).toEqual(startGfxMode());
  });
});

describe('тряска — единая таблица (ТЗ 7.7)', () => {
  it('амплитуды и длительности', () => {
    expect(SHAKE.rocket).toEqual({ amp: 4, dur: 160 });
    expect(SHAKE.rainbow).toEqual({ amp: 6, dur: 200 });
    expect(SHAKE.bomb).toEqual({ amp: 8, dur: 240 });
    expect(SHAKE.rocketRocket).toEqual({ amp: 9, dur: 260 });
    expect(SHAKE.rocketBomb).toEqual({ amp: 10, dur: 280 });
    expect(SHAKE.bombBomb).toEqual({ amp: 12, dur: 320 });
    expect(SHAKE.rainbowBonus).toEqual({ amp: 12, dur: 320 });
    expect(SHAKE.discharge).toEqual({ amp: 14, dur: 360 });
    expect([1, 2, 3, 4, 7].map((s) => cascadeShake(s)?.amp ?? 0)).toEqual([0, 1, 2, 3, 3]);
  });

  it('затухание вдвое каждые 60 мс, к концу длительности сдвиг равен нулю', () => {
    const s = SHAKE.discharge;
    expect(shakeAmplitude(s, 0)).toBe(14);
    expect(shakeAmplitude(s, 60)).toBeCloseTo(7, 5);
    expect(shakeAmplitude(s, 120)).toBeCloseTo(3.5, 5);
    expect(shakeAmplitude(s, 360)).toBe(0);
    expect(shakeOffset(s, 400)).toEqual({ x: 0, y: 0 });
    for (let t = 0; t < 360; t++) expect(Math.hypot(shakeOffset(s, t).x, shakeOffset(s, t).y)).toBeLessThanOrEqual(14 * 1.12 + 1e-9);
  });

  it('направление меняется каждые 33 мс', () => {
    const s = SHAKE.bomb;
    expect(Math.sign(shakeOffset(s, 10).x)).toBe(1);
    expect(Math.sign(shakeOffset(s, 40).x)).toBe(-1);
    expect(Math.sign(shakeOffset(s, 70).x)).toBe(1);
  });

  it('тряски не складываются: действует самая сильная', () => {
    const now = 1000;
    const o = strongestOffset(
      [
        { spec: SHAKE.cascade2, start: now },
        { spec: SHAKE.discharge, start: now },
      ],
      now + 5,
    );
    expect(o).toEqual(shakeOffset(SHAKE.discharge, 5));
  });

  it('режимы: «меньше движения» — нет, лёгкая графика — до 4 px', () => {
    expect(shakeInMode(SHAKE.discharge, 'reduced')).toBeNull();
    expect(shakeInMode(SHAKE.discharge, 'light')).toEqual({ amp: 4, dur: 360 });
    expect(shakeInMode(SHAKE.cascade3, 'light')).toEqual(SHAKE.cascade3);
  });
});

describe('частицы (ТЗ 7.7)', () => {
  const none = { discharge: 0, bonus: 0, cascade: 0 };

  it('числа таблицы', () => {
    expect(PARTICLES.rocket).toBe(30);
    expect(PARTICLES.bomb).toBe(40);
    expect(PARTICLES.lightning).toBe(60);
    expect(PARTICLES.salute).toBe(120);
    expect([1, 2, 3, 4, 5, 8].map(chipParticles)).toEqual([6, 7, 8, 10, 11, 11]);
  });

  it('потолок 150, каскаду всегда остаётся не меньше 30', () => {
    const b = budgetFor('normal');
    const d = grantParticles('discharge', 60, none, b);
    expect(d).toBe(60);
    const bonus = grantParticles('bonus', 90, { ...none, discharge: d }, b);
    expect(bonus).toBe(60);
    const live = { discharge: d, bonus, cascade: 0 };
    let cascade = 0;
    for (let i = 0; i < 20; i++) cascade += grantParticles('cascade', 11, { ...live, cascade }, b);
    expect(cascade).toBe(30);
    expect(d + bonus + cascade).toBe(150);
  });

  it('лёгкая графика — 60 и 12, «меньше движения» — 20 и 4, числа уменьшаются в той же пропорции', () => {
    expect(budgetFor('light')).toEqual({ cap: 60, reserve: 12 });
    expect(budgetFor('reduced')).toEqual({ cap: 20, reserve: 4 });
    expect(grantParticles('discharge', 60, none, budgetFor('light'))).toBe(24);
    expect(grantParticles('discharge', 60, none, budgetFor('reduced'))).toBe(8);
    expect(grantParticles('bonus', 120, none, budgetFor('reduced'))).toBe(16);
  });
});

describe('звук каскада', () => {
  it('лестница пентатоники растёт до октавы', () => {
    const notes = [1, 2, 3, 4, 5, 6, 9].map(cascadeNote);
    for (let i = 1; i < 6; i++) expect(notes[i]).toBeGreaterThan(notes[i - 1]);
    expect(notes[5] / notes[0]).toBeCloseTo(2, 2);
    expect(notes[6]).toBe(notes[5]);
  });
});
