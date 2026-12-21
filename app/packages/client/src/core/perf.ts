// Переключение частоты кадров и «лёгкой графики» — чистая функция (ТЗ 8.6).

export interface GfxMode {
  /** Цель частоты кадров. */
  fps: 60 | 30;
  /** Лёгкая графика (идёт на 30 к/с). */
  light: boolean;
  /** Сколько раз за уровень сменили частоту (60 → 30). */
  fpsSwitches: number;
  /** Сколько раз за уровень включили лёгкую графику. */
  lightSwitches: number;
}

export const WINDOW = 60;
export const SLOW_MEDIAN_MS = 14;
export const FRAME_30_MS = 33;
/** Второй вход: медиана интервала между кадрами больше 25 мс — 60 к/с не держатся. */
export const SLOW_INTERVAL_MS = 25;
/** Интервал, при котором не держатся и ровные 30 к/с (полтора кадра). */
export const MISSED_30_MS = 50;
/** Первые 2 с уровня и 1 с после возврата из фона в замер не идут. */
export const WARMUP_MS = 2000;
export const RESUME_MS = 1000;

export function sampleCounts(sinceLevelStartMs: number, sinceResumeMs: number): boolean {
  return sinceLevelStartMs >= WARMUP_MS && sinceResumeMs >= RESUME_MS;
}

export function startGfxMode(): GfxMode {
  return { fps: 60, light: false, fpsSwitches: 0, lightSwitches: 0 };
}

function median(values: readonly number[]): number {
  const sorted = Array.from(values).sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function stepWindow(frames: readonly number[], intervals: readonly number[], mode: GfxMode): GfxMode {
  if (mode.light) return mode;
  let late = 0;
  for (const ms of frames) if (ms > FRAME_30_MS) late++;
  let missed = 0;
  for (const ms of intervals) if (ms > MISSED_30_MS) missed++;
  const overHalfLate = late * 2 > frames.length || (intervals.length > 0 && missed * 2 > intervals.length);
  if (mode.fps === 60) {
    const slow = median(frames) > SLOW_MEDIAN_MS || (intervals.length > 0 && median(intervals) > SLOW_INTERVAL_MS);
    if (!slow) return mode;
    const next: GfxMode = { ...mode, fps: 30, fpsSwitches: mode.fpsSwitches + 1 };
    // Если то же окно не укладывается и в 30 к/с — оба шага сразу.
    if (overHalfLate) {
      next.light = true;
      next.lightSwitches = mode.lightSwitches + 1;
    }
    return next;
  }
  if (overHalfLate) return { ...mode, light: true, lightSwitches: mode.lightSwitches + 1 };
  return mode;
}

/**
 * На входе ряд времён работы кадра (мс), текущий режим и — вторым входом — ряд интервалов между
 * кадрами (мс) той же длины; на выходе режим. Ряды режутся на окна по 60 кадров; неполный хвост
 * не учитывается. Обратных переходов нет.
 */
export function nextGfxMode(frameTimes: readonly number[], mode: GfxMode, intervals: readonly number[] = []): GfxMode {
  let current = mode;
  for (let i = 0; i + WINDOW <= frameTimes.length; i += WINDOW) {
    current = stepWindow(frameTimes.slice(i, i + WINDOW), intervals.slice(i, i + WINDOW), current);
  }
  return current;
}
