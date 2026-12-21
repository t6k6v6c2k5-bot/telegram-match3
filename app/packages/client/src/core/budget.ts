// Частицы: числа по событиям и общий потолок (ТЗ 7.7).
import type { MotionMode } from './shake';

export const PARTICLE_CAP = 150;
export const CASCADE_RESERVE = 30;

export const PARTICLES = {
  chip: 6,
  rocket: 30,
  bomb: 40,
  rainbowPerChip: 4,
  rainbowMax: 60,
  rocketRocket: 50,
  rocketBomb: 70,
  bombBomb: 80,
  rainbowBonus: 90,
  lightning: 60,
  flashPerChip: 4,
  flashMax: 60,
  vortex: 60,
  salute: 120,
} as const;

export type ParticleClass = 'discharge' | 'bonus' | 'cascade';

export interface Budget {
  cap: number;
  reserve: number;
}

/** Потолок и резерв каскада по режиму: обычный 150/30, лёгкая графика 60/12, «меньше движения» 20/4. */
export function budgetFor(mode: MotionMode): Budget {
  if (mode === 'light') return { cap: 60, reserve: 12 };
  if (mode === 'reduced') return { cap: 20, reserve: 4 };
  return { cap: PARTICLE_CAP, reserve: CASCADE_RESERVE };
}

/** Частиц на исчезнувшую фишку: 6, +20% за каждую ступень каскада, не больше +80%. */
export function chipParticles(step: number): number {
  const extra = Math.min(4, Math.max(0, step - 1)) * 0.2;
  return Math.round(PARTICLES.chip * (1 + extra));
}

export interface LiveCounts {
  discharge: number;
  bonus: number;
  cascade: number;
}

/**
 * Сколько частиц выдать событию. Старшинство: разряд, бонус, каскад. Разряд и бонус вместе
 * берут не больше «потолок − резерв»; бонус получает остаток после разряда, а не отказ.
 * Числа таблицы уменьшаются в пропорции потолка режима.
 */
export function grantParticles(cls: ParticleClass, want: number, live: LiveCounts, budget: Budget): number {
  const scaled = Math.max(1, Math.round((want * budget.cap) / PARTICLE_CAP));
  const total = live.discharge + live.bonus + live.cascade;
  const free = Math.max(0, budget.cap - total);
  if (cls === 'cascade') return Math.min(scaled, free);
  const strongLeft = Math.max(0, budget.cap - budget.reserve - live.discharge - live.bonus);
  return Math.min(scaled, strongLeft, free);
}
