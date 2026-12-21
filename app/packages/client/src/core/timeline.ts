// Очередь анимаций хода из событий движка (ТЗ 7.6, 7.7). Чистый модуль: на входе модель поля
// и события step, на выходе список операций со временем начала; модель при этом обновляется.
import type { BonusPiece, ComboFired, DischargeKind, GameEvent, LoseReason, RejectReason } from '@storm/engine';
import { EMPTY, bonusCode, type BoardModel } from './model';
import { SHAKE, cascadeShake, shakeInMode, type MotionMode, type ShakeEvent, type ShakeSpec } from './shake';

/** Числа таблицы 7.7, мс. */
export const T = {
  press: 80,
  swap: 160,
  rejectHalf: 140,
  clearGrow: 70,
  clearShrink: 150,
  fallBase: 130,
  fallPerSqrt: 90,
  land: 280,
  landReduced: 120,
  hitPause: 50,
  merge: 120,
  bonusBirth: 200,
  bonusWindup: 100,
  strike: 250,
  comboConvert: 150,
  after: 150,
  dischargeWindup: 120,
  dischargePause: 80,
  lightningGrow: 180,
  arcStep: 25,
  reducedStill: 100,
  undo: 240,
  shuffle: 400,
  endBonusStep: 60,
  salute: 900,
  loseDelay: 200,
  acorn: 200,
  label: 400,
} as const;

export const MAX_QUEUE_MS = 2000;

/** Пауза между ступенями каскада: 220 / 200 / 180 / 160 / 140 мс. */
export function stepPause(step: number): number {
  return 220 - 20 * (Math.min(5, Math.max(1, step)) - 1);
}

/** Длительность падения: 130 мс + 90 мс × √клеток. */
export function fallDuration(cells: number): number {
  return T.fallBase + T.fallPerSqrt * Math.sqrt(Math.max(0, cells));
}

export type HudEvent = Extract<GameEvent, { t: 'moves' | 'charge' | 'goal' | 'extraMoves' }>;

export type Op =
  | { k: 'swap'; at: number; dur: number; idA: number; idB: number; a: number; b: number }
  | { k: 'reject'; at: number; dur: number; idA: number; idB: number; a: number; b: number; reason: RejectReason }
  | { k: 'clear'; at: number; dur: number; id: number; cell: number; piece: number; step: number; to: number; fade: boolean }
  | { k: 'obstacle'; at: number; kind: 'ice' | 'crate' | 'chain'; cell: number; left: number; id: number; step: number }
  | { k: 'birth'; at: number; dur: number; id: number; cell: number; code: number }
  | { k: 'fall'; at: number; dur: number; id: number; code: number; path: number[]; from: number; dist: number }
  | { k: 'bonus'; at: number; windup: number; dur: number; id: number; bonus: BonusPiece; cell: number; cells: number[]; step: number }
  | { k: 'combo'; at: number; windup: number; dur: number; idA: number; idB: number; combo: ComboFired; cell: number; other: number; cells: number[] }
  | { k: 'retexture'; at: number; id: number; cell: number; code: number; flash: boolean }
  | { k: 'discharge'; at: number; windup: number; dur: number; kind: DischargeKind; center: number; cells: number[] }
  | { k: 'acorn'; at: number; dur: number; id: number; cell: number }
  | { k: 'shuffle'; at: number; dur: number; free: boolean; items: { id: number; cell: number; code: number; fresh: boolean }[] }
  /** «Страховка»: поле целиком перерисовывается по событию undone. */
  | { k: 'reset'; at: number; dur: number; pieces: number[]; ice: number[]; crates: number[]; chains: number[]; ids: number[] }
  | { k: 'cascade'; at: number; step: number; count: number }
  | { k: 'label'; at: number; dur: number; step: number; cell: number }
  | { k: 'shake'; at: number; spec: ShakeSpec; event: ShakeEvent }
  | { k: 'hitPause'; at: number; dur: number }
  | { k: 'hud'; at: number; ev: HudEvent }
  | { k: 'salute'; at: number; dur: number; stars: number }
  | { k: 'end'; at: number; result: PlanResult };

export type PlanResult =
  | { t: 'win'; stars: number; movesLeft: number; score: number }
  | { t: 'lose'; reason: LoseReason; canExtend: boolean };

export interface Plan {
  ops: Op[];
  /** Длина очереди по часам анимации, мс (без остановок кадра). */
  total: number;
  /** Сумма остановок кадра, мс. */
  freeze: number;
  /** Конец части «ход» (до салюта и концовки уровня), вместе с остановками кадра. */
  moveMs: number;
  result: PlanResult | null;
  /** Действие отклонено: состояние не изменилось. */
  rejected: boolean;
}

export interface PlanOptions {
  mode: MotionMode;
  maxMs?: number;
}

interface Strike {
  at: number;
  spread: number;
  center: number;
  cells: number[];
  seq: boolean;
  maxDist: number;
}

function dist(m: BoardModel, a: number, b: number): number {
  const ax = a % m.w;
  const bx = b % m.w;
  return Math.max(Math.abs(ax - bx), Math.abs((a - ax) / m.w - (b - bx) / m.w));
}

function makeStrike(m: BoardModel, at: number, spread: number, center: number, cells: number[], seq: boolean): Strike {
  let maxDist = 1;
  for (const c of cells) maxDist = Math.max(maxDist, dist(m, c, center));
  return { at, spread, center, cells, seq, maxDist };
}

/** Когда удар доходит до клетки: волной от центра или по очереди (дуги радуги и «Вспышки»). */
function strikeTime(m: BoardModel, s: Strike, cell: number): number {
  const index = s.cells.indexOf(cell);
  if (index < 0) return -1;
  if (s.seq) return s.at + index * Math.min(T.arcStep, s.spread / Math.max(1, s.cells.length));
  return s.at + (s.spread * dist(m, cell, s.center)) / s.maxDist;
}

function reach(m: BoardModel, strikes: Strike[], cell: number, fallback: number): number {
  let best = -1;
  for (const s of strikes) {
    const t = strikeTime(m, s, cell);
    if (t >= 0 && (best < 0 || t < best)) best = t;
  }
  return best < 0 ? fallback : best;
}

const BONUS_SHAKE: Record<BonusPiece, ShakeEvent> = { rocketH: 'rocket', rocketV: 'rocket', bomb: 'bomb', rainbow: 'rainbow' };
const COMBO_SHAKE: Record<ComboFired, ShakeEvent> = {
  rocketRocket: 'rocketRocket',
  rocketBomb: 'rocketBomb',
  bombBomb: 'bombBomb',
  rainbowRocket: 'rainbowBonus',
  rainbowBomb: 'rainbowBonus',
  rainbowRainbow: 'rainbowBonus',
};

/** Сжимает отрезок [from, to) в f раз; всё, что позже, сдвигается раньше. */
function squeeze(ops: Op[], from: number, to: number, f: number): void {
  const cut = (to - from) * (1 - f);
  for (const op of ops) {
    if (op.at >= to) {
      op.at -= cut;
      continue;
    }
    if (op.at < from) continue;
    op.at = from + (op.at - from) * f;
    if ('dur' in op) op.dur *= f;
    if ('windup' in op) op.windup *= f;
  }
}

export function buildPlan(m: BoardModel, events: readonly GameEvent[], options: PlanOptions): Plan {
  const reduced = options.mode === 'reduced';
  const maxMs = options.maxMs ?? MAX_QUEUE_MS;
  const ops: Op[] = [];
  let t = 0;
  let stepEnd = 0;
  let swapEnd = 0;
  let finaleAt = -1;
  let freeze = 0;
  let freezeBeforeFinale = 0;
  let strikes: Strike[] = [];
  let lastStep = 1;
  let pausedThisStep = false;
  let result: PlanResult | null = null;
  let rejected = false;
  /** Клетки, ставшие бонусами от «радуга + бонус»: когда им срабатывать. */
  const forced = new Map<number, number>();

  const shake = (at: number, event: ShakeEvent, spec: ShakeSpec): void => {
    const s = shakeInMode(spec, options.mode);
    if (s) ops.push({ k: 'shake', at, spec: s, event });
  };
  const hitPause = (at: number, dur: number): void => {
    if (reduced || pausedThisStep) return;
    pausedThisStep = true;
    ops.push({ k: 'hitPause', at, dur });
    freeze += dur;
  };
  const take = (cell: number): number => {
    const id = m.id[cell];
    m.id[cell] = 0;
    m.piece[cell] = EMPTY;
    return id;
  };
  const sameStepBonus = (from: number, step: number): number => {
    for (let j = from; j < events.length; j++) {
      const e = events[j];
      if (e.t === 'fell' || e.t === 'spawned' || e.t === 'win' || e.t === 'lose') return -1;
      if (e.t === 'cleared' && e.step !== step) return -1;
      if (e.t === 'bonusCreated' && e.step === step) return e.cell;
    }
    return -1;
  };

  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    switch (e.t) {
      case 'swap': {
        const idA = m.id[e.a];
        const idB = m.id[e.b];
        const pa = m.piece[e.a];
        m.piece[e.a] = m.piece[e.b];
        m.piece[e.b] = pa;
        m.id[e.a] = idB;
        m.id[e.b] = idA;
        ops.push({ k: 'swap', at: t, dur: T.swap, idA, idB, a: e.a, b: e.b });
        t += T.swap;
        swapEnd = t;
        stepEnd = t;
        break;
      }
      case 'reject': {
        rejected = true;
        const a = e.a ?? -1;
        const b = e.b ?? -1;
        const both = a >= 0 && b >= 0 && a < m.n && b < m.n;
        ops.push({
          k: 'reject',
          at: t,
          dur: T.rejectHalf * 2,
          idA: both ? m.id[a] : 0,
          idB: both ? m.id[b] : 0,
          a,
          b,
          reason: e.reason,
        });
        t += both ? T.rejectHalf * 2 : 0;
        stepEnd = t;
        break;
      }
      case 'moves':
      case 'extraMoves':
        ops.push({ k: 'hud', at: Math.max(0, t - T.swap), ev: e });
        break;
      case 'charge':
      case 'goal':
        ops.push({ k: 'hud', at: t, ev: e });
        break;
      case 'discharge': {
        const windup = reduced ? T.reducedStill : T.dischargeWindup;
        ops.push({ k: 'discharge', at: t, windup, dur: reduced ? 0 : T.strike, kind: e.kind, center: e.center, cells: e.cells });
        t += windup;
        if (!reduced) {
          ops.push({ k: 'hitPause', at: t, dur: T.dischargePause });
          freeze += T.dischargePause;
          pausedThisStep = true;
        }
        shake(t, 'discharge', SHAKE.discharge);
        const seq = e.kind === 'flash';
        const spread = reduced ? 0 : e.kind === 'lightning' ? T.lightningGrow : T.strike * 0.8;
        strikes.push(makeStrike(m, t, spread, e.center, e.cells, seq));
        stepEnd = Math.max(stepEnd, t + (reduced ? 0 : T.strike));
        break;
      }
      case 'bonus': {
        lastStep = e.step;
        const start = forced.has(e.cell) ? (forced.get(e.cell) as number) : reach(m, strikes, e.cell, t);
        const windup = reduced ? 0 : forced.has(e.cell) ? 0 : T.bonusWindup;
        forced.delete(e.cell);
        const id = take(e.cell);
        const dur = reduced ? T.reducedStill : T.strike;
        ops.push({ k: 'bonus', at: start, windup, dur, id, bonus: e.bonus, cell: e.cell, cells: e.cells, step: e.step });
        const hit = start + windup;
        hitPause(hit, T.hitPause);
        const ev = BONUS_SHAKE[e.bonus];
        shake(hit, ev, SHAKE[ev]);
        const spread = reduced ? 0 : e.bonus === 'bomb' ? T.strike * 0.5 : T.strike * 0.9;
        strikes.push(makeStrike(m, hit, spread, e.cell, e.cells, e.bonus === 'rainbow'));
        stepEnd = Math.max(stepEnd, hit + dur);
        break;
      }
      case 'combo': {
        lastStep = e.step;
        const idA = take(e.cell);
        const idB = take(e.other);
        const windup = reduced ? 0 : T.bonusWindup;
        const rainbowBonus = e.combo === 'rainbowRocket' || e.combo === 'rainbowBomb';
        const dur = reduced ? T.reducedStill : T.strike;
        ops.push({ k: 'combo', at: t, windup, dur, idA, idB, combo: e.combo, cell: e.cell, other: e.other, cells: e.cells });
        const hit = t + windup;
        hitPause(hit, T.hitPause);
        shake(hit, COMBO_SHAKE[e.combo], SHAKE[COMBO_SHAKE[e.combo]]);
        if (rainbowBonus) {
          // Фишки цвета превращаются в бонус (150 мс), затем срабатывают волной (250 мс).
          // Превращаются только те клетки, для которых дальше идёт событие bonus: фишка под цепью
          // в списке зоны есть, но бонусом не становится — с неё лишь снимается цепь.
          const fire = new Map<number, BonusPiece>();
          for (let j = i + 1; j < events.length; j++) {
            const g = events[j];
            if (g.t !== 'bonus') break;
            if (e.cells.includes(g.cell) && !fire.has(g.cell) && m.piece[g.cell] >= 1 && m.piece[g.cell] <= 6) fire.set(g.cell, g.bonus);
          }
          const convert = reduced ? 0 : T.comboConvert;
          const gap = fire.size > 0 ? (reduced ? 0 : T.strike / fire.size) : 0;
          let index = 0;
          for (const [cell, bonus] of fire) {
            const code = bonusCode(bonus);
            m.piece[cell] = code;
            if (m.id[cell] === 0) m.id[cell] = m.nextId++;
            ops.push({ k: 'retexture', at: hit + (convert * index) / fire.size, id: m.id[cell], cell, code, flash: true });
            forced.set(cell, hit + convert + gap * index);
            index++;
          }
          stepEnd = Math.max(stepEnd, hit + convert + dur);
        } else {
          const spread = reduced ? 0 : e.combo === 'bombBomb' ? T.strike * 0.6 : T.strike * 0.9;
          strikes.push(makeStrike(m, hit, spread, e.cell, e.cells, false));
          stepEnd = Math.max(stepEnd, hit + dur);
        }
        break;
      }
      case 'cleared': {
        lastStep = e.step;
        const target = sameStepBonus(i + 1, e.step);
        const dur = T.clearGrow + T.clearShrink;
        let first = -1;
        for (let k = 0; k < e.cells.length; k++) {
          const cell = e.cells[k];
          const at = reach(m, strikes, cell, t);
          if (first < 0 || at < first) first = at;
          const id = take(cell);
          const near = target >= 0 && e.pieces[k] === e.pieces[e.cells.indexOf(target)] && dist(m, cell, target) <= 4;
          ops.push({ k: 'clear', at, dur, id, cell, piece: e.pieces[k], step: e.step, to: near ? target : -1, fade: reduced });
          stepEnd = Math.max(stepEnd, at + dur);
        }
        const at0 = first < 0 ? t : first;
        ops.push({ k: 'cascade', at: at0, step: e.step, count: e.cells.length });
        if (strikes.length === 0) {
          const cs = cascadeShake(e.step);
          if (cs) shake(at0, e.step === 2 ? 'cascade2' : e.step === 3 ? 'cascade3' : 'cascade4', cs);
          if (target >= 0 || e.cells.length >= 4) hitPause(at0, T.hitPause);
        }
        if (e.step >= 3 && e.cells.length > 0) {
          ops.push({ k: 'label', at: at0, dur: T.label, step: e.step, cell: e.cells[e.cells.length >> 1] });
        }
        break;
      }
      case 'obstacle': {
        const at = reach(m, strikes, e.cell, t);
        let id = 0;
        if (e.kind === 'ice') m.ice[e.cell] = e.left;
        else if (e.kind === 'chain') m.chain[e.cell] = e.left;
        else {
          m.crate[e.cell] = e.left;
          if (e.left === 0) id = take(e.cell);
          else id = m.id[e.cell];
        }
        ops.push({ k: 'obstacle', at, kind: e.kind, cell: e.cell, left: e.left, id, step: e.step });
        stepEnd = Math.max(stepEnd, at + T.clearShrink);
        break;
      }
      case 'bonusCreated': {
        const code = bonusCode(e.bonus);
        m.piece[e.cell] = code;
        const id = m.nextId++;
        m.id[e.cell] = id;
        const at = reach(m, strikes, e.cell, t) + (reduced ? 0 : T.merge);
        ops.push({ k: 'birth', at, dur: T.bonusBirth, id, cell: e.cell, code });
        stepEnd = Math.max(stepEnd, at + T.bonusBirth * 0.5);
        break;
      }
      case 'acorn': {
        const id = take(e.cell);
        ops.push({ k: 'acorn', at: Math.max(t, stepEnd), dur: T.acorn, id, cell: e.cell });
        stepEnd = Math.max(t, stepEnd) + T.acorn;
        break;
      }
      case 'fell':
      case 'spawned': {
        t = Math.max(t, stepEnd);
        strikes = [];
        pausedThisStep = false;
        // Подряд идущие падения и появления — одна группа: у каждой фишки один путь.
        const paths = new Map<number, { from: number; path: number[]; code: number }>();
        let j = i;
        for (; j < events.length; j++) {
          const g = events[j];
          if (g.t === 'fell') {
            for (let k = 0; k + 1 < g.moves.length; k += 2) {
              const from = g.moves[k];
              const to = g.moves[k + 1];
              const id = m.id[from];
              m.id[to] = id;
              m.piece[to] = m.piece[from];
              m.crate[to] = m.crate[from];
              m.id[from] = 0;
              m.piece[from] = EMPTY;
              m.crate[from] = 0;
              const p = paths.get(id);
              if (p) p.path.push(to);
              else paths.set(id, { from, path: [to], code: m.piece[to] });
            }
          } else if (g.t === 'spawned') {
            for (let k = 0; k < g.cells.length; k++) {
              const cell = g.cells[k];
              const id = m.nextId++;
              m.id[cell] = id;
              m.piece[cell] = g.pieces[k];
              paths.set(id, { from: -g.drop[k], path: [cell], code: g.pieces[k] });
            }
          } else break;
        }
        i = j - 1;
        let longest = 0;
        for (const [id, p] of paths) {
          let d = 0;
          let prev = p.from;
          for (const cell of p.path) {
            if (prev < 0) d += -prev;
            else {
              const px = prev % m.w;
              const cx = cell % m.w;
              d += Math.abs(px - cx) + Math.abs((prev - px) / m.w - (cell - cx) / m.w);
            }
            prev = cell;
          }
          const dur = fallDuration(d);
          longest = Math.max(longest, dur);
          ops.push({ k: 'fall', at: t, dur, id, code: p.code, path: p.path, from: p.from, dist: d });
        }
        t += longest;
        const next = events[i + 1];
        if (next && (next.t === 'cleared' || next.t === 'bonus' || next.t === 'combo' || next.t === 'obstacle')) {
          t += stepPause(lastStep);
        }
        stepEnd = t;
        break;
      }
      case 'shuffle': {
        t = Math.max(t, stepEnd);
        const items = e.cells.map((cell, k) => {
          const fresh = m.id[cell] === 0;
          if (fresh) m.id[cell] = m.nextId++;
          m.piece[cell] = e.pieces[k];
          return { id: m.id[cell], cell, code: e.pieces[k], fresh };
        });
        ops.push({ k: 'shuffle', at: t, dur: T.shuffle, free: e.free, items });
        t += T.shuffle;
        stepEnd = t;
        break;
      }
      case 'booster':
        break;
      case 'undone': {
        t = Math.max(t, stepEnd);
        const ids: number[] = [];
        for (let c = 0; c < m.n; c++) {
          m.piece[c] = e.pieces[c];
          m.ice[c] = e.ice[c];
          m.crate[c] = e.crates[c];
          m.chain[c] = e.chains[c];
          m.id[c] = e.pieces[c] !== EMPTY ? m.nextId++ : 0;
          ids.push(m.id[c]);
        }
        ops.push({ k: 'reset', at: t, dur: T.undo, pieces: e.pieces, ice: e.ice, crates: e.crates, chains: e.chains, ids });
        ops.push({ k: 'hud', at: t, ev: { t: 'extraMoves', added: 0, left: e.movesLeft, used: 0 } });
        ops.push({ k: 'hud', at: t, ev: { t: 'charge', value: e.charge, threshold: e.threshold, full: e.threshold > 0 && e.charge >= e.threshold } });
        e.goalsLeft.forEach((left, index) => ops.push({ k: 'hud', at: t, ev: { t: 'goal', index, left } }));
        t += T.undo;
        stepEnd = t;
        break;
      }
      case 'endBonus': {
        t = Math.max(t, stepEnd);
        if (finaleAt < 0) {
          finaleAt = t;
          freezeBeforeFinale = freeze;
        }
        const code = bonusCode(e.bonus);
        m.piece[e.cell] = code;
        if (m.id[e.cell] === 0) m.id[e.cell] = m.nextId++;
        ops.push({ k: 'retexture', at: t, id: m.id[e.cell], cell: e.cell, code, flash: true });
        t += T.endBonusStep;
        stepEnd = t + T.after;
        break;
      }
      case 'win': {
        t = Math.max(t, stepEnd);
        if (finaleAt < 0) {
          finaleAt = t;
          freezeBeforeFinale = freeze;
        }
        ops.push({ k: 'salute', at: t, dur: T.salute, stars: e.stars });
        t += T.salute;
        stepEnd = t;
        result = { t: 'win', stars: e.stars, movesLeft: e.movesLeft, score: e.score };
        break;
      }
      case 'lose': {
        t = Math.max(t, stepEnd) + T.loseDelay;
        stepEnd = t;
        result = { t: 'lose', reason: e.reason, canExtend: e.canExtend };
        break;
      }
    }
  }
  let total = Math.max(t, stepEnd);

  // Очередь хода не длиннее 2 с: всё после обмена ускоряется (ТЗ 7.6).
  let moveEnd = finaleAt >= 0 ? finaleAt : total;
  const moveFreeze = finaleAt >= 0 ? freezeBeforeFinale : freeze;
  if (moveEnd + moveFreeze > maxMs && moveEnd > swapEnd) {
    const f = Math.max(0.05, (maxMs - moveFreeze - swapEnd) / (moveEnd - swapEnd));
    squeeze(ops, swapEnd, moveEnd, f);
    const cut = (moveEnd - swapEnd) * (1 - f);
    total -= cut;
    if (finaleAt >= 0) finaleAt -= cut;
    moveEnd -= cut;
  }
  // Концовка уровня (остаток ходов → бонусы) — своя очередь с тем же пределом, салют не сжимается.
  if (finaleAt >= 0 && result && result.t === 'win') {
    const saluteAt = ops.reduce((acc, op) => (op.k === 'salute' ? op.at : acc), total);
    const finaleFreeze = freeze - freezeBeforeFinale;
    if (saluteAt - finaleAt + finaleFreeze > maxMs) {
      const f = Math.max(0.05, (maxMs - finaleFreeze) / (saluteAt - finaleAt));
      squeeze(ops, finaleAt, saluteAt, f);
      total -= (saluteAt - finaleAt) * (1 - f);
    }
  }
  if (result) ops.push({ k: 'end', at: total, result });
  ops.sort((a, b) => a.at - b.at);
  return { ops, total, freeze, moveMs: moveEnd + moveFreeze, result, rejected };
}
