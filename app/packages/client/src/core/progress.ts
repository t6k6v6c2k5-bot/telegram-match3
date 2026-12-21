// Прогресс игрока на устройстве: уровень, искры, монеты, жизни, настройки (этап 1, без сервера).
import type { DischargeKind } from '@storm/engine';
import type { Lang } from '@storm/shared';

export const MAX_LIVES = 5;
export const LIFE_MS = 15 * 60 * 1000;
export const WIN_COINS = 20;
export const SPARK_COINS = 5;
export const EXTRA_MOVES_PRICE = 100;
export const QUIET_LEVELS = 10;
export const UNDO_PRICE = 150;
export const UNDO_LEVEL = 7;
export const HOME_AFTER_LEVEL = 3;
export const DISCHARGE_CHOICE_LEVEL = 12;
export const PROGRESS_SCHEMA = 1;
export const LEVEL_SCHEMA = 1;

export interface Settings {
  sound: boolean;
  haptics: boolean;
  /** Реплики Громыча. */
  voice: boolean;
  /** null — как в системе. */
  reduceMotion: boolean | null;
  /** null — как в Telegram. */
  lang: Lang | null;
}

export interface Progress {
  /** Следующий непройденный уровень. */
  level: number;
  /** Лучшие искры по уровням. */
  stars: Record<string, number>;
  coins: number;
  lives: number;
  /** С какого момента идёт отсчёт следующей жизни. */
  livesAt: number;
  attempt: number;
  settings: Settings;
  homeSeen: boolean;
  tapHintShown: boolean;
  greeted: boolean;
  lastDischarge: DischargeKind | null;
  /** Проигрыши подряд на уровне lossLevel — для помощи при «стене». */
  lossLevel: number;
  lossCount: number;
}

export function defaultProgress(now: number): Progress {
  return {
    level: 1,
    stars: {},
    coins: 0,
    lives: MAX_LIVES,
    livesAt: now,
    attempt: 0,
    settings: { sound: true, haptics: true, voice: true, reduceMotion: null, lang: null },
    homeSeen: false,
    tapHintShown: false,
    greeted: false,
    lastDischarge: null,
    lossLevel: 0,
    lossCount: 0,
  };
}

/** Приводит прочитанное с устройства к полной форме: чего нет или что не того типа — из значений по умолчанию. */
export function normalizeProgress(raw: unknown, now: number): Progress {
  const d = defaultProgress(now);
  if (typeof raw !== 'object' || raw === null) return d;
  const r = raw as Partial<Progress>;
  const int = (v: unknown, fallback: number, min: number): number =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.floor(v)) : fallback;
  const bool = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback);
  const s = (typeof r.settings === 'object' && r.settings !== null ? r.settings : {}) as Partial<Settings>;
  const stars: Record<string, number> = {};
  if (typeof r.stars === 'object' && r.stars !== null) {
    for (const [k, v] of Object.entries(r.stars)) if (typeof v === 'number') stars[k] = Math.min(3, Math.max(1, Math.floor(v)));
  }
  return {
    level: int(r.level, d.level, 1),
    stars,
    coins: int(r.coins, 0, 0),
    lives: Math.min(MAX_LIVES, int(r.lives, MAX_LIVES, 0)),
    livesAt: int(r.livesAt, now, 0),
    attempt: int(r.attempt, 0, 0),
    settings: {
      sound: bool(s.sound, true),
      haptics: bool(s.haptics, true),
      voice: bool(s.voice, true),
      reduceMotion: typeof s.reduceMotion === 'boolean' ? s.reduceMotion : null,
      lang: s.lang === 'ru' || s.lang === 'en' ? s.lang : null,
    },
    homeSeen: bool(r.homeSeen, false),
    tapHintShown: bool(r.tapHintShown, false),
    greeted: bool(r.greeted, false),
    lastDischarge: r.lastDischarge === 'lightning' || r.lastDischarge === 'flash' || r.lastDischarge === 'vortex' ? r.lastDischarge : null,
    lossLevel: int(r.lossLevel, 0, 0),
    lossCount: int(r.lossCount, 0, 0),
  };
}

export interface Lives {
  lives: number;
  livesAt: number;
  /** Через сколько мс вернётся следующая жизнь; 0 — жизни полные. */
  nextIn: number;
}

/** Жизни: одна за 15 минут, не больше 5. Часы, ушедшие назад, жизней не дают и не отнимают. */
export function livesAt(p: Pick<Progress, 'lives' | 'livesAt'>, now: number): Lives {
  if (p.lives >= MAX_LIVES) return { lives: MAX_LIVES, livesAt: now, nextIn: 0 };
  const passed = Math.max(0, now - p.livesAt);
  const gained = Math.floor(passed / LIFE_MS);
  const lives = Math.min(MAX_LIVES, p.lives + gained);
  if (lives >= MAX_LIVES) return { lives, livesAt: now, nextIn: 0 };
  const anchor = now < p.livesAt ? now : p.livesAt + gained * LIFE_MS;
  return { lives, livesAt: anchor, nextIn: LIFE_MS - (now - anchor) };
}

export function withLives(p: Progress, now: number): Progress {
  const l = livesAt(p, now);
  return { ...p, lives: l.lives, livesAt: l.livesAt };
}

/** Проигрыш тратит жизнь. */
export function spendLife(p: Progress, now: number): Progress {
  const cur = withLives(p, now);
  if (cur.lives <= 0) return cur;
  return { ...cur, lives: cur.lives - 1, livesAt: cur.lives >= MAX_LIVES ? now : cur.livesAt };
}

export interface WinReward {
  progress: Progress;
  coins: number;
  first: boolean;
}

/** Победа: 20 монет + 5 за каждую искру сверх первой — только за первое прохождение. */
export function applyWin(p: Progress, levelId: number, stars: number): WinReward {
  const key = String(levelId);
  const first = !(key in p.stars);
  const coins = first ? WIN_COINS + SPARK_COINS * Math.max(0, stars - 1) : 0;
  const best = Math.max(p.stars[key] ?? 0, stars);
  return {
    progress: { ...p, stars: { ...p.stars, [key]: best }, coins: p.coins + coins, level: Math.max(p.level, levelId + 1), lossLevel: 0, lossCount: 0 },
    coins,
    first,
  };
}

export function totalSparks(p: Progress): number {
  let sum = 0;
  for (const v of Object.values(p.stars)) sum += v;
  return sum;
}

export type LoseOffer = { kind: 'free' } | { kind: 'paid'; price: number } | { kind: 'none' };

/** Сколько раз «+5 ходов» бесплатны и сколько платны по 100 монет (таблица ТЗ 5.5). */
export function extraMovesPlan(levelId: number): { free: number; paid: number } {
  if (levelId <= 6) return { free: 2, paid: 0 };
  if (levelId <= QUIET_LEVELS) return { free: 1, paid: 0 };
  return { free: 1, paid: 3 };
}

/**
 * Что предложить в окне проигрыша: уровни 1–6 — два бесплатных «+5 ходов», 7–10 — одно, без цен;
 * с 11-го — одно бесплатное и до трёх по 100 монет; платная кнопка видна, только если монет хватает.
 */
export function loseOffer(levelId: number, extraUsed: number, coins: number, canExtend: boolean): LoseOffer {
  if (!canExtend) return { kind: 'none' };
  const plan = extraMovesPlan(levelId);
  if (extraUsed < plan.free) return { kind: 'free' };
  if (extraUsed >= plan.free + plan.paid || coins < EXTRA_MOVES_PRICE) return { kind: 'none' };
  return { kind: 'paid', price: EXTRA_MOVES_PRICE };
}

/** Счёт проигрышей подряд на одном уровне. */
export function countLoss(p: Progress, levelId: number): Progress {
  return { ...p, lossLevel: levelId, lossCount: p.lossLevel === levelId ? p.lossCount + 1 : 1 };
}

export function lossesInRow(p: Progress, levelId: number): number {
  return p.lossLevel === levelId ? p.lossCount : 0;
}

/** «Страховка» (ТЗ 5.5): 150 монет, с уровня 7, один раз за уровень; кнопка видна, только если монет хватает. */
export function undoPrice(levelId: number, coins: number, canUndo: boolean): number | null {
  if (!canUndo || levelId < UNDO_LEVEL || coins < UNDO_PRICE) return null;
  return UNDO_PRICE;
}
