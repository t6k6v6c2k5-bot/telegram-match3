// Повтор журнала (для сервера), итог попытки, отпечаток и сериализация состояния.
import { compileLevel, createLevel, dischargeKindName } from './level';
import { step, stepQuiet } from './step';
import {
  ENGINE_VERSION,
  MAX_HELP_MOVES,
  MAX_JOURNAL_ENTRIES,
  STATUS_LOST,
  STATUS_WON,
  type Action,
  CRATE,
  EMPTY,
  type CompiledLevel,
  type GameEvent,
  type GameState,
  type HelpLimits,
  type Journal,
  type LevelDef,
  type Outcome,
  type RejectReason,
  type ReplayResult,
} from './types';

function mix(h: number, v: number): number {
  return Math.imul(h ^ (v & 0xffff), 0x01000193) >>> 0;
}

/** Отпечаток состояния: одинаковые состояния дают одинаковое число на любой платформе. */
export function hashState(s: GameState): number {
  let h = 0x811c9dc5;
  const n = s.level.n;
  for (let i = 0; i < n; i++) {
    h = mix(h, s.piece[i] | (s.ice[i] << 4) | (s.crate[i] << 6) | (s.chain[i] << 8));
  }
  for (let i = 0; i < s.goalsLeft.length; i++) h = mix(h, s.goalsLeft[i]);
  h = mix(h, s.rng & 0xffff);
  h = mix(h, s.rng >>> 16);
  h = mix(h, s.status | (s.loseReason << 2) | (s.stars << 4) | (s.dischargeKind << 6));
  h = mix(h, s.movesLeft);
  h = mix(h, s.movesUsed);
  h = mix(h, s.charge);
  h = mix(h, s.discharges);
  h = mix(h, s.score & 0xffff);
  h = mix(h, s.score >>> 16);
  h = mix(h, s.shufflesUsed | (s.extraMovesUsed << 4) | (s.helpMoves << 8));
  h = mix(h, s.hammersUsed | (s.glovesUsed << 5) | (s.shuffleBoostersUsed << 10) | (s.undoUsed << 15));
  return h >>> 0;
}

export function outcomeOf(s: GameState): Outcome {
  return {
    status: s.status === STATUS_WON ? 'won' : s.status === STATUS_LOST ? 'lost' : 'playing',
    loseReason: s.status !== STATUS_LOST ? null : s.loseReason === 1 ? 'noMoves' : 'deadBoard',
    stars: s.stars,
    score: s.score,
    movesLeft: s.status === STATUS_WON ? s.movesLeftAtWin : s.movesLeft,
    movesUsed: s.movesUsed,
    discharges: s.discharges,
    extraMovesUsed: s.extraMovesUsed,
    hammersUsed: s.hammersUsed,
    glovesUsed: s.glovesUsed,
    shuffleBoostersUsed: s.shuffleBoostersUsed,
    freeShuffles: s.shufflesUsed,
    undoUsed: s.undoUsed,
    goalsLeft: Array.from(s.goalsLeft),
    hash: hashState(s),
  };
}

/**
 * Повторяет журнал прохождения с зерном сервера и возвращает итог.
 * Любое отклонённое действие, чужая версия или журнал длиннее 120 записей — отказ.
 */
export function replay(def: LevelDef, seed: number, journal: Journal, limits?: HelpLimits): ReplayResult {
  if (journal.engineVersion !== ENGINE_VERSION) return { ok: false, error: 'engineVersion' };
  if (journal.levelId !== def.id || journal.levelVersion !== def.version) return { ok: false, error: 'levelMismatch' };
  if (journal.baseMoves !== def.moves) return { ok: false, error: 'baseMoves' };
  if (!Array.isArray(journal.actions) || journal.actions.length > MAX_JOURNAL_ENTRIES) {
    return { ok: false, error: 'journalTooLong' };
  }
  const help = journal.helpMoves;
  if ((help | 0) !== help || help < 0 || help > MAX_HELP_MOVES) return { ok: false, error: 'badOptions' };
  if (def.dischargeKinds.indexOf(journal.dischargeKind) < 0) return { ok: false, error: 'badOptions' };
  const bonuses = journal.startBonuses;
  if (bonuses !== undefined) {
    if (!Array.isArray(bonuses) || bonuses.length > 3) return { ok: false, error: 'badOptions' };
    for (const name of bonuses) {
      if (name !== 'rocket' && name !== 'bomb' && name !== 'rainbow') return { ok: false, error: 'badOptions' };
      if (def.enabledBonuses.indexOf(name) < 0) return { ok: false, error: 'badOptions' };
    }
  }
  if (limits) {
    // Помощь защиты от «стены» не больше положенной по числу проигрышей подряд.
    if (help > limits.maxHelpMoves) return { ok: false, error: 'badOptions' };
    if (journal.helpBooster === true && !limits.helpBoosterAllowed) return { ok: false, error: 'badOptions' };
  }
  let s = createLevel(def, seed, {
    dischargeKind: journal.dischargeKind,
    helpMoves: help,
    startBonuses: journal.startBonuses,
  });
  for (let i = 0; i < journal.actions.length; i++) {
    const action = journal.actions[i];
    const next = runChecked(s, action);
    if (next === s) return { ok: false, error: 'illegalAction', index: i, reason: rejectReason(s, action) };
    s = next;
  }
  return { ok: true, outcome: outcomeOf(s) };
}

function runChecked(s: GameState, action: Action): GameState {
  if (action === null || typeof action !== 'object') return s;
  const t = (action as { t?: unknown }).t;
  if (t !== 'swap' && t !== 'discharge' && t !== 'booster' && t !== 'extraMoves' && t !== 'undo') return s;
  if (t === 'booster') {
    const kind = (action as { kind?: unknown }).kind;
    if (kind !== 'hammer' && kind !== 'glove' && kind !== 'shuffle') return s;
  }
  return stepQuiet(s, action);
}

function rejectReason(s: GameState, action: Action): RejectReason {
  if (action === null || typeof action !== 'object') return 'badCell';
  const events: GameEvent[] = step(s, action).events;
  const first = events[0];
  return first && first.t === 'reject' ? first.reason : 'badCell';
}

/** Пустой журнал попытки с правильными заголовками. */
export function newJournal(state: GameState, attempt: number): Journal {
  const def = state.level.def;
  return {
    engineVersion: ENGINE_VERSION,
    levelId: def.id,
    levelVersion: def.version,
    attempt,
    dischargeKind: dischargeKindName(state.dischargeKind),
    baseMoves: def.moves,
    helpMoves: state.helpMoves,
    actions: [],
  };
}

interface Packed {
  piece: number[];
  ice: number[];
  crate: number[];
  chain: number[];
  goalsLeft: number[];
  n: number[];
  prev: Packed | null;
}

interface Saved extends Packed {
  v: string;
  def: LevelDef;
}

function pack(s: GameState): Packed {
  return {
    piece: Array.from(s.piece),
    ice: Array.from(s.ice),
    crate: Array.from(s.crate),
    chain: Array.from(s.chain),
    goalsLeft: Array.from(s.goalsLeft),
    n: [
      s.rng,
      s.status,
      s.loseReason,
      s.movesLeft,
      s.movesUsed,
      s.charge,
      s.dischargeKind,
      s.discharges,
      s.stars,
      s.score,
      s.shufflesUsed,
      s.extraMovesUsed,
      s.hammersUsed,
      s.glovesUsed,
      s.shuffleBoostersUsed,
      s.helpMoves,
      s.movesLeftAtWin,
      s.undoUsed,
    ],
    prev: s.prev ? pack(s.prev) : null,
  };
}

/** Состояние в строку (сохранение при сворачивании Telegram). */
export function serializeState(s: GameState): string {
  const saved: Saved = { v: ENGINE_VERSION, def: s.level.def, ...pack(s) };
  return JSON.stringify(saved);
}

function bad(text: string): never {
  throw new Error('saved state: ' + text);
}

function intIn(v: unknown, min: number, max: number): boolean {
  return typeof v === 'number' && v % 1 === 0 && v >= min && v <= max;
}

function unpack(level: CompiledLevel, p: Packed, depth: number): GameState {
  if (p === null || typeof p !== 'object') bad('bad fields');
  const size = level.n;
  for (const arr of [p.piece, p.ice, p.crate, p.chain]) {
    if (!Array.isArray(arr) || arr.length !== size) bad('bad board');
  }
  if (!Array.isArray(p.n) || p.n.length !== 18) bad('bad fields');
  if (!Array.isArray(p.goalsLeft) || p.goalsLeft.length !== level.def.goals.length) bad('bad fields');
  const colors = level.def.colors;
  for (let i = 0; i < size; i++) {
    const piece = p.piece[i];
    if (!intIn(piece, 0, CRATE) || !intIn(p.ice[i], 0, 2) || !intIn(p.crate[i], 0, 2) || !intIn(p.chain[i], 0, 1)) bad('bad cell value');
    if (piece >= 1 && piece <= 6 && piece > colors) bad('bad cell value');
    if (level.mask[i] === 0 && (piece !== EMPTY || p.ice[i] !== 0 || p.crate[i] !== 0 || p.chain[i] !== 0)) bad('piece outside the board');
    if ((piece === CRATE) !== p.crate[i] > 0) bad('bad crate');
    if (p.chain[i] === 1 && !(piece >= 1 && piece <= 6)) bad('bad chain');
  }
  for (const g of p.goalsLeft) if (!intIn(g, 0, 32767)) bad('bad number');
  const n = p.n;
  const limits: [number, number][] = [
    [0, 4294967295], // rng
    [0, 2], // status
    [0, 2], // loseReason
    [0, 1000], // movesLeft
    [0, 1000], // movesUsed
    [0, Math.max(0, level.threshold)], // charge
    [0, 2], // dischargeKind
    [0, 1000], // discharges
    [0, 3], // stars
    [0, 2000000000], // score
    [0, 3], // shufflesUsed
    [0, 4], // extraMovesUsed
    [0, 20], // hammersUsed
    [0, 20], // glovesUsed
    [0, 20], // shuffleBoostersUsed
    [0, 5], // helpMoves
    [0, 1000], // movesLeftAtWin
    [0, 1], // undoUsed
  ];
  for (let i = 0; i < limits.length; i++) if (!intIn(n[i], limits[i][0], limits[i][1])) bad('bad number');
  if ((n[1] === 2) !== (n[2] !== 0)) bad('bad number');
  if (level.def.dischargeKinds.indexOf(dischargeKindName(n[6])) < 0) bad('bad number');
  let prev: GameState | null = null;
  if (p.prev !== null && p.prev !== undefined) {
    if (depth > 0) bad('bad fields');
    prev = unpack(level, p.prev, depth + 1);
  }
  return {
    level,
    piece: Int8Array.from(p.piece),
    ice: Int8Array.from(p.ice),
    crate: Int8Array.from(p.crate),
    chain: Int8Array.from(p.chain),
    goalsLeft: Int16Array.from(p.goalsLeft),
    rng: n[0],
    status: n[1],
    loseReason: n[2],
    movesLeft: n[3],
    movesUsed: n[4],
    charge: n[5],
    dischargeKind: n[6],
    discharges: n[7],
    stars: n[8],
    score: n[9],
    shufflesUsed: n[10],
    extraMovesUsed: n[11],
    hammersUsed: n[12],
    glovesUsed: n[13],
    shuffleBoostersUsed: n[14],
    helpMoves: n[15],
    movesLeftAtWin: n[16],
    undoUsed: n[17],
    prev,
  };
}

/** Обратно из строки; бросает ошибку, если строка от другой версии движка или значения недопустимы. */
export function deserializeState(text: string): GameState {
  const saved = JSON.parse(text) as Saved;
  if (saved === null || typeof saved !== 'object') bad('bad fields');
  if (saved.v !== ENGINE_VERSION) bad('engine version mismatch');
  return unpack(compileLevel(saved.def), saved, 0);
}
