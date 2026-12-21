// Разбор описания уровня и создание начального состояния.
import { anyMatch, countMoves, isChip, matchAt } from './board';
import { rngAdvance, rngOutput, seedRng } from './rng';
import {
  ACORN,
  BOMB,
  CRATE,
  EMPTY,
  MAX_COLORS,
  MAX_HELP_MOVES,
  MAX_SIZE,
  RAINBOW,
  ROCKET_H,
  ROCKET_V,
  STATUS_PLAYING,
  type AttemptOptions,
  type BonusName,
  type CompiledLevel,
  type DischargeKind,
  type GameState,
  type LevelDef,
} from './types';

const DISCHARGE_KINDS: DischargeKind[] = ['lightning', 'flash', 'vortex'];
const cache = new WeakMap<LevelDef, CompiledLevel>();

function fail(def: LevelDef, text: string): never {
  throw new Error('level ' + String(def.id) + ': ' + text);
}

function isInt(v: unknown): v is number {
  return typeof v === 'number' && (v | 0) === v;
}

/** Проверяет описание уровня и готовит неизменяемые таблицы. Результат кэшируется по объекту. */
export function compileLevel(def: LevelDef): CompiledLevel {
  const hit = cache.get(def);
  if (hit) return hit;
  const w = def.width;
  const h = def.height;
  if (!isInt(w) || !isInt(h) || w < 1 || h < 1 || w > MAX_SIZE || h > MAX_SIZE) fail(def, 'bad size');
  if (!isInt(def.colors) || def.colors < 1 || def.colors > MAX_COLORS) fail(def, 'bad colors');
  if (!isInt(def.moves) || def.moves < 1) fail(def, 'bad moves');
  if (!isInt(def.chargeThreshold) || def.chargeThreshold < 0) fail(def, 'bad chargeThreshold');
  if (def.layout.length !== h) fail(def, 'layout height');
  for (const name of ['layout', 'ice', 'chains'] as const) {
    const rows = def[name];
    if (!rows) continue;
    if (rows.length !== h) fail(def, name + ' height');
    for (const row of rows) if (row.length !== w) fail(def, name + ' width');
  }
  if (def.dischargeKinds.length === 0) fail(def, 'no discharge kinds');
  for (const k of def.dischargeKinds) if (DISCHARGE_KINDS.indexOf(k) < 0) fail(def, 'bad discharge kind');
  const n = w * h;
  const mask = new Uint8Array(n);
  const xs = new Int8Array(n);
  const ys = new Int8Array(n);
  const bottom = new Int8Array(w).fill(-1);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      xs[i] = x;
      ys[i] = y;
      const ch = def.layout[y].charAt(x);
      if (ch !== '#' && ch !== ' ') {
        mask[i] = 1;
        bottom[x] = i;
      }
    }
  }
  const collectGoal = new Int8Array(MAX_COLORS + 1).fill(-1);
  let iceGoal = -1;
  let crateGoal = -1;
  let acornGoal = -1;
  if (def.goals.length === 0) fail(def, 'no goals');
  def.goals.forEach((g, index) => {
    if (g.type === 'collect') {
      if (!isInt(g.color) || g.color < 1 || g.color > def.colors) fail(def, 'goal color');
      if (!isInt(g.count) || g.count < 1) fail(def, 'goal count');
      if (collectGoal[g.color] >= 0) fail(def, 'duplicate goal');
      collectGoal[g.color] = index;
    } else {
      if (g.count !== undefined && (!isInt(g.count) || g.count < 1)) fail(def, 'goal count');
      if (g.type === 'ice') iceGoal = index;
      else if (g.type === 'crates') crateGoal = index;
      else if (g.type === 'acorns') acornGoal = index;
      else fail(def, 'goal type');
    }
  });
  const L: CompiledLevel = {
    def,
    w,
    h,
    n,
    mask,
    xs,
    ys,
    bottom,
    threshold: def.chargeThreshold,
    bonusRocket: def.enabledBonuses.indexOf('rocket') >= 0,
    bonusBomb: def.enabledBonuses.indexOf('bomb') >= 0,
    bonusRainbow: def.enabledBonuses.indexOf('rainbow') >= 0,
    comboRR: def.enabledCombos.indexOf('rocketRocket') >= 0,
    comboRB: def.enabledCombos.indexOf('rocketBomb') >= 0,
    comboBB: def.enabledCombos.indexOf('bombBomb') >= 0,
    comboRainbow: def.enabledCombos.indexOf('rainbowBonus') >= 0,
    collectGoal,
    iceGoal,
    crateGoal,
    acornGoal,
  };
  cache.set(def, L);
  return L;
}

function digit(def: LevelDef, rows: string[] | undefined, x: number, y: number, max: number): number {
  if (!rows) return 0;
  const v = rows[y].charCodeAt(x) - 48;
  if (v < 0 || v > max) fail(def, 'bad layer digit');
  return v;
}

export function bonusCode(name: BonusName, orientationBit: number): number {
  if (name === 'rocket') return orientationBit === 0 ? ROCKET_H : ROCKET_V;
  if (name === 'bomb') return BOMB;
  return RAINBOW;
}

/**
 * Создаёт начальное состояние уровня. seed — целое зерно попытки (его выдаёт сервер).
 * Случайные клетки заполняются без готовых рядов и так, чтобы на поле было не меньше 2 ходов.
 */
export function createLevel(def: LevelDef, seed: number, options?: AttemptOptions): GameState {
  const L = compileLevel(def);
  if (typeof seed !== 'number' || seed % 1 !== 0) fail(def, 'seed must be an integer');
  const kindName = options?.dischargeKind ?? def.dischargeKinds[0];
  if (def.dischargeKinds.indexOf(kindName) < 0) fail(def, 'discharge kind is not allowed here');
  const helpMoves = options?.helpMoves ?? 0;
  if (!isInt(helpMoves) || helpMoves < 0 || helpMoves > MAX_HELP_MOVES) fail(def, 'bad helpMoves');
  const startBonuses = options?.startBonuses ?? [];
  if (startBonuses.length > 3) fail(def, 'too many start bonuses');
  for (const name of startBonuses) {
    if (name !== 'rocket' && name !== 'bomb' && name !== 'rainbow') fail(def, 'unknown start bonus');
    if (def.enabledBonuses.indexOf(name) < 0) fail(def, 'start bonus is not introduced on this level');
  }

  const n = L.n;
  const piece = new Int8Array(n);
  const ice = new Int8Array(n);
  const crate = new Int8Array(n);
  const chain = new Int8Array(n);
  const random: number[] = [];
  let acorns = 0;
  let crates = 0;
  let iceLayers = 0;
  for (let i = 0; i < n; i++) {
    if (L.mask[i] === 0) continue;
    const x = L.xs[i];
    const y = L.ys[i];
    const ch = def.layout[y].charAt(x);
    if (ch === '.') random.push(i);
    else if (ch >= '1' && ch <= '6') {
      const c = ch.charCodeAt(0) - 48;
      if (c > def.colors) fail(def, 'layout colour out of range');
      piece[i] = c;
    } else if (ch === 'H') piece[i] = ROCKET_H;
    else if (ch === 'V') piece[i] = ROCKET_V;
    else if (ch === 'B') piece[i] = BOMB;
    else if (ch === 'R') piece[i] = RAINBOW;
    else if (ch === 'A') {
      piece[i] = ACORN;
      acorns++;
    } else if (ch === 'C' || ch === 'D') {
      piece[i] = CRATE;
      crate[i] = ch === 'C' ? 1 : 2;
      crates++;
    } else fail(def, 'bad layout char "' + ch + '"');
    ice[i] = digit(def, def.ice, x, y, 2);
    iceLayers += ice[i];
    chain[i] = digit(def, def.chains, x, y, 1);
    if (chain[i] === 1 && ch !== '.' && !(ch >= '1' && ch <= '6')) fail(def, 'chain needs a chip');
    if (piece[i] === CRATE && ice[i] > 0) fail(def, 'ice under a crate');
  }

  const goalsLeft = new Int16Array(def.goals.length);
  def.goals.forEach((g, index) => {
    if (g.type === 'collect') goalsLeft[index] = g.count;
    else {
      const have = g.type === 'ice' ? iceLayers : g.type === 'crates' ? crates : acorns;
      const want = g.count ?? have;
      if (want > have || want < 1) fail(def, 'goal "' + g.type + '" cannot be reached');
      goalsLeft[index] = want;
    }
  });

  const s: GameState = {
    level: L,
    piece,
    ice,
    crate,
    chain,
    goalsLeft,
    rng: seedRng(seed),
    status: STATUS_PLAYING,
    loseReason: 0,
    movesLeft: def.moves + helpMoves,
    movesUsed: 0,
    charge: 0,
    dischargeKind: DISCHARGE_KINDS.indexOf(kindName),
    discharges: 0,
    stars: 0,
    score: 0,
    shufflesUsed: 0,
    extraMovesUsed: 0,
    hammersUsed: 0,
    glovesUsed: 0,
    shuffleBoostersUsed: 0,
    helpMoves,
    movesLeftAtWin: 0,
    undoUsed: 0,
    prev: null,
  };

  const colors = def.colors;
  let ready = false;
  for (let attempt = 0; attempt < 60 && !ready; attempt++) {
    for (const i of random) piece[i] = EMPTY;
    for (const i of random) {
      s.rng = rngAdvance(s.rng);
      let c = (rngOutput(s.rng) % colors) + 1;
      piece[i] = c;
      for (let k = 1; k < colors && matchAt(piece, L, i); k++) {
        c = (c % colors) + 1;
        piece[i] = c;
      }
    }
    ready = !anyMatchAmong(piece, L, random) && countMoves(s, 2) >= 512;
  }
  // Не получилось заполнением — перемешиваем случайные клетки; не вышло и так — это ошибка уровня.
  for (let attempt = 0; attempt < 200 && !ready && random.length > 1; attempt++) {
    for (let k = random.length - 1; k > 0; k--) {
      s.rng = rngAdvance(s.rng);
      const j = rngOutput(s.rng) % (k + 1);
      const tmp = piece[random[k]];
      piece[random[k]] = piece[random[j]];
      piece[random[j]] = tmp;
    }
    ready = !anyMatchAmong(piece, L, random) && countMoves(s, 2) >= 512;
  }
  if (!ready && def.allowDeadStart !== true) fail(def, 'cannot build a start board with 2 legal moves');

  for (const name of startBonuses) {
    const free: number[] = [];
    for (let i = 0; i < n; i++) if (isChip(piece[i]) && chain[i] === 0) free.push(i);
    if (free.length === 0) break;
    s.rng = rngAdvance(s.rng);
    const cell = free[rngOutput(s.rng) % free.length];
    s.rng = rngAdvance(s.rng);
    piece[cell] = bonusCode(name, rngOutput(s.rng) & 1);
  }
  return s;
}

function anyMatchAmong(piece: Int8Array, L: CompiledLevel, cells: number[]): boolean {
  if (cells.length === L.n) return anyMatch(piece, L);
  for (const i of cells) if (matchAt(piece, L, i)) return true;
  return false;
}

export function dischargeKindName(index: number): DischargeKind {
  return DISCHARGE_KINDS[index];
}
