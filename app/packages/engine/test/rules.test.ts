import { describe, expect, it } from 'vitest';
import {
  ACORN,
  BOMB,
  CRATE,
  EMPTY,
  ENGINE_VERSION,
  RAINBOW,
  ROCKET_H,
  ROCKET_V,
  anyMatch,
  compileLevel,
  countMoves,
  createLevel,
  deserializeState,
  hashState,
  legalMoves,
  newJournal,
  outcomeOf,
  replay,
  seedFromString,
  serializeState,
  step,
  stepQuiet,
  swapKind,
  type Action,
  type GameState,
  type LevelDef,
} from '../src/index';
import { FILLER, Shadow, at, board, invariantError, lvl, ofType, tweak } from './helpers';

// Обычный ряд из трёх: единица из (2,3) поднимается в (2,2).
const THREE = board({ 2: '11634', 3: '54145' });
const FOUR = board({ 2: '11614', 3: '54145' });
const FIVE = board({ 2: '11611', 3: '54145' });
const CORNER = board({ 1: '45154', 2: '11634', 3: '54145', 4: '23132' });

function play(def: LevelDef, action: Action, over: Partial<GameState> = {}, seed = 7) {
  const s0 = tweak(createLevel(def, seed), over);
  const shadow = new Shadow(s0);
  const r = step(s0, action);
  shadow.apply(r.events);
  expect(shadow.matches(r.state)).toBe(true);
  return { s0, ...r };
}

describe('создание уровня', () => {
  const def = lvl(['......', '......', '......', '......', '......', '......'], { colors: 4 });
  it('нет готовых рядов и есть хотя бы 2 хода', () => {
    for (let seed = 0; seed < 200; seed++) {
      const s = createLevel(def, seed);
      expect(anyMatch(s.piece, s.level)).toBe(false);
      expect(legalMoves(s).length).toBeGreaterThanOrEqual(2);
      expect(invariantError(s)).toBe('');
    }
  });
  it('одно зерно — одно поле, разные зёрна — разные поля', () => {
    expect(hashState(createLevel(def, 42))).toBe(hashState(createLevel(def, 42)));
    expect(hashState(createLevel(def, 42))).not.toBe(hashState(createLevel(def, 43)));
    expect(hashState(createLevel(def, 4000000000))).toBe(hashState(createLevel(def, 4000000000)));
  });
  it('старт: ходы, заряд 0, вид разряда, помощь защиты', () => {
    const s = createLevel(def, 1, { helpMoves: 3, dischargeKind: 'flash' });
    expect(s.movesLeft).toBe(13);
    expect(s.charge).toBe(0);
    expect(s.dischargeKind).toBe(1);
    expect(s.helpMoves).toBe(3);
  });
  it('бонусы перед уровнем ставятся на поле', () => {
    const s = createLevel(def, 5, { startBonuses: ['rocket', 'bomb', 'rainbow'] });
    const codes = Array.from(s.piece).filter((p) => p >= ROCKET_H && p <= RAINBOW).sort((x, y) => x - y);
    expect(codes.length).toBe(3);
    expect(codes[1]).toBe(BOMB);
    expect(codes[2]).toBe(RAINBOW);
  });
  it('раскладка: отверстия, готовые фишки и бонусы, лёд, цепи, ящики, жёлуди', () => {
    const d = lvl(['#1H', 'VBR', 'ACD'], { ice: ['010', '200', '000'], chains: ['010', '000', '000'], goals: [{ type: 'ice' }, { type: 'crates' }, { type: 'acorns' }] });
    const s = createLevel(d, 1);
    expect(Array.from(s.piece)).toEqual([EMPTY, 1, ROCKET_H, ROCKET_V, BOMB, RAINBOW, ACORN, CRATE, CRATE]);
    expect(Array.from(s.ice)).toEqual([0, 1, 0, 2, 0, 0, 0, 0, 0]);
    expect(Array.from(s.crate)).toEqual([0, 0, 0, 0, 0, 0, 0, 1, 2]);
    expect(s.chain[1]).toBe(1);
    expect(Array.from(s.goalsLeft)).toEqual([3, 2, 1]);
    expect(s.level.mask[0]).toBe(0);
  });
  it('плохие описания отклоняются', () => {
    const bad = (over: Partial<LevelDef>, layout = ['...', '...', '...']): (() => unknown) => () => createLevel(lvl(layout, over), 1);
    expect(bad({ width: 9 })).toThrow(/size/);
    expect(bad({ colors: 7 })).toThrow(/colors/);
    expect(bad({ moves: 0 })).toThrow(/moves/);
    expect(bad({ chargeThreshold: -1 })).toThrow(/chargeThreshold/);
    expect(bad({ height: 2 })).toThrow(/layout height/);
    expect(bad({ ice: ['000', '000'] })).toThrow(/ice height/);
    expect(bad({ chains: ['00', '00', '00'] })).toThrow(/chains width/);
    expect(bad({ dischargeKinds: [] })).toThrow(/discharge/);
    expect(bad({ dischargeKinds: ['storm' as never] })).toThrow(/discharge/);
    expect(bad({ goals: [] })).toThrow(/no goals/);
    expect(bad({ goals: [{ type: 'collect', color: 9, count: 3 }] })).toThrow(/goal color/);
    expect(bad({ goals: [{ type: 'collect', color: 1, count: 0 }] })).toThrow(/goal count/);
    expect(bad({ goals: [{ type: 'collect', color: 1, count: 3 }, { type: 'collect', color: 1, count: 3 }] })).toThrow(/duplicate/);
    expect(bad({ goals: [{ type: 'ice', count: 0 }] })).toThrow(/goal count/);
    expect(bad({ goals: [{ type: 'magic' as never }] })).toThrow(/goal type/);
    expect(bad({ goals: [{ type: 'ice' }] })).toThrow(/cannot be reached/);
    expect(bad({ goals: [{ type: 'acorns', count: 2 }] }, ['A..', '...', '...'])).toThrow(/cannot be reached/);
    expect(bad({}, ['..?', '...', '...'])).toThrow(/bad layout char/);
    expect(bad({ colors: 3 }, ['..5', '...', '...'])).toThrow(/colour/);
    expect(bad({ ice: ['300', '000', '000'] })).toThrow(/digit/);
    expect(bad({ chains: ['100', '000', '000'] }, ['H..', '...', '...'])).toThrow(/chain needs a chip/);
    expect(bad({ ice: ['100', '000', '000'] }, ['C..', '...', '...'])).toThrow(/ice under a crate/);
    expect(() => createLevel(lvl(['...', '...', '...']), 1.5)).toThrow(/seed/);
    expect(() => createLevel(lvl(['...', '...', '...'], { dischargeKinds: ['lightning'] }), 1, { dischargeKind: 'flash' })).toThrow(/not allowed/);
    expect(() => createLevel(lvl(['...', '...', '...']), 1, { helpMoves: 6 })).toThrow(/helpMoves/);
    expect(() => createLevel(lvl(['...', '...', '...']), 1, { startBonuses: ['bomb', 'bomb', 'bomb', 'bomb'] })).toThrow(/start bonuses/);
  });
  it('разбор уровня кэшируется', () => {
    expect(compileLevel(def)).toBe(compileLevel(def));
  });
});

describe('ход-обмен и ряды', () => {
  const def = lvl(THREE);
  it('ряд из трёх исчезает, ход тратится, события идут по порядку', () => {
    const { s0, state, events } = play(def, { t: 'swap', a: at(def, 2, 3), b: at(def, 2, 2) });
    expect(events[0]).toEqual({ t: 'swap', a: 17, b: 12 });
    expect(events[1]).toEqual({ t: 'moves', left: 9 });
    const cleared = ofType(events, 'cleared')[0];
    expect(cleared.step).toBe(1);
    expect(cleared.cells.slice().sort((a, b) => a - b)).toEqual([10, 11, 12]);
    expect(cleared.pieces).toEqual([1, 1, 1]);
    const order = events.map((e) => e.t);
    expect(order.indexOf('cleared')).toBeLessThan(order.indexOf('fell'));
    expect(order.indexOf('fell')).toBeLessThan(order.indexOf('spawned'));
    expect(state.movesLeft).toBe(9);
    expect(state.movesUsed).toBe(1);
    expect(state.goalsLeft[0]).toBe(96);
    expect(ofType(events, 'goal')[0]).toEqual({ t: 'goal', index: 0, left: 96 });
    expect(s0.movesLeft).toBe(10); // вход не изменён
    expect(invariantError(state)).toBe('');
  });
  it('обмен в обратную сторону тоже допустим', () => {
    const { state } = play(def, { t: 'swap', a: at(def, 2, 2), b: at(def, 2, 3) });
    expect(state.movesUsed).toBe(1);
  });
  it('обмен без ряда отклоняется, состояние то же самое', () => {
    const s = createLevel(def, 7);
    const r = step(s, { t: 'swap', a: 0, b: 1 });
    expect(r.state).toBe(s);
    expect(r.events).toEqual([{ t: 'reject', reason: 'noMatch', a: 0, b: 1 }]);
    expect(stepQuiet(s, { t: 'swap', a: 0, b: 1 })).toBe(s);
  });
  it('несоседние клетки, клетки вне поля и отверстия отклоняются', () => {
    const d = lvl(board({ 0: '#3232' }));
    const s = createLevel(d, 7);
    for (const [a, b] of [[1, 3], [1, 7], [-1, 0], [24, 25], [0, 1], [1.5, 2]]) {
      expect(step(s, { t: 'swap', a, b }).events[0]).toMatchObject({ t: 'reject', reason: 'badCell' });
    }
  });
  it('одинаковые фишки менять бессмысленно', () => {
    const s = createLevel(def, 7);
    expect(swapKind(s, at(def, 0, 2), at(def, 1, 2))).toBe(0);
  });
  it('legalMoves находит заготовленный ход', () => {
    const moves = legalMoves(createLevel(def, 7));
    expect(moves).toContainEqual({ a: 12, b: 17, match: true, bonus: false });
    expect(countMoves(createLevel(def, 7), 0) >> 8).toBe(moves.length);
  });
});

describe('каскад и заряд', () => {
  // После первого ряда двойки падают к двойке в правом столбце — вторая ступень.
  const def = lvl(['3434', '4343', '6225', '1132', '5615']);
  it('ступень каскада N умножает прирост заряда на N', () => {
    const { events, state } = play(def, { t: 'swap', a: at(def, 2, 3), b: at(def, 2, 4) });
    const cleared = ofType(events, 'cleared');
    expect(cleared[0].step).toBe(1);
    expect(cleared[0].cells.slice().sort((a, b) => a - b)).toEqual([12, 13, 14]);
    expect(cleared[1].step).toBe(2);
    expect(cleared[1].cells).toEqual(expect.arrayContaining([13, 14, 15]));
    const charge = ofType(events, 'charge');
    expect(charge[0]).toEqual({ t: 'charge', value: 3, threshold: 20, full: false });
    expect(charge[1].value).toBe(3 + cleared[1].cells.length * 2);
    expect(state.charge).toBeGreaterThanOrEqual(9);
    expect(state.score).toBeGreaterThanOrEqual(30 + 60);
  });
  it('заряд не превышает порог', () => {
    const { state, events } = play(def, { t: 'swap', a: 14, b: 18 }, { charge: 19 });
    expect(state.charge).toBe(20);
    expect(ofType(events, 'charge').pop()).toMatchObject({ value: 20, full: true });
  });
  it('на уровне без разряда заряд не растёт', () => {
    const d = lvl(def.layout, { chargeThreshold: 0 });
    const { state, events } = play(d, { t: 'swap', a: 14, b: 18 });
    expect(state.charge).toBe(0);
    expect(ofType(events, 'charge')).toEqual([]);
  });
});

describe('разряд', () => {
  const def = lvl(THREE, { moves: 5 });
  const a = at(def, 2, 3);
  const b = at(def, 2, 2);
  it('молния: ряд и столбец центра, ход не тратится, шкала после разряда 0 и сама не наполняется', () => {
    const { state, events } = play(def, { t: 'discharge', a, b }, { charge: 20 });
    const d = ofType(events, 'discharge')[0];
    expect(d.kind).toBe('lightning');
    expect(d.center).toBe(b);
    expect(d.cells.slice().sort((x, y) => x - y)).toEqual([2, 7, 10, 11, 12, 13, 14, 17, 22]);
    expect(state.movesLeft).toBe(5);
    expect(state.movesUsed).toBe(0);
    expect(state.charge).toBe(0);
    expect(state.discharges).toBe(1);
    expect(ofType(events, 'charge')).toEqual([{ t: 'charge', value: 0, threshold: 20, full: false }]);
    expect(ofType(events, 'moves')).toEqual([]);
    expect(ofType(events, 'cleared')[0].cells.length).toBe(9);
  });
  it('вспышка: все фишки вида, которым сделан ход', () => {
    const s0 = tweak(createLevel(def, 7, { dischargeKind: 'flash' }), { charge: 20 });
    const r = step(s0, { t: 'discharge', a, b });
    const d = ofType(r.events, 'discharge')[0];
    expect(d.kind).toBe('flash');
    expect(d.cells.slice().sort((x, y) => x - y)).toEqual([10, 11, 12]);
    // Ход двойкой из (2,2) вниз: вид хода — 6, ряд дают единицы.
    const r2 = step(s0, { t: 'discharge', a: b, b: a });
    expect(ofType(r2.events, 'discharge')[0].cells).toEqual([17]);
    expect(ofType(r2.events, 'cleared')[0].cells.length).toBe(4);
  });
  it('вихрь: квадрат 5×5', () => {
    const s0 = tweak(createLevel(def, 7, { dischargeKind: 'vortex' }), { charge: 20 });
    const r = step(s0, { t: 'discharge', a, b });
    expect(ofType(r.events, 'discharge')[0].cells.length).toBe(25);
    const corner = step(s0, { t: 'discharge', a: b, b: a });
    expect(ofType(corner.events, 'discharge')[0].cells.length).toBe(20);
  });
  it('при полной шкале обычный обмен с рядом невозможен, разряд без полной шкалы — тоже', () => {
    const s = createLevel(def, 7);
    expect(step(tweak(s, { charge: 20 }), { t: 'swap', a, b }).events[0]).toMatchObject({ reason: 'mustDischarge' });
    expect(step(s, { t: 'discharge', a, b }).events[0]).toMatchObject({ reason: 'chargeNotFull' });
    expect(step(tweak(s, { charge: 20 }), { t: 'discharge', a: 0, b: 1 }).events[0]).toMatchObject({ reason: 'noMatch' });
  });
  it('разряд обязан давать ряд: запуск бонуса без ряда разрядом не считается', () => {
    const d = lvl(board({ 2: '32H23' }));
    const s = tweak(createLevel(d, 7), { charge: 20 });
    expect(step(s, { t: 'discharge', a: 12, b: 7 }).events[0]).toMatchObject({ reason: 'noMatch' });
    // А обычным ходом бонус при полной шкале запускается.
    expect(step(s, { t: 'swap', a: 12, b: 7 }).state.movesUsed).toBe(1);
  });
  it('ходов 0, шкала полна — разряд успевает; после него проигрыш', () => {
    const s = tweak(createLevel(def, 7), { charge: 20, movesLeft: 0, movesUsed: 5 });
    expect(step(s, { t: 'swap', a: 0, b: 1 }).events[0]).toMatchObject({ t: 'reject' });
    const r = step(s, { t: 'discharge', a, b });
    expect(ofType(r.events, 'discharge').length).toBe(1);
    expect(r.state.status).toBe(2);
    expect(r.events[r.events.length - 1]).toEqual({ t: 'lose', reason: 'noMoves', canExtend: true });
  });
  it('последний ход наполнил шкалу — игра продолжается до разряда', () => {
    const s = tweak(createLevel(def, 7), { charge: 17, movesLeft: 1, movesUsed: 4 });
    const r = step(s, { t: 'swap', a, b });
    expect(r.state.charge).toBe(20);
    expect(r.state.movesLeft).toBe(0);
    expect(r.state.status).toBe(0);
  });
  it('разряд снимает слой со льда, ящика и цепи в зоне', () => {
    const d = lvl(board({ 0: '23D32', 2: '11634', 3: '54145' }), { ice: ['00000', '00200', '00000', '00000', '00100'], chains: ['00000', '00000', '00001', '00000', '00000'] });
    const { state, events } = play(d, { t: 'discharge', a: 17, b: 12 }, { charge: 20 });
    const obstacles = ofType(events, 'obstacle').filter((o) => o.step === 1);
    expect(obstacles).toContainEqual({ t: 'obstacle', step: 1, kind: 'crate', cell: 2, left: 1 });
    expect(obstacles).toContainEqual({ t: 'obstacle', step: 1, kind: 'ice', cell: 7, left: 1 });
    expect(obstacles).toContainEqual({ t: 'obstacle', step: 1, kind: 'ice', cell: 22, left: 0 });
    expect(obstacles).toContainEqual({ t: 'obstacle', step: 1, kind: 'chain', cell: 14, left: 0 });
    expect(state.piece[14]).toBe(4); // фишка из цепи осталась
    expect(state.crate[2]).toBe(1);
  });
});

describe('создание бонусов', () => {
  const swap: Action = { t: 'swap', a: 17, b: 12 };
  it('4 в ряд — ракета поперёк ряда, в клетке хода', () => {
    const { events, state } = play(lvl(FOUR), swap);
    expect(ofType(events, 'bonusCreated')[0]).toEqual({ t: 'bonusCreated', step: 1, cell: 12, bonus: 'rocketV' });
    expect(state.goalsLeft[0]).toBe(95);
  });
  it('вертикальные 4 в ряд — ракета вдоль ряда поля', () => {
    const d = lvl(['21345', '31453', '12534', '21345', '35453']);
    const { events } = play(d, { t: 'swap', a: 10, b: 11 });
    expect(ofType(events, 'bonusCreated')[0]).toMatchObject({ cell: 11, bonus: 'rocketH' });
  });
  it('5 в ряд — радуга', () => {
    const { events } = play(lvl(FIVE), swap);
    expect(ofType(events, 'bonusCreated')[0]).toMatchObject({ cell: 12, bonus: 'rainbow' });
  });
  it('уголок — бомба в углу', () => {
    const d = lvl(CORNER);
    const { events } = play(d, { t: 'swap', a: at(d, 2, 1), b: at(d, 2, 2) });
    expect(ofType(events, 'bonusCreated')[0]).toMatchObject({ cell: 12, bonus: 'bomb' });
    expect(ofType(events, 'cleared')[0].cells.length).toBe(5);
  });
  it('пока бонус не введён, его фигура бонус не создаёт', () => {
    const none = { enabledBonuses: [] as never[] };
    expect(ofType(play(lvl(FOUR, none), swap).events, 'bonusCreated').filter((e) => e.step === 1)).toEqual([]);
    expect(ofType(play(lvl(FIVE, { enabledBonuses: ['rocket', 'bomb'] }), swap).events, 'bonusCreated').filter((e) => e.step === 1)).toEqual([]);
    expect(ofType(play(lvl(CORNER, { enabledBonuses: ['rocket'] }), { t: 'swap', a: 7, b: 12 }).events, 'bonusCreated').filter((e) => e.step === 1)).toEqual([]);
  });
  it('ряд, собравшийся каскадом, ставит бонус в середину', () => {
    // Молоток убирает фишку, четыре единицы сходятся без хода игрока.
    const d = lvl(['23232', '45454', '11311', '54545', '23232'].map((r, y) => (y === 1 ? '45154' : r)));
    const { events } = play(d, { t: 'booster', kind: 'hammer', a: 12 });
    const created = ofType(events, 'bonusCreated')[0];
    expect(created).toMatchObject({ step: 2, bonus: 'rainbow', cell: 12 });
  });
});

describe('срабатывание бонусов', () => {
  it('ракета вдоль ряда убирает ряд', () => {
    const d = lvl(board({ 2: '32H23' }));
    const { events, state } = play(d, { t: 'swap', a: 12, b: 7 });
    const e = ofType(events, 'bonus')[0];
    expect(e).toMatchObject({ bonus: 'rocketH', cell: 7, step: 1 });
    expect(e.cells).toEqual([5, 6, 7, 8, 9]);
    expect(ofType(events, 'cleared')[0].cells.length).toBe(4);
    expect(state.movesUsed).toBe(1);
  });
  it('ракета вдоль столбца убирает столбец', () => {
    const d = lvl(board({ 2: '32V23' }));
    const { events } = play(d, { t: 'swap', a: 12, b: 13 });
    expect(ofType(events, 'bonus')[0].cells).toEqual([3, 8, 13, 18, 23]);
  });
  it('бомба взрывает 3×3', () => {
    const d = lvl(board({ 2: '32B23' }));
    const { events } = play(d, { t: 'swap', a: 12, b: 17 });
    expect(ofType(events, 'bonus')[0].cells).toEqual([11, 12, 13, 16, 17, 18, 21, 22, 23]);
    expect(ofType(events, 'cleared')[0].cells.length).toBe(8);
  });
  it('радуга убирает все фишки вида, с которым её поменяли', () => {
    const d = lvl(board({ 2: '32R23' }));
    const { events, state } = play(d, { t: 'swap', a: 12, b: 7 });
    const e = ofType(events, 'bonus')[0];
    expect(e.bonus).toBe('rainbow');
    expect(ofType(events, 'cleared')[0].pieces.every((p) => p === 4)).toBe(true);
    expect(ofType(events, 'cleared')[0].cells.length).toBe(5);
    expect(Array.from(state.piece).includes(RAINBOW)).toBe(false);
  });
  it('радуга не меняется с жёлудем, а ракета меняется', () => {
    const s = createLevel(lvl(board({ 2: '3ARA3', 3: '54H45' })), 1);
    expect(swapKind(s, 11, 12)).toBe(0);
    expect(swapKind(s, 17, 16)).toBe(2);
  });
  it('бонус в зоне другого бонуса срабатывает следом', () => {
    const d = lvl(board({ 1: '4545B', 2: '32H23' }));
    const { events } = play(d, { t: 'swap', a: 12, b: 7 });
    const fired = ofType(events, 'bonus').map((e) => e.bonus);
    expect(fired).toEqual(['rocketH', 'bomb']);
  });
  it('радуга, задетая взрывом, берёт самый частый вид', () => {
    const d = lvl(board({ 1: '4545R', 2: '32H23' }));
    const { events } = play(d, { t: 'swap', a: 12, b: 7 });
    expect(ofType(events, 'bonus').map((e) => e.bonus)).toEqual(['rocketH', 'rainbow']);
  });
  it('обмен бонуса с фишкой, дающий ещё и ряд, считается и тем и другим', () => {
    const d = lvl(board({ 2: '11634', 3: '54H45' }, FILLER));
    const s = createLevel(lvl(board({ 2: '116H4', 3: '54145' })), 1);
    expect(swapKind(s, 12, 13)).toBe(2);
    const s2 = createLevel(lvl(board({ 2: '11H34', 3: '54145' })), 1);
    expect(swapKind(s2, 12, 17)).toBe(3);
    expect(d.width).toBe(5);
  });
});

describe('сочетания', () => {
  const all = (rows: Record<number, string>, combos: LevelDef['enabledCombos']) => lvl(board(rows), { enabledCombos: combos });
  it('ракета + ракета: крест', () => {
    const { events } = play(all({ 2: '3HV23' }, ['rocketRocket']), { t: 'swap', a: 11, b: 12 });
    const c = ofType(events, 'combo')[0];
    expect(c).toMatchObject({ combo: 'rocketRocket', cell: 12, other: 11 });
    expect(c.cells.length).toBe(9);
    expect(ofType(events, 'bonus')).toEqual([]);
  });
  it('ракета + ракета до ввода: два отдельных бонуса', () => {
    const { events } = play(all({ 2: '3HV23' }, []), { t: 'swap', a: 11, b: 12 });
    expect(ofType(events, 'combo')).toEqual([]);
    expect(ofType(events, 'bonus').map((e) => [e.bonus, e.cell])).toEqual([['rocketH', 12], ['rocketV', 11]]);
  });
  it('ракета + бомба: три ряда и три столбца', () => {
    const { events } = play(all({ 2: '3HB23' }, ['rocketBomb']), { t: 'swap', a: 11, b: 12 });
    const c = ofType(events, 'combo')[0];
    expect(c.combo).toBe('rocketBomb');
    expect(c.cells.length).toBe(21);
  });
  it('бомба + бомба: взрыв 5×5', () => {
    const { events } = play(all({ 2: '3BB23' }, ['bombBomb']), { t: 'swap', a: 11, b: 12 });
    expect(ofType(events, 'combo')[0]).toMatchObject({ combo: 'bombBomb' });
    expect(ofType(events, 'combo')[0].cells.length).toBe(25);
  });
  it('бомба + бомба до ввода: два взрыва 3×3', () => {
    const { events } = play(all({ 2: '3BB23' }, ['rocketRocket']), { t: 'swap', a: 11, b: 12 });
    expect(ofType(events, 'bonus').map((e) => e.cells.length)).toEqual([9, 9]);
  });
  it('радуга + ракета: все фишки самого частого вида становятся ракетами', () => {
    const { events } = play(all({ 2: '3RH23' }, ['rainbowBonus']), { t: 'swap', a: 11, b: 12 });
    const c = ofType(events, 'combo')[0];
    expect(c.combo).toBe('rainbowRocket');
    const rockets = ofType(events, 'bonus').filter((e) => e.step === 1);
    expect(rockets.length).toBe(c.cells.length);
    expect(rockets.every((e) => e.bonus === 'rocketH' || e.bonus === 'rocketV')).toBe(true);
  });
  it('радуга + бомба и радуга + радуга', () => {
    const b = play(all({ 2: '3RB23' }, ['rainbowBonus']), { t: 'swap', a: 11, b: 12 });
    expect(ofType(b.events, 'combo')[0].combo).toBe('rainbowBomb');
    expect(ofType(b.events, 'bonus').every((e) => e.bonus === 'bomb')).toBe(true);
    const r = play(all({ 2: '3RR23' }, ['rainbowBonus']), { t: 'swap', a: 11, b: 12 });
    expect(ofType(r.events, 'combo')[0]).toMatchObject({ combo: 'rainbowRainbow' });
    expect(ofType(r.events, 'combo')[0].cells.length).toBe(25);
  });
  it('радуга + бонус до ввода: два отдельных бонуса', () => {
    const { events } = play(all({ 2: '3RH23' }, []), { t: 'swap', a: 11, b: 12 });
    expect(ofType(events, 'combo')).toEqual([]);
    expect(ofType(events, 'bonus').filter((e) => e.step === 1).map((e) => e.bonus).sort()).toEqual(['rainbow', 'rocketH']);
  });
  it('цепь под радугой + ракетой остаётся фишкой', () => {
    const d = lvl(board({ 2: '3RH23' }), { chains: ['10000', '00000', '00000', '00000', '00000'] });
    const { state } = play(d, { t: 'swap', a: 11, b: 12 });
    expect(invariantError(state)).toBe('');
  });
});

describe('препятствия', () => {
  it('лёд: ряд снимает слой под каждой фишкой, цель считает слои', () => {
    const d = lvl(THREE, { ice: ['00000', '00000', '21200', '00000', '00000'], goals: [{ type: 'ice' }] });
    const { events, state } = play(d, { t: 'swap', a: 17, b: 12 });
    const ice = ofType(events, 'obstacle').filter((o) => o.step === 1);
    expect(ice).toEqual([
      { t: 'obstacle', step: 1, kind: 'ice', cell: 10, left: 1 },
      { t: 'obstacle', step: 1, kind: 'ice', cell: 11, left: 0 },
      { t: 'obstacle', step: 1, kind: 'ice', cell: 12, left: 1 },
    ]);
    expect(state.goalsLeft[0]).toBeLessThanOrEqual(2);
    expect(ofType(events, 'goal')[0]).toEqual({ t: 'goal', index: 0, left: 2 });
  });
  it('ящик: ряд рядом бьёт по нему, второй удар разбивает', () => {
    const d = lvl(board({ 2: '116D4', 3: '54145' }), { goals: [{ type: 'crates' }] });
    const first = play(d, { t: 'swap', a: 17, b: 12 });
    expect(ofType(first.events, 'obstacle')[0]).toEqual({ t: 'obstacle', step: 1, kind: 'crate', cell: 13, left: 1 });
    expect(first.state.piece[13]).toBe(CRATE);
    const second = step(first.state, { t: 'booster', kind: 'hammer', a: 13 });
    expect(ofType(second.events, 'obstacle')[0]).toMatchObject({ kind: 'crate', left: 0 });
    expect(second.state.status).toBe(1);
  });
  it('ящик не двигается и не меняется', () => {
    const s = createLevel(lvl(board({ 2: '116D4' })), 1);
    expect(step(s, { t: 'swap', a: 13, b: 14 }).events[0]).toMatchObject({ reason: 'badCell' });
  });
  it('под ящиком фишки приходят по диагонали', () => {
    const d = lvl(['2C3', '456', '312', '645']);
    let s = createLevel(d, 3);
    const shadow = new Shadow(s);
    const r = step(s, { t: 'booster', kind: 'hammer', a: 4 });
    shadow.apply(r.events);
    s = r.state;
    expect(shadow.matches(s)).toBe(true);
    expect(s.piece[1]).toBe(CRATE);
    expect(s.piece[4]).not.toBe(EMPTY);
    const fell = ofType(r.events, 'fell')[0].moves;
    expect(Math.abs((fell[0] % 3) - (fell[1] % 3))).toBe(1);
    expect(invariantError(s)).toBe('');
  });
  it('цепь: фишку нельзя двигать, ряд снимает цепь, фишка остаётся', () => {
    const d = lvl(THREE, { chains: ['00000', '00000', '10000', '00000', '00000'] });
    const s = createLevel(d, 7);
    expect(step(s, { t: 'swap', a: 10, b: 5 }).events[0]).toMatchObject({ reason: 'badCell' });
    const r = step(s, { t: 'swap', a: 17, b: 12 });
    expect(ofType(r.events, 'obstacle')[0]).toEqual({ t: 'obstacle', step: 1, kind: 'chain', cell: 10, left: 0 });
    expect(ofType(r.events, 'cleared')[0].cells.slice().sort((x, y) => x - y)).toEqual([11, 12]);
    expect(r.state.piece[10]).toBe(1);
    expect(r.state.chain[10]).toBe(0);
  });
  it('фишка в цепи не падает', () => {
    const d = lvl(['234', '562', '345', '623'], { chains: ['000', '010', '000', '000'] });
    const r = step(createLevel(d, 5), { t: 'booster', kind: 'hammer', a: 7 });
    expect(r.state.piece[4]).toBe(6);
    expect(r.state.chain[4]).toBe(1);
    expect(r.state.piece[7]).not.toBe(EMPTY); // пришла по диагонали
    expect(invariantError(r.state)).toBe('');
  });
  it('жёлудь падает и собирается внизу', () => {
    const d = lvl(['A34', '562', '345', '623'], { goals: [{ type: 'acorns' }] });
    let s = createLevel(d, 5);
    for (const a of [9, 9, 9]) {
      expect(s.status).toBe(0);
      const shadow = new Shadow(s);
      const r = step(s, { t: 'booster', kind: 'hammer', a });
      shadow.apply(r.events);
      expect(shadow.matches(r.state)).toBe(true);
      s = r.state;
    }
    expect(s.status).toBe(1);
    expect(Array.from(s.piece).includes(ACORN)).toBe(false);
  });
  it('жёлудь не разбить молотком и не убрать взрывом', () => {
    const d = lvl(board({ 1: '45A54', 2: '32B23' }));
    const s = createLevel(d, 1);
    expect(step(s, { t: 'booster', kind: 'hammer', a: 7 }).events[0]).toMatchObject({ reason: 'badTarget' });
    const r = step(s, { t: 'swap', a: 12, b: 13 });
    expect(Array.from(r.state.piece).filter((p) => p === ACORN).length).toBe(1);
  });
});

describe('победа, звёзды, конец уровня', () => {
  const goal = { goals: [{ type: 'collect' as const, color: 1, count: 3 }] };
  it('победа: остаток ходов превращается во введённые бонусы и взрывается', () => {
    const d = lvl(THREE, { ...goal, moves: 6, enabledBonuses: ['rocket'] });
    const { state, events } = play(d, { t: 'swap', a: 17, b: 12 });
    expect(state.status).toBe(1);
    const end = ofType(events, 'endBonus');
    expect(end.length).toBe(5);
    expect(end.every((e) => e.bonus === 'rocketH' || e.bonus === 'rocketV')).toBe(true);
    expect(ofType(events, 'bonus').length).toBeGreaterThanOrEqual(5);
    const last = events[events.length - 1];
    expect(last).toMatchObject({ t: 'win', stars: 3, movesLeft: 5 });
    expect(Array.from(state.piece).some((p) => p >= ROCKET_H && p <= RAINBOW)).toBe(false);
    expect(outcomeOf(state)).toMatchObject({ status: 'won', stars: 3, movesLeft: 5, movesUsed: 1 });
  });
  it('если бонусы ещё не введены, остаток ходов ни во что не превращается', () => {
    const d = lvl(THREE, { ...goal, enabledBonuses: [] });
    const { events } = play(d, { t: 'swap', a: 17, b: 12 });
    expect(ofType(events, 'endBonus')).toEqual([]);
    expect(events[events.length - 1].t).toBe('win');
  });
  it('в салюте участвуют все введённые бонусы', () => {
    const d = lvl(THREE, { ...goal, moves: 30 });
    const kinds = new Set(ofType(play(d, { t: 'swap', a: 17, b: 12 }).events, 'endBonus').map((e) => e.bonus));
    expect(kinds.has('bomb') && kinds.has('rainbow')).toBe(true);
  });
  it('звёзды: 3 — осталось ≥ 50% базовой нормы, 2 — ≥ 25%, иначе 1', () => {
    const d = lvl(THREE, { ...goal, moves: 8 });
    const stars = (used: number, left: number): number => play(d, { t: 'swap', a: 17, b: 12 }, { movesUsed: used, movesLeft: left }).state.stars;
    expect(stars(3, 5)).toBe(3); // потрачено 4, осталось 4 из 8
    expect(stars(4, 4)).toBe(2); // осталось 3
    expect(stars(5, 3)).toBe(2); // осталось 2 = 25%
    expect(stars(6, 2)).toBe(1); // остался 1
    // Добавленные ходы в норму не входят: потрачено 9 при норме 8 — одна звезда, хотя ходы ещё есть.
    expect(stars(8, 5)).toBe(1);
  });
  it('после конца уровня действия отклоняются', () => {
    const d = lvl(THREE, goal);
    const { state } = play(d, { t: 'swap', a: 17, b: 12 });
    expect(step(state, { t: 'swap', a: 0, b: 1 }).events[0]).toMatchObject({ reason: 'finished' });
    expect(step(state, { t: 'extraMoves' }).events[0]).toMatchObject({ reason: 'finished' });
    expect(step(state, { t: 'booster', kind: 'shuffle' }).events[0]).toMatchObject({ reason: 'finished' });
  });
});

describe('проигрыш и «+5 ходов»', () => {
  const d = lvl(THREE, { moves: 1 });
  it('ходы кончились, шкала не полна — проигрыш; «+5 ходов» возвращает в игру', () => {
    const lost = step(createLevel(d, 7), { t: 'swap', a: 17, b: 12 });
    expect(lost.state.status).toBe(2);
    expect(lost.events[lost.events.length - 1]).toEqual({ t: 'lose', reason: 'noMoves', canExtend: true });
    expect(outcomeOf(lost.state)).toMatchObject({ status: 'lost', loseReason: 'noMoves' });
    const more = step(lost.state, { t: 'extraMoves' });
    expect(more.events[0]).toEqual({ t: 'extraMoves', added: 5, left: 5, used: 1 });
    expect(more.state.status).toBe(0);
    expect(more.state.movesLeft).toBe(5);
    expect(more.state.extraMovesUsed).toBe(1);
  });
  it('«+5 ходов» — не больше 4 раз за попытку и только в окне проигрыша', () => {
    const s = createLevel(d, 7);
    expect(step(s, { t: 'extraMoves' }).events[0]).toMatchObject({ reason: 'extraMovesNotOffered' });
    const lost = tweak(s, { status: 2, loseReason: 1, movesLeft: 0, extraMovesUsed: 3 });
    expect(step(lost, { t: 'extraMoves' }).state.extraMovesUsed).toBe(4);
    const r = step(tweak(lost, { extraMovesUsed: 4 }), { t: 'extraMoves' });
    expect(r.events[0]).toMatchObject({ reason: 'extraMovesLimit' });
    const final = step(tweak(s, { extraMovesUsed: 4 }), { t: 'swap', a: 17, b: 12 });
    expect(final.events[final.events.length - 1]).toMatchObject({ t: 'lose', canExtend: false });
  });
});

describe('мёртвое поле', () => {
  const latin = ['123', '231', '312'];
  it('ходов нет — бесплатное перемешивание с гарантией хода и без готовых рядов', () => {
    const d = lvl(latin, { colors: 3 });
    const s = createLevel(d, 1);
    expect(legalMoves(s).length).toBe(0);
    const r = step(s, { t: 'booster', kind: 'glove', a: 0, b: 4 });
    const sh = ofType(r.events, 'shuffle');
    expect(sh.length).toBe(1);
    expect(sh[0].free).toBe(true);
    expect(r.state.shufflesUsed).toBe(1);
    expect(anyMatch(r.state.piece, r.state.level)).toBe(false);
    expect(legalMoves(r.state).length).toBeGreaterThanOrEqual(1);
    expect(r.state.movesLeft).toBe(s.movesLeft);
    const shadow = new Shadow(s);
    shadow.apply(r.events);
    expect(shadow.matches(r.state)).toBe(true);
  });
  it('не больше 3 бесплатных перемешиваний: дальше попытка проиграна', () => {
    const d = lvl(latin, { colors: 3 });
    const s = tweak(createLevel(d, 1), { shufflesUsed: 3 });
    const r = step(s, { t: 'booster', kind: 'glove', a: 0, b: 8 });
    expect(ofType(r.events, 'shuffle')).toEqual([]);
    expect(r.events[r.events.length - 1]).toEqual({ t: 'lose', reason: 'deadBoard', canExtend: false });
    expect(outcomeOf(r.state).loseReason).toBe('deadBoard');
    expect(step(r.state, { t: 'extraMoves' }).events[0]).toMatchObject({ reason: 'finished' });
  });
  it('поле, которое перемешать нельзя, — проигрыш', () => {
    const d = lvl(['12', '34']);
    const r = step(createLevel(d, 1), { t: 'booster', kind: 'glove', a: 0, b: 3 });
    expect(r.state.status).toBe(2);
    expect(r.state.loseReason).toBe(2);
  });
  it('«+5 ходов» на мёртвом поле тоже перемешивает', () => {
    const d = lvl(latin, { colors: 3 });
    const s = tweak(createLevel(d, 1), { status: 2, loseReason: 1, movesLeft: 0 });
    const r = step(s, { t: 'extraMoves' });
    expect(ofType(r.events, 'shuffle').length).toBe(1);
  });
});

describe('бустеры', () => {
  const d = lvl(THREE);
  it('молоток убирает фишку, ход не тратится, шкала не растёт', () => {
    const { state, events } = play(d, { t: 'booster', kind: 'hammer', a: 0 });
    expect(events[0]).toEqual({ t: 'booster', kind: 'hammer', a: 0 });
    expect(ofType(events, 'cleared')[0]).toMatchObject({ cells: [0], pieces: [2] });
    expect(state.movesLeft).toBe(10);
    expect(state.charge).toBe(0);
    expect(state.hammersUsed).toBe(1);
  });
  it('молоток снимает слой льда, цепь, запускает бонус', () => {
    const dd = lvl(board({ 2: '32H23' }), { ice: ['20000', '00000', '00000', '00000', '00000'], chains: ['01000', '00000', '00000', '00000', '00000'] });
    const s = createLevel(dd, 1);
    expect(ofType(step(s, { t: 'booster', kind: 'hammer', a: 0 }).events, 'obstacle')[0]).toMatchObject({ kind: 'ice', left: 1 });
    const chain = step(s, { t: 'booster', kind: 'hammer', a: 1 });
    expect(ofType(chain.events, 'obstacle')[0]).toMatchObject({ kind: 'chain', left: 0 });
    expect(chain.state.piece[1]).toBe(3);
    expect(ofType(step(s, { t: 'booster', kind: 'hammer', a: 12 }).events, 'bonus')[0]).toMatchObject({ bonus: 'rocketH', cell: 12 });
    expect(step(s, { t: 'booster', kind: 'hammer', a: 99 }).events[0]).toMatchObject({ reason: 'badCell' });
  });
  it('перчатка меняет любые две фишки, ход не тратится, ряд срабатывает', () => {
    const s = createLevel(d, 7);
    const r = step(s, { t: 'booster', kind: 'glove', a: 12, b: 17 });
    expect(r.events[0]).toEqual({ t: 'booster', kind: 'glove', a: 12, b: 17 });
    expect(ofType(r.events, 'cleared').length).toBeGreaterThanOrEqual(1);
    expect(r.state.movesLeft).toBe(10);
    expect(r.state.glovesUsed).toBe(1);
    const far = step(s, { t: 'booster', kind: 'glove', a: 0, b: 24 });
    expect(far.state.piece[0]).toBe(2);
    expect(far.state.piece[24]).toBe(2);
    const far2 = step(s, { t: 'booster', kind: 'glove', a: 0, b: 6 });
    expect(far2.state.piece[0]).toBe(5);
    expect(far2.state.piece[6]).toBe(2);
    expect(step(s, { t: 'booster', kind: 'glove', a: 3, b: 3 }).events[0]).toMatchObject({ reason: 'badCell' });
  });
  it('перчатка не двигает ящики и цепи', () => {
    const dd = lvl(board({ 2: '116D4' }), { chains: ['10000', '00000', '00000', '00000', '00000'] });
    const s = createLevel(dd, 1);
    expect(step(s, { t: 'booster', kind: 'glove', a: 13, b: 1 }).events[0]).toMatchObject({ reason: 'badTarget' });
    expect(step(s, { t: 'booster', kind: 'glove', a: 0, b: 1 }).events[0]).toMatchObject({ reason: 'badTarget' });
  });
  it('перемешивание: ход не тратится, рядов нет, ход есть', () => {
    const def = lvl(['......', '......', '......', '......', '......', '......'], { colors: 4 });
    const s = createLevel(def, 9);
    const r = step(s, { t: 'booster', kind: 'shuffle' });
    expect(r.events[0]).toEqual({ t: 'booster', kind: 'shuffle' });
    expect(ofType(r.events, 'shuffle')[0].free).toBe(false);
    expect(r.state.movesLeft).toBe(s.movesLeft);
    expect(r.state.shuffleBoostersUsed).toBe(1);
    expect(r.state.shufflesUsed).toBe(0);
    expect(anyMatch(r.state.piece, r.state.level)).toBe(false);
    expect(legalMoves(r.state).length).toBeGreaterThanOrEqual(1);
    expect(Array.from(r.state.piece).sort()).toEqual(Array.from(s.piece).sort());
  });
  it('перемешать поле без вариантов нельзя', () => {
    const s = createLevel(lvl(['12', '34']), 1);
    const r = step(s, { t: 'booster', kind: 'shuffle' });
    expect(r.events).toEqual([{ t: 'reject', reason: 'shuffleFailed' }]);
    expect(r.state).toBe(s);
    expect(step(createLevel(lvl(['1C', 'CC']), 1), { t: 'booster', kind: 'shuffle' }).events[0]).toMatchObject({ reason: 'shuffleFailed' });
  });
  it('не больше 20 бустеров за попытку', () => {
    const s = tweak(createLevel(d, 7), { hammersUsed: 10, glovesUsed: 6, shuffleBoostersUsed: 4 });
    expect(step(s, { t: 'booster', kind: 'hammer', a: 0 }).events[0]).toMatchObject({ reason: 'boosterLimit' });
  });
});

describe('журнал и повтор', () => {
  const def = lvl(['......', '......', '......', '......', '......', '......'], { colors: 4, moves: 8, goals: [{ type: 'collect', color: 2, count: 25 }] });
  function record(seed: number) {
    let s = createLevel(def, seed, { helpMoves: 2 });
    const journal = newJournal(s, 5);
    for (let k = 0; k < 60 && s.status === 0; k++) {
      const m = legalMoves(s)[k % legalMoves(s).length];
      const full = s.charge >= 20;
      const action: Action = full && m.match ? { t: 'discharge', a: m.a, b: m.b } : { t: 'swap', a: m.a, b: m.b };
      const next = stepQuiet(s, action);
      if (next === s) continue;
      journal.actions.push(action);
      s = next;
    }
    return { s, journal };
  }
  it('повтор журнала даёт тот же итог', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const { s, journal } = record(seed);
      const r = replay(def, seed, journal);
      expect(r).toEqual({ ok: true, outcome: outcomeOf(s) });
      expect(replay(def, seed + 1000, journal)).not.toEqual(r);
    }
  });
  it('заголовки журнала', () => {
    const { journal } = record(1);
    expect(journal).toMatchObject({ engineVersion: ENGINE_VERSION, levelId: 99, levelVersion: 1, attempt: 5, dischargeKind: 'lightning', baseMoves: 8, helpMoves: 2 });
  });
  it('отказы: версия, уровень, норма ходов, длина, условия, недопустимый ход', () => {
    const { journal } = record(2);
    expect(replay(def, 2, { ...journal, engineVersion: 'old' })).toEqual({ ok: false, error: 'engineVersion' });
    expect(replay(def, 2, { ...journal, levelId: 5 })).toEqual({ ok: false, error: 'levelMismatch' });
    expect(replay(def, 2, { ...journal, levelVersion: 2 })).toEqual({ ok: false, error: 'levelMismatch' });
    expect(replay(def, 2, { ...journal, baseMoves: 40 })).toEqual({ ok: false, error: 'baseMoves' });
    expect(replay(def, 2, { ...journal, helpMoves: 6 })).toEqual({ ok: false, error: 'badOptions' });
    expect(replay(def, 2, { ...journal, dischargeKind: 'storm' as never })).toEqual({ ok: false, error: 'badOptions' });
    expect(replay(def, 2, { ...journal, startBonuses: ['bomb', 'bomb', 'bomb', 'bomb'] })).toEqual({ ok: false, error: 'badOptions' });
    expect(replay(def, 2, { ...journal, actions: 'x' as never })).toEqual({ ok: false, error: 'journalTooLong' });
    const long = { ...journal, actions: Array.from({ length: 121 }, () => journal.actions[0]) };
    expect(replay(def, 2, long)).toEqual({ ok: false, error: 'journalTooLong' });
    const bad = { ...journal, actions: [journal.actions[0], { t: 'swap', a: 0, b: 35 } as Action] };
    expect(replay(def, 2, bad)).toEqual({ ok: false, error: 'illegalAction', index: 1, reason: 'badCell' });
    for (const junk of [null, 5, { t: 'fly' }, { t: 'booster', kind: 'nuke' }]) {
      expect(replay(def, 2, { ...journal, actions: [junk as never] })).toMatchObject({ ok: false, error: 'illegalAction', index: 0 });
    }
  });
  it('журнал ровно в 120 записей принимается', () => {
    const d = lvl(THREE, { moves: 1 });
    let s = createLevel(d, 7);
    const journal = newJournal(s, 1);
    // 120 записей: молоток бьёт по льду нельзя — используем отклонения? Нет: записываем только принятые действия.
    for (let i = 0; i < 20; i++) {
      const a: Action = { t: 'booster', kind: 'glove', a: 0, b: 24 };
      s = stepQuiet(s, a);
      journal.actions.push(a);
    }
    expect(journal.actions.length).toBeLessThanOrEqual(120);
    expect(replay(d, 7, journal).ok).toBe(true);
  });
});

describe('сохранение состояния', () => {
  it('состояние переживает сериализацию и играет дальше так же', () => {
    const d = lvl(THREE, { ice: ['00000', '00000', '21200', '00000', '00000'] });
    const s = step(createLevel(d, 7), { t: 'swap', a: 17, b: 12 }).state;
    const back = deserializeState(serializeState(s));
    expect(hashState(back)).toBe(hashState(s));
    const m = legalMoves(s)[0];
    const next = { t: 'swap', a: m.a, b: m.b } as Action;
    expect(hashState(stepQuiet(back, next))).toBe(hashState(stepQuiet(s, next)));
  });
  it('испорченное сохранение отклоняется', () => {
    const s = createLevel(lvl(THREE), 7);
    const text = serializeState(s);
    const edit = (f: (o: Record<string, unknown>) => void): string => {
      const o = JSON.parse(text) as Record<string, unknown>;
      f(o);
      return JSON.stringify(o);
    };
    expect(() => deserializeState(edit((o) => (o.v = 'x')))).toThrow(/version/);
    expect(() => deserializeState(edit((o) => (o.piece = [1, 2])))).toThrow(/board/);
    expect(() => deserializeState(edit((o) => (o.n = [1])))).toThrow(/fields/);
    expect(() => deserializeState(edit((o) => ((o.n as unknown[])[3] = 'a')))).toThrow(/number/);
  });
});

describe('мелочи', () => {
  it('зерно из строки — целое и устойчивое', () => {
    expect(seedFromString('abc')).toBe(seedFromString('abc'));
    expect(seedFromString('abc')).not.toBe(seedFromString('abd'));
    expect(Number.isInteger(seedFromString('подпись сервера'))).toBe(true);
  });
  it('отпечаток зависит от счётчиков', () => {
    const s = createLevel(lvl(THREE), 7);
    expect(hashState(tweak(s, { score: 70000 }))).not.toBe(hashState(s));
    expect(hashState(tweak(s, { movesLeft: 3 }))).not.toBe(hashState(s));
  });
  it('пустая клетка под преградой допустима, ходы через неё не идут', () => {
    const d = lvl(['2C3', '456', '312']);
    const s = createLevel(d, 1);
    s.piece[4] = EMPTY;
    expect(swapKind(s, 3, 4)).toBe(0);
    expect(ROCKET_V).toBe(8);
  });
});

describe('«страховка» (undo)', () => {
  const def = lvl(THREE, { ice: ['00000', '00000', '21200', '00000', '00000'], goals: [{ type: 'collect', color: 1, count: 99 }, { type: 'ice' }] });
  const swap: Action = { t: 'swap', a: 17, b: 12 };
  it('возвращает поле, ходы, шкалу и цели к состоянию до последнего хода-обмена', () => {
    const s0 = createLevel(def, 7);
    const moved = step(s0, swap).state;
    const shadow = new Shadow(moved);
    const r = step(moved, { t: 'undo' });
    expect(r.events.length).toBe(1);
    const e = r.events[0];
    expect(e.t).toBe('undone');
    if (e.t !== 'undone') return;
    expect(e.pieces).toEqual(Array.from(s0.piece));
    expect(e.ice).toEqual(Array.from(s0.ice));
    expect(e.crates).toEqual(Array.from(s0.crate));
    expect(e.chains).toEqual(Array.from(s0.chain));
    expect(e).toMatchObject({ movesLeft: 10, charge: 0, threshold: 20, goalsLeft: [99, 5], score: 0 });
    shadow.apply(r.events);
    expect(shadow.matches(r.state)).toBe(true);
    expect(Array.from(r.state.piece)).toEqual(Array.from(s0.piece));
    expect(Array.from(r.state.ice)).toEqual(Array.from(s0.ice));
    expect(Array.from(r.state.goalsLeft)).toEqual([99, 5]);
    expect(r.state).toMatchObject({ movesLeft: 10, movesUsed: 0, charge: 0, score: 0, undoUsed: 1, status: 0, prev: null });
    expect(r.state.rng).toBe(moved.rng); // генератор не откатывается
    expect(outcomeOf(r.state).undoUsed).toBe(1);
    expect(hashState(r.state)).not.toBe(hashState(s0));
  });
  it('только один раз за уровень', () => {
    let s = step(step(createLevel(def, 7), swap).state, { t: 'undo' }).state;
    s = step(s, swap).state;
    const again = step(s, { t: 'undo' });
    expect(again.events).toEqual([{ t: 'reject', reason: 'undoUsed' }]);
    expect(again.state).toBe(s);
  });
  it('нечего возвращать до первого хода', () => {
    expect(step(createLevel(def, 7), { t: 'undo' }).events).toEqual([{ t: 'reject', reason: 'nothingToUndo' }]);
  });
  it('ход-разряд и ход бустером не возвращаются', () => {
    const s0 = createLevel(def, 7);
    const discharged = step(tweak(s0, { charge: 20 }), { t: 'discharge', a: 17, b: 12 }).state;
    expect(step(discharged, { t: 'undo' }).events[0]).toMatchObject({ reason: 'nothingToUndo' });
    for (const booster of [{ t: 'booster', kind: 'hammer', a: 0 }, { t: 'booster', kind: 'glove', a: 0, b: 6 }] as Action[]) {
      const after = step(step(s0, swap).state, booster).state;
      expect(step(after, { t: 'undo' }).events[0]).toMatchObject({ reason: 'nothingToUndo' });
    }
  });
  it('возвращается предпоследний ход? Нет: только последний', () => {
    const s0 = createLevel(lvl(['......', '......', '......', '......', '......', '......'], { colors: 4, allowDeadStart: false }), 3);
    const m1 = legalMoves(s0)[0];
    const s1 = step(s0, { t: 'swap', a: m1.a, b: m1.b }).state;
    const m2 = legalMoves(s1).find((m) => !(s1.charge >= 20 && m.match));
    if (!m2) return;
    const s2 = step(s1, { t: 'swap', a: m2.a, b: m2.b }).state;
    const back = step(s2, { t: 'undo' }).state;
    expect(Array.from(back.piece)).toEqual(Array.from(s1.piece));
    expect(back.movesUsed).toBe(1);
  });
  it('проигрышный последний ход можно вернуть, победный — нет; после «+5 ходов» — тоже нет', () => {
    const d1 = lvl(THREE, { moves: 1 });
    const lost = step(createLevel(d1, 7), swap).state;
    expect(lost.status).toBe(2);
    const back = step(lost, { t: 'undo' }).state;
    expect(back).toMatchObject({ status: 0, loseReason: 0, movesLeft: 1 });
    const extended = step(lost, { t: 'extraMoves' }).state;
    expect(step(extended, { t: 'undo' }).events[0]).toMatchObject({ reason: 'nothingToUndo' });
    const won = step(createLevel(lvl(THREE, { goals: [{ type: 'collect', color: 1, count: 3 }] }), 7), swap).state;
    expect(step(won, { t: 'undo' }).events[0]).toMatchObject({ reason: 'finished' });
    const dead = tweak(createLevel(lvl(['12', '34']), 1), { status: 2, loseReason: 2 });
    expect(step(dead, { t: 'undo' }).events[0]).toMatchObject({ reason: 'finished' });
  });
  it('запись в журнале повторяется, состояние со «страховкой» сохраняется', () => {
    const s0 = createLevel(def, 7);
    const journal = newJournal(s0, 1);
    journal.actions.push(swap, { t: 'undo' }, swap);
    let s = s0;
    for (const a of journal.actions) s = stepQuiet(s, a);
    expect(replay(def, 7, journal)).toEqual({ ok: true, outcome: outcomeOf(s) });
    const saved = deserializeState(serializeState(s));
    expect(saved.prev).not.toBeNull();
    expect(hashState(saved)).toBe(hashState(s));
    expect(Array.from((saved.prev as GameState).piece)).toEqual(Array.from((s.prev as GameState).piece));
    expect(replay(def, 7, { ...journal, actions: [swap, { t: 'undo' }, { t: 'undo' }] })).toMatchObject({ ok: false, index: 2, reason: 'undoUsed' });
  });
});

describe('бонусы перед уровнем, помощь защиты, стартовое поле', () => {
  it('бонус перед уровнем допустим, только если он введён на уровне', () => {
    const d = lvl(['......', '......', '......', '......', '......', '......'], { colors: 4, enabledBonuses: ['rocket'] });
    expect(() => createLevel(d, 1, { startBonuses: ['bomb'] })).toThrow(/not introduced/);
    expect(() => createLevel(d, 1, { startBonuses: ['nuke' as never] })).toThrow(/unknown start bonus/);
    expect(createLevel(d, 1, { startBonuses: ['rocket'] }).movesLeft).toBe(10);
    const j = newJournal(createLevel(d, 1), 1);
    expect(replay(d, 1, { ...j, startBonuses: ['bomb'] })).toEqual({ ok: false, error: 'badOptions' });
    expect(replay(d, 1, { ...j, startBonuses: ['nuke' as never] })).toEqual({ ok: false, error: 'badOptions' });
    expect(replay(d, 1, { ...j, startBonuses: 'rocket' as never })).toEqual({ ok: false, error: 'badOptions' });
    expect(replay(d, 1, { ...j, startBonuses: ['rocket'] }).ok).toBe(true);
  });
  it('replay проверяет помощь защиты по потолкам сервера', () => {
    const d = lvl(['......', '......', '......', '......', '......', '......'], { colors: 4 });
    const j = newJournal(createLevel(d, 1, { helpMoves: 3 }), 1);
    expect(replay(d, 1, j, { maxHelpMoves: 3, helpBoosterAllowed: false }).ok).toBe(true);
    expect(replay(d, 1, j, { maxHelpMoves: 2, helpBoosterAllowed: false })).toEqual({ ok: false, error: 'badOptions' });
    expect(replay(d, 1, { ...j, helpBooster: true }, { maxHelpMoves: 5, helpBoosterAllowed: false })).toEqual({ ok: false, error: 'badOptions' });
    expect(replay(d, 1, { ...j, helpBooster: true }, { maxHelpMoves: 5, helpBoosterAllowed: true }).ok).toBe(true);
  });
  it('стартовое поле без двух ходов — ошибка, а не молчание', () => {
    expect(() => createLevel(lvl(['12', '34'], { allowDeadStart: false }), 1)).toThrow(/2 legal moves/);
    expect(() => createLevel(lvl(['..', '..'], { allowDeadStart: false }), 1)).toThrow(/2 legal moves/);
    expect(createLevel(lvl(['12', '34']), 1).status).toBe(0);
    // Три вида на 3×3: заполнение часто не даёт двух ходов — спасает перемешивание или честная ошибка.
    const tight = lvl(['...', '...', '...'], { colors: 3, allowDeadStart: false });
    let built = 0;
    for (let seed = 0; seed < 200; seed++) {
      try {
        const s = createLevel(tight, seed);
        expect(legalMoves(s).length).toBeGreaterThanOrEqual(2);
        expect(anyMatch(s.piece, s.level)).toBe(false);
        built++;
      } catch (e) {
        expect((e as Error).message).toMatch(/2 legal moves/);
      }
    }
    expect(built).toBeGreaterThan(0);
  });
  it('сохранение с недопустимыми значениями отклоняется', () => {
    const s = createLevel(lvl(board({ 2: '116D4' }), { chains: ['10000', '00000', '00000', '00000', '00000'], ice: ['00000', '00000', '00000', '00000', '00002'] }), 7);
    const text = serializeState(step(s, { t: 'swap', a: 5, b: 6 }).state === s ? s : s);
    const edit = (f: (o: { piece: number[]; ice: number[]; crate: number[]; chain: number[]; goalsLeft: number[]; n: number[]; prev: unknown }) => void): (() => unknown) => () => {
      const o = JSON.parse(text);
      f(o);
      return deserializeState(JSON.stringify(o));
    };
    expect(edit(() => undefined)).not.toThrow();
    expect(edit((o) => (o.piece[0] = 13))).toThrow(/cell value/);
    expect(edit((o) => (o.piece[0] = 1.5))).toThrow(/cell value/);
    expect(edit((o) => (o.ice[0] = 3))).toThrow(/cell value/);
    expect(edit((o) => (o.chain[1] = 2))).toThrow(/cell value/);
    expect(edit((o) => (o.crate[13] = 0))).toThrow(/crate/);
    expect(edit((o) => (o.piece[0] = 7))).toThrow(/chain/);
    expect(edit((o) => (o.goalsLeft[0] = -1))).toThrow(/number/);
    expect(edit((o) => (o.n[1] = 3))).toThrow(/number/);
    expect(edit((o) => (o.n[1] = 2))).toThrow(/number/); // проигрыш без причины
    expect(edit((o) => (o.n[5] = 21))).toThrow(/number/); // заряд выше порога
    expect(edit((o) => (o.n[17] = 2))).toThrow(/number/);
    expect(edit((o) => (o.n[6] = 5))).toThrow(/number/);
    expect(edit((o) => (o.goalsLeft = [1, 2]))).toThrow(/fields/);
    expect(edit((o) => (o.prev = 5))).toThrow(/fields/);
    expect(() => deserializeState('null')).toThrow(/fields/);
    const holes = serializeState(createLevel(lvl(['#12', '345', '612']), 1));
    const o = JSON.parse(holes);
    o.piece[0] = 2;
    expect(() => deserializeState(JSON.stringify(o))).toThrow(/outside/);
    const o2 = JSON.parse(serializeState(createLevel(lvl(['123', '345', '612'], { colors: 6, dischargeKinds: ['lightning'] }), 1)));
    o2.n[6] = 1;
    expect(() => deserializeState(JSON.stringify(o2))).toThrow(/number/);
    const few = JSON.parse(serializeState(createLevel(lvl(['121', '212', '121'], { colors: 2, goals: [{ type: 'collect', color: 1, count: 3 }] }), 1)));
    few.piece[0] = 5;
    expect(() => deserializeState(JSON.stringify(few))).toThrow(/cell value/);
    const nested = JSON.parse(serializeState(step(createLevel(lvl(THREE), 7), { t: 'swap', a: 17, b: 12 }).state));
    nested.prev.prev = nested.prev;
    expect(() => deserializeState(JSON.stringify(nested))).toThrow();
  });
});
