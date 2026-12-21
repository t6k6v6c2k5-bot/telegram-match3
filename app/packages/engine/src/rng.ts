// Целочисленный генератор случайных чисел (счётчик + перемешивание битов, 32 бита).

const STEP = 0x6d2b79f5;

/** Приводит любое целое зерно к начальному состоянию генератора. */
export function seedRng(seed: number): number {
  let x = (seed ^ 0x9e3779b9) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return (x ^ (x >>> 16)) >>> 0;
}

/** Следующее состояние генератора. */
export function rngAdvance(state: number): number {
  return (state + STEP) >>> 0;
}

/** Случайное 32-битное число из состояния (состояние уже продвинуто). */
export function rngOutput(state: number): number {
  let z = state;
  z = Math.imul(z ^ (z >>> 15), z | 1);
  z ^= z + Math.imul(z ^ (z >>> 7), z | 61);
  return (z ^ (z >>> 14)) >>> 0;
}

/** Зерно из строки (например, из подписи сервера): FNV-1a, 32 бита. */
export function seedFromString(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
