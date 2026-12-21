// Правила: один шаг игры. step не меняет входное состояние.
import {
  adjacent,
  anyMatch,
  countMoves,
  inBoard,
  isBonus,
  isChip,
  mostFrequentColor,
  movable,
  swapKind,
} from './board';
import { dischargeKindName } from './level';
import { rngAdvance, rngOutput } from './rng';
import {
  ACORN,
  BOMB,
  CRATE,
  EMPTY,
  EXTRA_MOVES,
  MAX_BOOSTERS,
  MAX_COLORS,
  MAX_EXTRA_MOVES_USES,
  MAX_FREE_SHUFFLES,
  MAX_SIZE,
  RAINBOW,
  ROCKET_H,
  ROCKET_V,
  STATUS_LOST,
  STATUS_PLAYING,
  STATUS_WON,
  type Action,
  type BonusPiece,
  type ComboFired,
  type CompiledLevel,
  type GameEvent,
  type GameState,
  type RejectReason,
  type StepResult,
} from './types';

// Виды срабатываний (зоны действия).
const Z_ROCKET_H = 1;
const Z_ROCKET_V = 2;
const Z_BOMB = 3;
const Z_RAINBOW = 4; // color: вид фишек или 0 — самый частый
const Z_CROSS = 5; // ракета + ракета
const Z_ROWS_COLS = 6; // ракета + бомба
const Z_SQUARE5 = 7; // бомба + бомба
const Z_ALL = 8; // радуга + радуга
const Z_LIGHTNING = 9;
// 10 — вспышка (Z_LIGHTNING + 1)
const Z_VORTEX = 11;
const Z_CELL = 12; // молоток
const Z_RAINBOW_ROCKET = 13;
const Z_RAINBOW_BOMB = 14;

const CELLS = MAX_SIZE * MAX_SIZE;
const LOSE_NO_MOVES = 1;
const LOSE_DEAD_BOARD = 2;

interface Ctx {
  s: GameState;
  L: CompiledLevel;
  ev: GameEvent[] | null;
  /** Наполняет ли это действие шкалу. */
  gain: boolean;
  /** Идёт салют конца уровня: цели и шкала уже не считаются. */
  finale: boolean;
}

// Рабочие буферы шага (обнуляются перед использованием).
const hit = new Uint8Array(CELLS);
const hitList = new Int32Array(CELLS);
let hitCount = 0;
const inH = new Uint8Array(CELLS);
const inV = new Uint8Array(CELLS);
const seen = new Uint8Array(CELLS);
const stack = new Int32Array(CELLS);
const group = new Int32Array(CELLS);
const goalDirty = new Uint8Array(16);
// Очередь срабатываний: тройки (вид, клетка, цвет).
let queue: number[] = [];
// Клетка второго бонуса сочетания (в шаге возможно только одно сочетание от обмена).
let comboOther = -1;

const BONUS_NAMES: BonusPiece[] = ['rocketH', 'rocketV', 'bomb', 'rainbow'];

function rnd(c: Ctx, n: number): number {
  c.s.rng = rngAdvance(c.s.rng);
  return rngOutput(c.s.rng) % n;
}

function cloneState(s: GameState): GameState {
  return {
    level: s.level,
    piece: s.piece.slice(),
    ice: s.ice.slice(),
    crate: s.crate.slice(),
    chain: s.chain.slice(),
    goalsLeft: s.goalsLeft.slice(),
    rng: s.rng,
    status: s.status,
    loseReason: s.loseReason,
    movesLeft: s.movesLeft,
    movesUsed: s.movesUsed,
    charge: s.charge,
    dischargeKind: s.dischargeKind,
    discharges: s.discharges,
    stars: s.stars,
    score: s.score,
    shufflesUsed: s.shufflesUsed,
    extraMovesUsed: s.extraMovesUsed,
    hammersUsed: s.hammersUsed,
    glovesUsed: s.glovesUsed,
    shuffleBoostersUsed: s.shuffleBoostersUsed,
    helpMoves: s.helpMoves,
    movesLeftAtWin: s.movesLeftAtWin,
    undoUsed: s.undoUsed,
    prev: null,
  };
}

function goalsDone(s: GameState): boolean {
  for (let i = 0; i < s.goalsLeft.length; i++) if (s.goalsLeft[i] > 0) return false;
  return true;
}

function progress(c: Ctx, index: number, amount: number): void {
  if (index < 0 || c.finale) return;
  const left = c.s.goalsLeft[index];
  if (left <= 0) return;
  c.s.goalsLeft[index] = Math.max(0, left - amount);
  goalDirty[index] = 1;
}

function flushGoals(c: Ctx): void {
  const g = c.s.goalsLeft;
  for (let i = 0; i < g.length; i++) {
    if (goalDirty[i] === 1) {
      goalDirty[i] = 0;
      if (c.ev) c.ev.push({ t: 'goal', index: i, left: g[i] });
    }
  }
}

// ---------- ряды ----------

/** Отмечает клетки рядов в inH/inV (длина ряда, в который входит клетка). Возвращает, есть ли ряды. */
function markRuns(c: Ctx): boolean {
  const L = c.L;
  const piece = c.s.piece;
  const w = L.w;
  const h = L.h;
  let found = false;
  inH.fill(0, 0, L.n);
  inV.fill(0, 0, L.n);
  for (let y = 0; y < h; y++) {
    let x = 0;
    while (x < w) {
      const i = y * w + x;
      const col = piece[i];
      if (col < 1 || col > MAX_COLORS) {
        x++;
        continue;
      }
      let len = 1;
      while (x + len < w && piece[i + len] === col) len++;
      if (len >= 3) {
        found = true;
        for (let k = 0; k < len; k++) inH[i + k] = len;
      }
      x += len;
    }
  }
  for (let x = 0; x < w; x++) {
    let y = 0;
    while (y < h) {
      const i = y * w + x;
      const col = piece[i];
      if (col < 1 || col > MAX_COLORS) {
        y++;
        continue;
      }
      let len = 1;
      while (y + len < h && piece[i + len * w] === col) len++;
      if (len >= 3) {
        found = true;
        for (let k = 0; k < len; k++) inV[i + k * w] = len;
      }
      y += len;
    }
  }
  return found;
}

function addHit(i: number, flag: number): void {
  if (hit[i] === 0) {
    hit[i] = flag;
    hitList[hitCount++] = i;
  }
}

/**
 * Разбирает ряды на фигуры, отмечает их клетки как задетые и решает, какой бонус и где создать.
 * creations — пары (клетка, код бонуса).
 */
function collectGroups(c: Ctx, sa: number, sb: number, creations: number[]): void {
  const L = c.L;
  const piece = c.s.piece;
  const w = L.w;
  seen.fill(0, 0, L.n);
  for (let start = 0; start < L.n; start++) {
    if (seen[start] === 1 || (inH[start] === 0 && inV[start] === 0)) continue;
    const col = piece[start];
    let top = 0;
    let size = 0;
    stack[top++] = start;
    seen[start] = 1;
    let maxLen = 0;
    let corner = -1;
    let horizontalFour = false;
    while (top > 0) {
      const i = stack[--top];
      group[size++] = i;
      if (inH[i] > maxLen) maxLen = inH[i];
      if (inV[i] > maxLen) maxLen = inV[i];
      if (inH[i] > 0 && inV[i] > 0 && (corner < 0 || i < corner)) corner = i;
      if (inH[i] >= 4) horizontalFour = true;
      if (inH[i] > 0) {
        if (L.xs[i] > 0 && seen[i - 1] === 0 && inH[i - 1] > 0 && piece[i - 1] === col) {
          seen[i - 1] = 1;
          stack[top++] = i - 1;
        }
        if (L.xs[i] + 1 < w && seen[i + 1] === 0 && inH[i + 1] > 0 && piece[i + 1] === col) {
          seen[i + 1] = 1;
          stack[top++] = i + 1;
        }
      }
      if (inV[i] > 0) {
        if (i - w >= 0 && seen[i - w] === 0 && inV[i - w] > 0 && piece[i - w] === col) {
          seen[i - w] = 1;
          stack[top++] = i - w;
        }
        if (i + w < L.n && seen[i + w] === 0 && inV[i + w] > 0 && piece[i + w] === col) {
          seen[i + w] = 1;
          stack[top++] = i + w;
        }
      }
    }
    let code = 0;
    if (maxLen >= 5) code = L.bonusRainbow ? RAINBOW : 0;
    else if (corner >= 0) code = L.bonusBomb ? BOMB : 0;
    // Ракета летит поперёк ряда, из которого собрана.
    else if (maxLen === 4) code = L.bonusRocket ? (horizontalFour ? ROCKET_V : ROCKET_H) : 0;
    let where = -1;
    let lowest = -1;
    let count = 0;
    for (let k = 0; k < size; k++) {
      const i = group[k];
      addHit(i, 1);
      if (i === sb || (i === sa && where !== sb)) where = i;
      if (inH[i] === maxLen || inV[i] === maxLen) {
        // Клетки длинного ряда по возрастанию: берём среднюю.
        count++;
        if (lowest < 0 || i < lowest) lowest = i;
      }
    }
    if (code !== 0) {
      if (where < 0) {
        if (code === BOMB) where = corner;
        else {
          const stepSize = inH[lowest] === maxLen ? 1 : w;
          where = lowest + stepSize * ((Math.min(count, maxLen) - 1) >> 1);
        }
      }
      // Фишка в цепи остаётся на месте: бонус на ней не создаётся.
      if (c.s.chain[where] === 0) creations.push(where, code);
    }
  }
}

// ---------- зоны ----------

function zoneCell(c: Ctx, x: number, y: number, out: number[]): void {
  const L = c.L;
  if (x < 0 || y < 0 || x >= L.w || y >= L.h) return;
  const i = y * L.w + x;
  if (L.mask[i] === 1) out.push(i);
}

function zoneRect(c: Ctx, x0: number, y0: number, x1: number, y1: number, out: number[]): void {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) zoneCell(c, x, y, out);
}

function zoneOf(c: Ctx, kind: number, cell: number, color: number): number[] {
  const L = c.L;
  const x = L.xs[cell];
  const y = L.ys[cell];
  const out: number[] = [];
  switch (kind) {
    case Z_ROCKET_H:
      zoneRect(c, 0, y, L.w - 1, y, out);
      break;
    case Z_ROCKET_V:
      zoneRect(c, x, 0, x, L.h - 1, out);
      break;
    case Z_BOMB:
      zoneRect(c, x - 1, y - 1, x + 1, y + 1, out);
      break;
    case Z_CROSS:
    case Z_LIGHTNING:
      zoneRect(c, 0, y, L.w - 1, y, out);
      for (let yy = 0; yy < L.h; yy++) if (yy !== y) zoneCell(c, x, yy, out);
      break;
    case Z_ROWS_COLS:
      zoneRect(c, 0, y - 1, L.w - 1, y + 1, out);
      for (let yy = 0; yy < L.h; yy++) {
        if (yy >= y - 1 && yy <= y + 1) continue;
        zoneRect(c, x - 1, yy, x + 1, yy, out);
      }
      break;
    case Z_SQUARE5:
    case Z_VORTEX:
      zoneRect(c, x - 2, y - 2, x + 2, y + 2, out);
      break;
    case Z_ALL:
      zoneRect(c, 0, 0, L.w - 1, L.h - 1, out);
      break;
    case Z_CELL:
      out.push(cell);
      break;
    default: {
      // Радуга, вспышка, радуга + бонус: все фишки вида.
      const piece = c.s.piece;
      if (color !== 0) for (let i = 0; i < L.n; i++) if (piece[i] === color) out.push(i);
      if (kind === Z_RAINBOW && piece[cell] !== color) out.push(cell);
    }
  }
  return out;
}

function bonusZoneKind(code: number): number {
  if (code === ROCKET_H) return Z_ROCKET_H;
  if (code === ROCKET_V) return Z_ROCKET_V;
  if (code === BOMB) return Z_BOMB;
  return Z_RAINBOW;
}

/** Отмечает клетку зоны задетой; бонус в ней встаёт в очередь на срабатывание. */
function touch(c: Ctx, i: number): void {
  const p = c.s.piece[i];
  if (isBonus(p)) {
    c.s.piece[i] = EMPTY;
    queue.push(bonusZoneKind(p), i, 0);
  }
  addHit(i, 2);
}

function runQueue(c: Ctx, step: number): void {
  const piece = c.s.piece;
  for (let q = 0; q < queue.length; q += 3) {
    const kind = queue[q];
    const cell = queue[q + 1];
    let color = queue[q + 2];
    if ((kind === Z_RAINBOW || kind === Z_RAINBOW_ROCKET || kind === Z_RAINBOW_BOMB) && color === 0) {
      color = mostFrequentColor(piece, c.L.n);
    }
    const cells = zoneOf(c, kind, cell, color);
    if (kind === Z_RAINBOW_ROCKET || kind === Z_RAINBOW_BOMB) {
      if (c.ev) {
        const combo: ComboFired = kind === Z_RAINBOW_ROCKET ? 'rainbowRocket' : 'rainbowBomb';
        c.ev.push({ t: 'combo', step, combo, cell, other: comboOther, cells });
      }
      addHit(cell, 2);
      for (const i of cells) {
        if (c.s.chain[i] === 1) {
          addHit(i, 2);
          continue;
        }
        const code = kind === Z_RAINBOW_BOMB ? BOMB : rnd(c, 2) === 0 ? ROCKET_H : ROCKET_V;
        piece[i] = EMPTY;
        addHit(i, 2);
        queue.push(bonusZoneKind(code), i, 0);
      }
      continue;
    }
    if (c.ev) {
      if (kind <= Z_RAINBOW) {
        c.ev.push({ t: 'bonus', step, bonus: BONUS_NAMES[kind - 1], cell, cells });
      } else if (kind === Z_CROSS) c.ev.push({ t: 'combo', step, combo: 'rocketRocket', cell, other: comboOther, cells });
      else if (kind === Z_ROWS_COLS) c.ev.push({ t: 'combo', step, combo: 'rocketBomb', cell, other: comboOther, cells });
      else if (kind === Z_SQUARE5) c.ev.push({ t: 'combo', step, combo: 'bombBomb', cell, other: comboOther, cells });
      else if (kind === Z_ALL) c.ev.push({ t: 'combo', step, combo: 'rainbowRainbow', cell, other: comboOther, cells });
      else if (kind !== Z_CELL) {
        c.ev.push({ t: 'discharge', kind: dischargeKindName(kind - Z_LIGHTNING), center: cell, cells });
      }
    }
    for (const i of cells) touch(c, i);
  }
  queue = [];
}

// ---------- ступень каскада ----------

/** Одна ступень: ряды + накопленные срабатывания. Возвращает, изменилось ли поле. */
function wave(c: Ctx, step: number, sa: number, sb: number): boolean {
  const s = c.s;
  const L = c.L;
  const piece = s.piece;
  const w = L.w;
  hit.fill(0, 0, L.n);
  hitCount = 0;
  const creations: number[] = [];
  if (markRuns(c)) collectGroups(c, sa, sb, creations);
  const matched = hitCount;
  runQueue(c, step);
  // Ряд рядом с ящиком бьёт по ящику.
  for (let k = 0; k < matched; k++) {
    const i = hitList[k];
    if (L.xs[i] > 0 && piece[i - 1] === CRATE) addHit(i - 1, 2);
    if (L.xs[i] + 1 < w && piece[i + 1] === CRATE) addHit(i + 1, 2);
    if (i - w >= 0 && piece[i - w] === CRATE) addHit(i - w, 2);
    if (i + w < L.n && piece[i + w] === CRATE) addHit(i + w, 2);
  }
  if (hitCount === 0) return false;

  const ev = c.ev;
  const clearedCells: number[] = [];
  const clearedPieces: number[] = [];
  const obstacles: GameEvent[] = [];
  let removed = 0;
  for (let k = 0; k < hitCount; k++) {
    const i = hitList[k];
    const p = piece[i];
    if (p === CRATE) {
      s.crate[i]--;
      if (s.crate[i] === 0) {
        piece[i] = EMPTY;
        progress(c, L.crateGoal, 1);
      }
      if (ev) obstacles.push({ t: 'obstacle', step, kind: 'crate', cell: i, left: s.crate[i] });
      continue;
    }
    if (s.chain[i] === 1) {
      s.chain[i] = 0;
      if (ev) obstacles.push({ t: 'obstacle', step, kind: 'chain', cell: i, left: 0 });
      continue;
    }
    if (isChip(p)) {
      piece[i] = EMPTY;
      removed++;
      progress(c, L.collectGoal[p], 1);
      if (ev) {
        clearedCells.push(i);
        clearedPieces.push(p);
      }
    }
    if (s.ice[i] > 0) {
      s.ice[i]--;
      progress(c, L.iceGoal, 1);
      if (ev) obstacles.push({ t: 'obstacle', step, kind: 'ice', cell: i, left: s.ice[i] });
    }
  }
  if (ev) {
    if (clearedCells.length > 0) ev.push({ t: 'cleared', step, cells: clearedCells, pieces: clearedPieces });
    for (const o of obstacles) ev.push(o);
  }
  for (let k = 0; k < creations.length; k += 2) {
    const cell = creations[k];
    if (piece[cell] !== EMPTY) continue;
    piece[cell] = creations[k + 1];
    if (ev) ev.push({ t: 'bonusCreated', step, cell, bonus: BONUS_NAMES[creations[k + 1] - ROCKET_H] });
  }
  s.score += removed * 10 * step;
  if (c.gain && !c.finale && L.threshold > 0 && removed > 0 && s.charge < L.threshold) {
    s.charge = Math.min(L.threshold, s.charge + removed * step);
    if (ev) ev.push({ t: 'charge', value: s.charge, threshold: L.threshold, full: s.charge >= L.threshold });
  }
  flushGoals(c);
  return true;
}

// ---------- падение ----------

function fallVertical(c: Ctx, falls: number[], spawnCells: number[], spawnPieces: number[], drop: number[]): void {
  const L = c.L;
  const s = c.s;
  const piece = s.piece;
  const w = L.w;
  const colors = L.def.colors;
  for (let x = 0; x < w; x++) {
    let spawnedHere = 0;
    for (let y = L.h - 1; y >= 0; y--) {
      const i = y * w + x;
      if (L.mask[i] === 0 || piece[i] !== EMPTY) continue;
      let blocked = false;
      let from = -1;
      for (let yy = y - 1; yy >= 0; yy--) {
        const j = yy * w + x;
        if (L.mask[j] === 0) continue;
        const p = piece[j];
        if (p === EMPTY) continue;
        if (p === CRATE || s.chain[j] === 1) blocked = true;
        else from = j;
        break;
      }
      if (from >= 0) {
        piece[i] = piece[from];
        piece[from] = EMPTY;
        falls.push(from, i);
      } else if (!blocked) {
        piece[i] = rnd(c, colors) + 1;
        spawnedHere++;
        spawnCells.push(i);
        spawnPieces.push(piece[i]);
        drop.push(y + spawnedHere);
      }
    }
  }
}

/** Пустая клетка под преградой берёт фишку по диагонали сверху. */
function slideDiagonal(c: Ctx, falls: number[]): boolean {
  const L = c.L;
  const s = c.s;
  const w = L.w;
  for (let y = L.h - 1; y >= 1; y--) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (L.mask[i] === 0 || s.piece[i] !== EMPTY) continue;
      for (let side = -1; side <= 1; side += 2) {
        const xx = x + side;
        if (xx < 0 || xx >= w) continue;
        const j = i - w + side;
        if (L.mask[j] === 1 && movable(s, j)) {
          s.piece[i] = s.piece[j];
          s.piece[j] = EMPTY;
          falls.push(j, i);
          return true;
        }
      }
    }
  }
  return false;
}

function collectAcorns(c: Ctx): boolean {
  const L = c.L;
  const s = c.s;
  let any = false;
  for (let x = 0; x < L.w; x++) {
    const i = L.bottom[x];
    if (i >= 0 && s.piece[i] === ACORN) {
      s.piece[i] = EMPTY;
      progress(c, L.acornGoal, 1);
      if (c.ev) c.ev.push({ t: 'acorn', cell: i });
      any = true;
    }
  }
  if (any) flushGoals(c);
  return any;
}

function settle(c: Ctx): void {
  const ev = c.ev;
  for (let guard = 0; guard < CELLS; guard++) {
    for (let inner = 0; inner < CELLS * MAX_SIZE; inner++) {
      const falls: number[] = [];
      const spawnCells: number[] = [];
      const spawnPieces: number[] = [];
      const drop: number[] = [];
      fallVertical(c, falls, spawnCells, spawnPieces, drop);
      if (ev) {
        if (falls.length > 0) ev.push({ t: 'fell', moves: falls });
        if (spawnCells.length > 0) ev.push({ t: 'spawned', cells: spawnCells, pieces: spawnPieces, drop });
      }
      const slide: number[] = [];
      if (!slideDiagonal(c, slide)) break;
      if (ev) ev.push({ t: 'fell', moves: slide });
    }
    if (!collectAcorns(c)) break;
  }
}

function resolve(c: Ctx, sa: number, sb: number): void {
  for (let step = 1; step < 1000; step++) {
    if (!wave(c, step, step === 1 ? sa : -1, step === 1 ? sb : -1)) break;
    settle(c);
  }
}

// ---------- перемешивание ----------

function shuffleBoard(c: Ctx, free: boolean): boolean {
  const s = c.s;
  const L = c.L;
  const cells: number[] = [];
  for (let i = 0; i < L.n; i++) if (isChip(s.piece[i]) && s.chain[i] === 0) cells.push(i);
  const m = cells.length;
  if (m < 2) return false;
  const original = cells.map((i) => s.piece[i]);
  const values = original.slice();
  let ok = false;
  for (let attempt = 0; attempt < 120 && !ok; attempt++) {
    for (let k = m - 1; k > 0; k--) {
      const j = rnd(c, k + 1);
      const tmp = values[k];
      values[k] = values[j];
      values[j] = tmp;
    }
    for (let k = 0; k < m; k++) s.piece[cells[k]] = values[k];
    if (anyMatch(s.piece, L)) continue;
    const total = countMoves(s, 2) >> 8;
    ok = total >= 2 || (attempt >= 60 && total >= 1);
  }
  if (!ok) {
    for (let k = 0; k < m; k++) s.piece[cells[k]] = original[k];
    return false;
  }
  if (c.ev) c.ev.push({ t: 'shuffle', free, cells, pieces: values });
  return true;
}

// ---------- конец действия ----------

function win(c: Ctx): void {
  const s = c.s;
  const L = c.L;
  const base = L.def.moves;
  // Звёзды — от базовой нормы: добавленные ходы остаток не увеличивают.
  const baseLeft = base - s.movesUsed;
  s.status = STATUS_WON;
  s.stars = baseLeft * 2 >= base ? 3 : baseLeft * 4 >= base ? 2 : 1;
  s.movesLeftAtWin = s.movesLeft;
  c.finale = true;
  c.gain = false;
  const kinds: number[] = [];
  if (L.bonusRocket) kinds.push(ROCKET_H);
  if (L.bonusBomb) kinds.push(BOMB);
  if (L.bonusRainbow) kinds.push(RAINBOW);
  if (kinds.length > 0) {
    for (let k = 0; k < s.movesLeft; k++) {
      const free: number[] = [];
      for (let i = 0; i < L.n; i++) if (isChip(s.piece[i]) && s.chain[i] === 0) free.push(i);
      if (free.length === 0) break;
      const cell = free[rnd(c, free.length)];
      let code = kinds[rnd(c, kinds.length)];
      if (code === ROCKET_H && rnd(c, 2) === 1) code = ROCKET_V;
      s.piece[cell] = code;
      s.score += 50;
      if (c.ev) c.ev.push({ t: 'endBonus', cell, bonus: BONUS_NAMES[code - ROCKET_H] });
    }
    // Взрываются все бонусы на поле, пока они не кончатся.
    for (let round = 0; round < CELLS; round++) {
      let first = -1;
      for (let i = 0; i < L.n && first < 0; i++) if (isBonus(s.piece[i])) first = i;
      if (first < 0) break;
      const code = s.piece[first];
      s.piece[first] = EMPTY;
      queue.push(bonusZoneKind(code), first, 0);
      resolve(c, -1, -1);
    }
  }
  s.movesLeft = 0;
  if (c.ev) c.ev.push({ t: 'win', stars: s.stars, movesLeft: s.movesLeftAtWin, score: s.score });
}

function lose(c: Ctx, reason: number): void {
  const s = c.s;
  s.status = STATUS_LOST;
  s.loseReason = reason;
  if (c.ev) {
    c.ev.push({
      t: 'lose',
      reason: reason === LOSE_NO_MOVES ? 'noMoves' : 'deadBoard',
      canExtend: reason === LOSE_NO_MOVES && s.extraMovesUsed < MAX_EXTRA_MOVES_USES,
    });
  }
}

/** Победа, мёртвое поле, проигрыш — после любого действия, изменившего поле. */
function finish(c: Ctx): void {
  const s = c.s;
  if (goalsDone(s)) {
    win(c);
    return;
  }
  if (s.movesLeft <= 0 && !(c.L.threshold > 0 && s.charge >= c.L.threshold)) {
    lose(c, LOSE_NO_MOVES);
    return;
  }
  const counts = ensureMoves(c);
  if (counts < 0) return;
  if (s.movesLeft <= 0 && (counts & 255) === 0) lose(c, LOSE_NO_MOVES);
}

/**
 * Мёртвое поле: меньше 2 ходов — бесплатное перемешивание (не больше 3 за попытку).
 * Возвращает счёт ходов (как countMoves) или -1, если ходов нет совсем и попытка проиграна.
 */
function ensureMoves(c: Ctx): number {
  const s = c.s;
  let counts = countMoves(s, 2);
  if (counts >> 8 < 2) {
    counts = countMoves(s, 0);
    let total = counts >> 8;
    if (s.shufflesUsed < MAX_FREE_SHUFFLES) {
      if (shuffleBoard(c, true)) {
        s.shufflesUsed++;
        counts = countMoves(s, 0);
        total = counts >> 8;
      }
    }
    if (total === 0) {
      lose(c, LOSE_DEAD_BOARD);
      return -1;
    }
  }
  return counts;
}

function reject(state: GameState, ev: GameEvent[] | null, reason: RejectReason, a?: number, b?: number): GameState {
  if (ev) {
    const e: GameEvent = { t: 'reject', reason };
    if (a !== undefined) e.a = a;
    if (b !== undefined) e.b = b;
    ev.push(e);
  }
  return state;
}

/** Ставит в очередь срабатывания бонусов после обмена a → b (фишки уже поменяны). */
function queueSwapBonuses(c: Ctx, a: number, b: number): void {
  const s = c.s;
  const L = c.L;
  const pa = s.piece[a]; // то, что пришло в a (было в b)
  const pb = s.piece[b]; // то, что пришло в b (фишка под пальцем)
  const ba = isBonus(pa);
  const bb = isBonus(pb);
  if (ba && bb) {
    s.piece[a] = EMPTY;
    s.piece[b] = EMPTY;
    const rockets = (pa <= ROCKET_V ? 1 : 0) + (pb <= ROCKET_V ? 1 : 0);
    const bombs = (pa === BOMB ? 1 : 0) + (pb === BOMB ? 1 : 0);
    const rainbows = (pa === RAINBOW ? 1 : 0) + (pb === RAINBOW ? 1 : 0);
    let combo = 0;
    if (rainbows === 2 && L.comboRainbow) combo = Z_ALL;
    else if (rainbows === 1 && rockets === 1 && L.comboRainbow) combo = Z_RAINBOW_ROCKET;
    else if (rainbows === 1 && bombs === 1 && L.comboRainbow) combo = Z_RAINBOW_BOMB;
    else if (rockets === 2 && L.comboRR) combo = Z_CROSS;
    else if (rockets === 1 && bombs === 1 && L.comboRB) combo = Z_ROWS_COLS;
    else if (bombs === 2 && L.comboBB) combo = Z_SQUARE5;
    if (combo !== 0) {
      comboOther = a;
      queue.push(combo, b, 0, Z_CELL, a, 0);
    } else {
      // Сочетание ещё не введено: два отдельных бонуса.
      queue.push(bonusZoneKind(pb), b, 0, bonusZoneKind(pa), a, 0);
    }
    return;
  }
  if (bb) {
    s.piece[b] = EMPTY;
    queue.push(bonusZoneKind(pb), b, pb === RAINBOW ? pa : 0);
  } else if (ba) {
    s.piece[a] = EMPTY;
    queue.push(bonusZoneKind(pa), a, pa === RAINBOW ? pb : 0);
  }
}

function run(state: GameState, action: Action, ev: GameEvent[] | null): GameState {
  const L = state.level;
  queue = [];
  comboOther = -1;
  if (action.t === 'extraMoves') {
    if (state.status !== STATUS_LOST || state.loseReason !== LOSE_NO_MOVES) {
      return reject(state, ev, state.status === STATUS_PLAYING ? 'extraMovesNotOffered' : 'finished');
    }
    if (state.extraMovesUsed >= MAX_EXTRA_MOVES_USES) return reject(state, ev, 'extraMovesLimit');
    const s = cloneState(state);
    s.status = STATUS_PLAYING;
    s.loseReason = 0;
    s.movesLeft += EXTRA_MOVES;
    s.extraMovesUsed++;
    if (ev) ev.push({ t: 'extraMoves', added: EXTRA_MOVES, left: s.movesLeft, used: s.extraMovesUsed });
    ensureMoves({ s, L, ev, gain: false, finale: false });
    return s;
  }
  if (action.t === 'undo') {
    if (state.status === STATUS_WON) return reject(state, ev, 'finished');
    if (state.undoUsed >= 1) return reject(state, ev, 'undoUsed');
    const prev = state.prev;
    if (prev === null) return reject(state, ev, state.status === STATUS_PLAYING ? 'nothingToUndo' : 'finished');
    const s = cloneState(prev);
    // Генератор не откатывается: повтор того же хода даст другие фишки сверху.
    s.rng = state.rng;
    s.undoUsed = 1;
    if (ev) {
      ev.push({
        t: 'undone',
        pieces: Array.from(s.piece),
        ice: Array.from(s.ice),
        crates: Array.from(s.crate),
        chains: Array.from(s.chain),
        movesLeft: s.movesLeft,
        charge: s.charge,
        threshold: L.threshold,
        goalsLeft: Array.from(s.goalsLeft),
        score: s.score,
      });
    }
    return s;
  }
  if (state.status !== STATUS_PLAYING) return reject(state, ev, 'finished');

  if (action.t === 'booster') {
    const used = state.hammersUsed + state.glovesUsed + state.shuffleBoostersUsed;
    if (used >= MAX_BOOSTERS) return reject(state, ev, 'boosterLimit');
    if (action.kind === 'shuffle') {
      const s = cloneState(state);
      const c: Ctx = { s, L, ev, gain: false, finale: false };
      if (ev) ev.push({ t: 'booster', kind: 'shuffle' });
      if (!shuffleBoard(c, false)) {
        if (ev) ev.pop();
        return reject(state, ev, 'shuffleFailed');
      }
      s.shuffleBoostersUsed++;
      finish(c);
      return s;
    }
    if (action.kind === 'hammer') {
      const a = action.a;
      if (!inBoard(L, a)) return reject(state, ev, 'badCell', a);
      const p = state.piece[a];
      if (p === ACORN || (p === EMPTY && state.ice[a] === 0)) return reject(state, ev, 'badTarget', a);
      const s = cloneState(state);
      const c: Ctx = { s, L, ev, gain: false, finale: false };
      s.hammersUsed++;
      if (ev) ev.push({ t: 'booster', kind: 'hammer', a });
      queue.push(Z_CELL, a, 0);
      resolve(c, -1, -1);
      finish(c);
      return s;
    }
    const a = action.a;
    const b = action.b;
    if (!inBoard(L, a) || !inBoard(L, b) || a === b) return reject(state, ev, 'badCell', a, b);
    if (!movable(state, a) || !movable(state, b)) return reject(state, ev, 'badTarget', a, b);
    const s = cloneState(state);
    const c: Ctx = { s, L, ev, gain: false, finale: false };
    s.glovesUsed++;
    const tmp = s.piece[a];
    s.piece[a] = s.piece[b];
    s.piece[b] = tmp;
    if (ev) ev.push({ t: 'booster', kind: 'glove', a, b });
    resolve(c, a, b);
    finish(c);
    return s;
  }

  const a = action.a;
  const b = action.b;
  if (!inBoard(L, a) || !inBoard(L, b) || !adjacent(L, a, b)) return reject(state, ev, 'badCell', a, b);
  const kind = swapKind(state, a, b);
  if (kind === 0) {
    return reject(state, ev, movable(state, a) && movable(state, b) ? 'noMatch' : 'badCell', a, b);
  }
  const full = L.threshold > 0 && state.charge >= L.threshold;
  const discharge = action.t === 'discharge';
  if (discharge) {
    if (!full) return reject(state, ev, 'chargeNotFull', a, b);
    if (kind === 2) return reject(state, ev, 'noMatch', a, b);
  } else {
    if (full && kind !== 2) return reject(state, ev, 'mustDischarge', a, b);
    if (state.movesLeft <= 0) return reject(state, ev, 'noMoves', a, b);
  }

  const s = cloneState(state);
  const c: Ctx = { s, L, ev, gain: !discharge, finale: false };
  const moved = s.piece[a];
  s.piece[a] = s.piece[b];
  s.piece[b] = moved;
  if (ev) ev.push({ t: 'swap', a, b });
  if (discharge) {
    s.charge = 0;
    s.discharges++;
    if (ev) ev.push({ t: 'charge', value: 0, threshold: L.threshold, full: false });
    // Вспышка: вид фишки, которой сделан ход (если под пальцем бонус — вид второй фишки).
    const color = isChip(moved) ? moved : s.piece[a];
    queue.push(Z_LIGHTNING + s.dischargeKind, b, color);
  } else {
    s.prev = state.prev === null ? state : { ...state, prev: null };
    s.movesLeft--;
    s.movesUsed++;
    if (ev) ev.push({ t: 'moves', left: s.movesLeft });
  }
  if (kind >= 2) queueSwapBonuses(c, a, b);
  resolve(c, a, b);
  finish(c);
  return s;
}

/**
 * Один шаг игры. Возвращает новое состояние и события для отрисовки.
 * Недопустимое действие даёт событие reject и то же самое состояние.
 */
export function step(state: GameState, action: Action): StepResult {
  const events: GameEvent[] = [];
  const next = run(state, action, events);
  return { state: next, events };
}

/** То же, что step, но без событий (быстрее; для ботов и сервера). */
export function stepQuiet(state: GameState, action: Action): GameState {
  return run(state, action, null);
}
