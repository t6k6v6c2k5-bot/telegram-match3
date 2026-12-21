import { describe, expect, it } from 'vitest';
import { createLevel, legalMoves, step, type Action, type GameState, type LevelDef } from '@storm/engine';
import { LEVELS } from '@storm/shared';
import { modelFromState, dischargeZone, type BoardModel } from '../src/core/model';
import { buildPlan, fallDuration, MAX_QUEUE_MS, stepPause, T, type Plan } from '../src/core/timeline';
import { SHAKE } from '../src/core/shake';

function sameBoard(m: BoardModel, s: GameState): string | null {
  for (let i = 0; i < m.n; i++) {
    if (m.piece[i] !== s.piece[i]) return 'piece ' + i + ': ' + m.piece[i] + ' != ' + s.piece[i];
    if (m.ice[i] !== s.ice[i]) return 'ice ' + i;
    if (m.crate[i] !== s.crate[i]) return 'crate ' + i + ': ' + m.crate[i] + ' != ' + s.crate[i];
    if (m.chain[i] !== s.chain[i]) return 'chain ' + i;
    if ((m.id[i] !== 0) !== (s.piece[i] !== 0)) return 'id ' + i;
  }
  const ids = Array.from(m.id).filter((v) => v !== 0);
  if (new Set(ids).size !== ids.length) return 'duplicate ids';
  return null;
}

/** Проходит уровень случайными допустимыми ходами; на каждом шаге сверяет модель с движком. */
function playThrough(def: LevelDef, seed: number, check: (plan: Plan, s: GameState) => void): void {
  let s = createLevel(def, seed);
  const m = modelFromState(s);
  let rnd = seed >>> 0;
  const next = (n: number): number => {
    rnd = (Math.imul(rnd, 1664525) + 1013904223) >>> 0;
    return rnd % n;
  };
  for (let turn = 0; turn < 200; turn++) {
    let action: Action;
    if (s.status === 2) {
      if (s.loseReason !== 1 || s.extraMovesUsed >= 4) break;
      action = { t: 'extraMoves' };
    } else if (s.status === 1) break;
    else if (turn % 7 === 5 && s.prev !== null && s.undoUsed === 0) action = { t: 'undo' };
    else {
      const moves = legalMoves(s);
      const bonus = moves.filter((x) => x.bonus);
      const mv = bonus.length > 0 && next(3) > 0 ? bonus[next(bonus.length)] : moves[next(moves.length)];
      const full = s.level.threshold > 0 && s.charge >= s.level.threshold;
      const flip = next(2) === 1;
      action = { t: full && mv.match ? 'discharge' : 'swap', a: flip ? mv.b : mv.a, b: flip ? mv.a : mv.b };
    }
    const r = step(s, action);
    const plan = buildPlan(m, r.events, { mode: 'normal' });
    s = r.state;
    const diff = sameBoard(m, s);
    expect(diff, 'level ' + def.id + ' seed ' + seed + ' turn ' + turn).toBeNull();
    check(plan, s);
  }
}

const SYNTHETIC: LevelDef = {
  id: 900,
  version: 1,
  width: 8,
  height: 8,
  colors: 5,
  moves: 40,
  chargeThreshold: 20,
  goals: [{ type: 'crates' }, { type: 'acorns' }, { type: 'ice' }],
  layout: ['..A..A..', '.HV.BB..', '.R.H.R.B', '........', '..CD.C..', '.D....C.', '........', '.RR...HB'],
  ice: ['00000000', '00000000', '00000000', '00011000', '00000000', '00000000', '22000011', '22000011'],
  chains: ['00000000', '00000000', '00000000', '10000001', '00000000', '00000000', '00011000', '00000000'],
  enabledBonuses: ['rocket', 'bomb', 'rainbow'],
  enabledCombos: ['rocketRocket', 'rocketBomb', 'bombBomb', 'rainbowBonus'],
  dischargeKinds: ['lightning', 'flash', 'vortex'],
};

describe('очередь анимаций из событий', () => {
  it('модель отрисовки, собранная из событий, совпадает с состоянием движка на всех 20 уровнях', () => {
    let plans = 0;
    for (const level of LEVELS) {
      for (let seed = 1; seed <= 6; seed++) {
        playThrough(level, seed * 7919 + level.id, (plan) => {
          plans++;
          expect(plan.moveMs).toBeLessThanOrEqual(MAX_QUEUE_MS + 0.001);
          for (const op of plan.ops) {
            expect(Number.isFinite(op.at)).toBe(true);
            expect(op.at).toBeGreaterThanOrEqual(0);
          }
        });
      }
    }
    expect(plans).toBeGreaterThan(1000);
  });

  it('препятствия, жёлуди, все бонусы и сочетания, три вида разряда', () => {
    const seen = new Set<string>();
    for (const kind of ['lightning', 'flash', 'vortex'] as const) {
      for (let seed = 1; seed <= 40; seed++) {
        const def = { ...SYNTHETIC, dischargeKinds: [kind] };
        playThrough(def, seed * 31 + 5, (plan) => {
          for (const op of plan.ops) {
            seen.add(op.k);
            if (op.k === 'combo') seen.add(op.combo);
            if (op.k === 'bonus') seen.add(op.bonus);
            if (op.k === 'discharge') seen.add(op.kind);
            if (op.k === 'obstacle') seen.add(op.kind);
          }
          expect(plan.moveMs).toBeLessThanOrEqual(MAX_QUEUE_MS + 0.001);
        });
      }
    }
    for (const k of ['swap', 'clear', 'fall', 'bonus', 'combo', 'discharge', 'obstacle', 'birth', 'hud', 'shake', 'hitPause', 'cascade']) {
      expect(seen.has(k), k).toBe(true);
    }
    for (const k of ['ice', 'crate', 'chain', 'lightning', 'flash', 'vortex', 'rocketH', 'bomb', 'rainbow']) expect(seen.has(k), k).toBe(true);
    for (const k of ['rocketRocket', 'rocketBomb', 'bombBomb']) expect(seen.has(k), k).toBe(true);
  });

  it('простой ход: обмен 160 мс, исчезновение 220 мс, падение 130 + 90·√клеток', () => {
    const level = LEVELS[0];
    let s = createLevel(level, 42);
    const m = modelFromState(s);
    const mv = legalMoves(s).find((x) => x.match && !x.bonus);
    expect(mv).toBeDefined();
    if (!mv) return;
    const r = step(s, { t: 'swap', a: mv.a, b: mv.b });
    s = r.state;
    const plan = buildPlan(m, r.events, { mode: 'normal' });
    const swap = plan.ops.find((o) => o.k === 'swap');
    expect(swap && swap.k === 'swap' && swap.at === 0 && swap.dur === T.swap).toBe(true);
    const clear = plan.ops.find((o) => o.k === 'clear');
    expect(clear && clear.k === 'clear' ? [clear.at, clear.dur] : null).toEqual([160, 220]);
    const falls = plan.ops.filter((o) => o.k === 'fall');
    expect(falls.length).toBeGreaterThan(0);
    for (const f of falls) if (f.k === 'fall') expect(f.dur).toBeCloseTo(fallDuration(f.dist), 5);
    expect(plan.rejected).toBe(false);
  });

  it('отказ: туда и обратно 2 × 140 мс, модель не меняется', () => {
    const s = createLevel(LEVELS[0], 42);
    const m = modelFromState(s);
    const before = Array.from(m.id);
    const legal = legalMoves(s);
    let a = -1;
    for (let i = 0; i + 1 < m.n && a < 0; i++) {
      if (i % m.w < m.w - 1 && !legal.some((x) => x.a === i && x.b === i + 1)) a = i;
    }
    const r = step(s, { t: 'swap', a, b: a + 1 });
    const plan = buildPlan(m, r.events, { mode: 'normal' });
    expect(plan.rejected).toBe(true);
    expect(plan.total).toBe(280);
    expect(Array.from(m.id)).toEqual(before);
  });

  it('разряд: замах 120 мс, пауза удара 80 мс, тряска 14 px / 360 мс; в «меньше движения» — без тряски и пауз', () => {
    const level = LEVELS[0];
    for (const mode of ['normal', 'reduced'] as const) {
      let s = createLevel(level, 7);
      const m = modelFromState(s);
      let found = false;
      for (let turn = 0; turn < 40 && s.status === 0 && !found; turn++) {
        const moves = legalMoves(s).filter((x) => x.match);
        const full = s.charge >= s.level.threshold;
        const r = step(s, { t: full ? 'discharge' : 'swap', a: moves[0].a, b: moves[0].b });
        const plan = buildPlan(m, r.events, { mode });
        s = r.state;
        const d = plan.ops.find((o) => o.k === 'discharge');
        if (d && d.k === 'discharge') {
          found = true;
          const shake = plan.ops.find((o) => o.k === 'shake' && o.event === 'discharge');
          const pause = plan.ops.find((o) => o.k === 'hitPause');
          if (mode === 'normal') {
            expect(d.windup).toBe(120);
            expect(pause && pause.k === 'hitPause' ? pause.dur : 0).toBe(80);
            expect(shake && shake.k === 'shake' ? shake.spec : null).toEqual(SHAKE.discharge);
            expect(shake ? shake.at - d.at : 0).toBe(120);
          } else {
            expect(d.windup).toBe(100);
            expect(shake).toBeUndefined();
            expect(pause).toBeUndefined();
          }
        }
      }
      expect(found).toBe(true);
    }
  });

  it('пауза между ступенями каскада 220 → 140 мс', () => {
    expect([1, 2, 3, 4, 5, 9].map(stepPause)).toEqual([220, 200, 180, 160, 140, 140]);
  });

  it('контур зоны разряда: молния — ряд и столбец, вихрь — квадрат 5×5, вспышка — фишки вида', () => {
    const s = createLevel(LEVELS[11], 3);
    const m = modelFromState(s);
    const center = 2 * m.w + 2;
    const bolt = dischargeZone(m, 'lightning', center, 1);
    expect(bolt.every((c) => c % m.w === 2 || Math.floor(c / m.w) === 2)).toBe(true);
    expect(bolt.length).toBe(13);
    expect(dischargeZone(m, 'vortex', center, 1).length).toBe(25);
    const flash = dischargeZone(m, 'flash', center, 1);
    expect(flash.every((c) => c === center || m.piece[c] === 1)).toBe(true);
  });
});
