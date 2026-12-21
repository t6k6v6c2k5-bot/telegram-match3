// Тряска — одна таблица на всю игру (ТЗ 7.7).

export interface ShakeSpec {
  amp: number;
  dur: number;
}

export type ShakeEvent =
  | 'cascade2'
  | 'cascade3'
  | 'cascade4'
  | 'rocket'
  | 'rainbow'
  | 'bomb'
  | 'rocketRocket'
  | 'rocketBomb'
  | 'bombBomb'
  | 'rainbowBonus'
  | 'discharge';

export const SHAKE: Record<ShakeEvent, ShakeSpec> = {
  cascade2: { amp: 1, dur: 120 },
  cascade3: { amp: 2, dur: 120 },
  cascade4: { amp: 3, dur: 120 },
  rocket: { amp: 4, dur: 160 },
  rainbow: { amp: 6, dur: 200 },
  bomb: { amp: 8, dur: 240 },
  rocketRocket: { amp: 9, dur: 260 },
  rocketBomb: { amp: 10, dur: 280 },
  bombBomb: { amp: 12, dur: 320 },
  rainbowBonus: { amp: 12, dur: 320 },
  discharge: { amp: 14, dur: 360 },
};

export const HALF_LIFE_MS = 60;
export const FLIP_MS = 33;
export const LIGHT_MAX_AMP = 4;

/** Тряска ступени каскада: 2 / 3 / 4 и дальше → 1 / 2 / 3 px; на первой ступени тряски нет. */
export function cascadeShake(step: number): ShakeSpec | null {
  if (step < 2) return null;
  return step === 2 ? SHAKE.cascade2 : step === 3 ? SHAKE.cascade3 : SHAKE.cascade4;
}

export type MotionMode = 'normal' | 'reduced' | 'light';

/** Поправка на режим: «меньше движения» — тряски нет, лёгкая графика — не больше 4 px. */
export function shakeInMode(spec: ShakeSpec, mode: MotionMode): ShakeSpec | null {
  if (mode === 'reduced') return null;
  if (mode === 'light') return { amp: Math.min(spec.amp, LIGHT_MAX_AMP), dur: spec.dur };
  return spec;
}

/** Амплитуда в момент t: падает вдвое каждые 60 мс, к концу длительности равна нулю. */
export function shakeAmplitude(spec: ShakeSpec, t: number): number {
  if (t < 0 || t >= spec.dur) return 0;
  const tail = Math.min(1, (spec.dur - t) / FLIP_MS);
  return spec.amp * Math.pow(0.5, t / HALF_LIFE_MS) * tail;
}

/** Сдвиг в момент t: направление меняется каждые 33 мс. */
export function shakeOffset(spec: ShakeSpec, t: number): { x: number; y: number } {
  const a = shakeAmplitude(spec, t);
  if (a === 0) return { x: 0, y: 0 };
  const flip = Math.floor(t / FLIP_MS);
  const sign = flip % 2 === 0 ? 1 : -1;
  // Ось чередуется, чтобы тряска не выглядела качанием по одной линии.
  return flip % 4 < 2 ? { x: a * sign, y: a * 0.5 * -sign } : { x: a * 0.5 * sign, y: a * sign };
}

export interface ActiveShake {
  spec: ShakeSpec;
  start: number;
}

/** Тряски не складываются: действует самая сильная из идущих. */
export function strongestOffset(active: readonly ActiveShake[], now: number): { x: number; y: number } {
  let best: ActiveShake | null = null;
  let bestAmp = 0;
  for (const s of active) {
    const a = shakeAmplitude(s.spec, now - s.start);
    if (a > bestAmp) {
      bestAmp = a;
      best = s;
    }
  }
  return best ? shakeOffset(best.spec, now - best.start) : { x: 0, y: 0 };
}
