// Четыре бота конвейера уровней (ТЗ 5.7).
import {
  createLevel,
  legalMoves,
  newJournal,
  stepQuiet,
  type Action,
  type DischargeKind,
  type GameState,
  type Journal,
  type LevelDef,
} from '@storm/engine';

export type BotKind = 'weak' | 'greedy' | 'calc' | 'strong';
export const BOT_KINDS: BotKind[] = ['weak', 'greedy', 'calc', 'strong'];
export const BOT_TITLES: Record<BotKind, string> = {
  weak: 'Слабый',
  greedy: 'Жадный',
  calc: 'Расчётливый',
  strong: 'Сильный',
};

/** Ширина перебора: сколько лучших ходов разворачивается на каждой глубине. */
const BEAM: Record<BotKind, number[]> = {
  weak: [],
  greedy: [],
  calc: [6],
  strong: [5, 3],
};

/** Маленький генератор для выбора самого бота (не связан с зерном уровня). */
export class BotRng {
  private x: number;
  constructor(seed: number) {
    this.x = (seed ^ 0x2545f491) >>> 0 || 1;
  }
  next(n: number): number {
    let x = this.x;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.x = x >>> 0;
    return this.x % n;
  }
}

/** Все действия, доступные сейчас: обмены и разряды в обе стороны, где сторона важна. */
export function candidates(s: GameState): Action[] {
  const out: Action[] = [];
  const t = s.level.threshold;
  const full = t > 0 && s.charge >= t;
  for (const m of legalMoves(s)) {
    if (full && m.match) {
      out.push({ t: 'discharge', a: m.a, b: m.b }, { t: 'discharge', a: m.b, b: m.a });
    } else if (s.movesLeft > 0) {
      out.push({ t: 'swap', a: m.a, b: m.b });
      if (m.bonus) out.push({ t: 'swap', a: m.b, b: m.a });
    }
  }
  return out;
}

/** Оценка положения: чем больше, тем лучше. */
export function evaluate(s: GameState): number {
  if (s.status === 1) return 1_000_000 + s.movesLeftAtWin * 1000;
  let left = 0;
  for (let i = 0; i < s.goalsLeft.length; i++) left += s.goalsLeft[i];
  const t = s.level.threshold;
  const charge = t > 0 ? Math.floor((s.charge * 300) / t) : 0;
  // Бонус на поле — тоже польза: жадный бот собирает ракету или бомбу, если видит фигуру.
  let bonuses = 0;
  const piece = s.piece;
  for (let i = 0; i < piece.length; i++) {
    const p = piece[i];
    if (p >= 7 && p <= 10) bonuses += p === 10 ? 1000 : p === 9 ? 800 : 450;
  }
  // В начале уровня бонус ценнее (успеет сработать с пользой), к концу его пора тратить.
  bonuses = Math.floor((bonuses * Math.min(s.movesLeft, s.level.def.moves)) / s.level.def.moves);
  return -left * 100 + charge + bonuses + s.movesLeft * 120 - (s.status === 2 ? 500_000 : 0);
}

/** Бот не знает будущих фишек: считает на копии с другим состоянием генератора. */
function blind(s: GameState): GameState {
  return { ...s, rng: (s.rng ^ 0x5bd1e995) >>> 0 };
}

function search(s: GameState, depth: number, beam: number[], level: number): number {
  if (s.status !== 0 || depth === 0) return evaluate(s);
  const acts = candidates(s);
  if (acts.length === 0) return evaluate(s);
  const scored: { v: number; next: GameState }[] = [];
  for (const a of acts) {
    const next = stepQuiet(s, a);
    scored.push({ v: evaluate(next), next });
  }
  scored.sort((p, q) => q.v - p.v);
  if (depth === 1) return scored[0].v;
  const width = Math.min(beam[level] ?? 1, scored.length);
  let best = -Infinity;
  for (let i = 0; i < width; i++) {
    const v = search(scored[i].next, depth - 1, beam, level + 1);
    if (v > best) best = v;
  }
  return best;
}

export function chooseAction(state: GameState, kind: BotKind, rng: BotRng): Action | null {
  const acts = candidates(state);
  if (acts.length === 0) return null;
  if (kind === 'weak') return acts[rng.next(acts.length)];
  const s = blind(state);
  const scored = acts.map((a) => {
    const next = stepQuiet(s, a);
    return { a, next, v: evaluate(next) };
  });
  scored.sort((p, q) => q.v - p.v);
  if (kind === 'greedy') return scored[0].a;
  const depth = kind === 'calc' ? 2 : 3;
  const beam = BEAM[kind];
  const width = Math.min(beam[0], scored.length);
  let best = scored[0];
  let bestV = -Infinity;
  for (let i = 0; i < width; i++) {
    const v = search(scored[i].next, depth - 1, beam, 1);
    if (v > bestV) {
      bestV = v;
      best = scored[i];
    }
  }
  return best.a;
}

export interface BotRun {
  won: boolean;
  stars: number;
  movesUsed: number;
  discharges: number;
  journal: Journal;
  final: GameState;
}

/** Какой вид разряда берёт бот: «Вспышку» для целей «собрать фишки», иначе «Молнию». */
export function pickDischarge(def: LevelDef): DischargeKind {
  const onlyCollect = def.goals.every((g) => g.type === 'collect');
  if (onlyCollect && def.dischargeKinds.includes('flash')) return 'flash';
  return def.dischargeKinds.includes('lightning') ? 'lightning' : def.dischargeKinds[0];
}

/** Одно прохождение уровня ботом без бустеров и без «+5 ходов». */
export function playLevel(def: LevelDef, seed: number, kind: BotKind, discharge?: DischargeKind): BotRun {
  let s = createLevel(def, seed, { dischargeKind: discharge ?? pickDischarge(def) });
  const journal = newJournal(s, 1);
  const rng = new BotRng(seed * 31 + 7);
  for (let guard = 0; guard < 400 && s.status === 0; guard++) {
    const a = chooseAction(s, kind, rng);
    if (!a) break;
    const next = stepQuiet(s, a);
    if (next === s) throw new Error('bot produced an illegal action');
    journal.actions.push(a);
    s = next;
  }
  return { won: s.status === 1, stars: s.stars, movesUsed: s.movesUsed, discharges: s.discharges, journal, final: s };
}

/** Зерно прохождения: одно и то же для всех ботов (парное сравнение). */
export function runSeed(levelId: number, run: number): number {
  let h = Math.imul(levelId, 0x9e3779b1) ^ Math.imul(run + 1, 0x85ebca6b);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  return (h ^ (h >>> 13)) >>> 0;
}
