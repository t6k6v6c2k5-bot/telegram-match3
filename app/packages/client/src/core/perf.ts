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

export function startGfxMode(): GfxMode {
  return { fps: 60, light: false, fpsSwitches: 0, lightSwitches: 0 };
}

function median(values: readonly number[]): number {
  const sorted = Array.from(values).sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function stepWindow(frames: readonly number[], mode: GfxMode): GfxMode {
  if (mode.light) return mode;
  let late = 0;
  for (const ms of frames) if (ms > FRAME_30_MS) late++;
  const overHalfLate = late * 2 > frames.length;
  if (mode.fps === 60) {
    if (median(frames) <= SLOW_MEDIAN_MS) return mode;
    const next: GfxMode = { ...mode, fps: 30, fpsSwitches: mode.fpsSwitches + 1 };
    // Если то же окно не укладывается и в 33 мс — оба шага сразу.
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
 * На входе ряд времён работы кадра (мс) и текущий режим, на выходе режим.
 * Ряд режется на окна по 60 кадров; неполный хвост не учитывается. Обратных переходов нет.
 */
export function nextGfxMode(frameTimes: readonly number[], mode: GfxMode): GfxMode {
  let current = mode;
  for (let i = 0; i + WINDOW <= frameTimes.length; i += WINDOW) {
    current = stepWindow(frameTimes.slice(i, i + WINDOW), current);
  }
  return current;
}
