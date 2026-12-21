// Типы движка. Только целые числа; клетка — индекс y * width + x.

/** Код содержимого клетки. 0 — пусто, 1..6 — фишка вида 1..6. */
export const EMPTY = 0;
export const MAX_COLORS = 6;
export const ROCKET_H = 7; // ракета вдоль ряда
export const ROCKET_V = 8; // ракета вдоль столбца
export const BOMB = 9;
export const RAINBOW = 10;
export const ACORN = 11;
export const CRATE = 12;

export const MAX_SIZE = 8;
export const MAX_FREE_SHUFFLES = 3;
export const MAX_EXTRA_MOVES_USES = 4;
export const EXTRA_MOVES = 5;
export const MAX_HELP_MOVES = 5;
export const MAX_BOOSTERS = 20;
export const MAX_JOURNAL_ENTRIES = 120;
export const ENGINE_VERSION = 'storm-engine-1';

export type BonusName = 'rocket' | 'bomb' | 'rainbow';
export type ComboName = 'rocketRocket' | 'rocketBomb' | 'bombBomb' | 'rainbowBonus';
export type DischargeKind = 'lightning' | 'flash' | 'vortex';
export type BoosterKind = 'hammer' | 'glove' | 'shuffle';

export type Goal =
  | { type: 'collect'; color: number; count: number }
  | { type: 'ice'; count?: number }
  | { type: 'crates'; count?: number }
  | { type: 'acorns'; count?: number };

/**
 * Описание уровня (JSON).
 * layout — строки поля сверху вниз, по символу на клетку:
 *   '.' случайная фишка, '#' или ' ' — клетки нет, '1'..'6' — фишка вида,
 *   'H'/'V' — ракета (ряд/столбец), 'B' — бомба, 'R' — радуга, 'A' — жёлудь,
 *   'C' — ящик на 1 удар, 'D' — ящик на 2 удара.
 * ice — строки слоёв льда ('0'..'2'), chains — строки цепей ('0'/'1'); можно не задавать.
 */
export interface LevelDef {
  id: number;
  version: number;
  width: number;
  height: number;
  /** Число видов фишек, 1..6 (в игре 4–6). */
  colors: number;
  /** Базовая норма ходов. */
  moves: number;
  /** Порог шкалы разряда; 0 — уровень без разряда. */
  chargeThreshold: number;
  goals: Goal[];
  layout: string[];
  ice?: string[];
  chains?: string[];
  /**
   * Разрешить стартовое поле без двух допустимых ходов (только для стендов и тестов).
   * Без этого флага createLevel бросает ошибку, если не смог собрать поле с 2 ходами.
   */
  allowDeadStart?: boolean;
  /** Введённые бонусы: фигура невведённого бонуса бонус не создаёт. */
  enabledBonuses: BonusName[];
  /** Введённые сочетания: невведённое срабатывает как два отдельных бонуса. */
  enabledCombos: ComboName[];
  /** Какие виды разряда можно выбрать на уровне. */
  dischargeKinds: DischargeKind[];
}

/** Условия попытки: то, что выбирает игрок или выдаёт защита от «стены». */
export interface AttemptOptions {
  dischargeKind?: DischargeKind;
  /** Бесплатные ходы защиты от «стены», 0..5; в базовую норму не входят. */
  helpMoves?: number;
  /** Бонусы, выставленные на поле до первого хода (бустеры перед уровнем, серия побед). */
  startBonuses?: BonusName[];
}

export type Action =
  | { t: 'swap'; a: number; b: number }
  | { t: 'discharge'; a: number; b: number }
  | { t: 'booster'; kind: 'hammer'; a: number }
  | { t: 'booster'; kind: 'glove'; a: number; b: number }
  | { t: 'booster'; kind: 'shuffle' }
  | { t: 'extraMoves' }
  /** «Страховка»: вернуть последний обычный ход-обмен, один раз за уровень. */
  | { t: 'undo' };

export type RejectReason =
  | 'finished' // уровень окончен
  | 'badCell' // клетки нет, она не соседняя или фишку нельзя двигать
  | 'noMatch' // обмен не даёт ряда
  | 'noMoves' // ходы кончились
  | 'mustDischarge' // шкала полна: обмен с рядом делается действием discharge
  | 'chargeNotFull'
  | 'boosterLimit'
  | 'badTarget' // бустер нельзя применить к этой клетке
  | 'extraMovesNotOffered' // «+5 ходов» доступно только в окне проигрыша
  | 'extraMovesLimit'
  | 'shuffleFailed'
  | 'undoUsed' // «страховка» уже потрачена
  | 'nothingToUndo'; // последнее действие — не обычный ход-обмен (разряд, бустер, «+5 ходов») или ходов ещё не было

export type BonusPiece = 'rocketH' | 'rocketV' | 'bomb' | 'rainbow';
export type ComboFired =
  | 'rocketRocket'
  | 'rocketBomb'
  | 'bombBomb'
  | 'rainbowRocket'
  | 'rainbowBomb'
  | 'rainbowRainbow';
export type LoseReason = 'noMoves' | 'deadBoard';

/** События для отрисовки — строго в порядке, в котором их надо проигрывать. */
export type GameEvent =
  /** Обмен соседних клеток a и b выполнен (a — фишка под пальцем). */
  | { t: 'swap'; a: number; b: number }
  /** Действие отклонено, состояние не изменилось. */
  | { t: 'reject'; reason: RejectReason; a?: number; b?: number }
  /** Осталось ходов. */
  | { t: 'moves'; left: number }
  /** Применён бустер. */
  | { t: 'booster'; kind: BoosterKind; a?: number; b?: number }
  /** Разряд: вид, центр и зона действия (клетки). */
  | { t: 'discharge'; kind: DischargeKind; center: number; cells: number[] }
  /** Сработал бонус в клетке cell; cells — зона действия. step — ступень каскада. */
  | { t: 'bonus'; step: number; bonus: BonusPiece; cell: number; cells: number[] }
  /**
   * Сработало сочетание в клетке cell; other — клетка второго бонуса (он тоже исчезает);
   * cells — зона (для радуги с бонусом — клетки, которые стали бонусами и сработают следом).
   */
  | { t: 'combo'; step: number; combo: ComboFired; cell: number; other: number; cells: number[] }
  /** Исчезли фишки: cells[i] — клетка, pieces[i] — вид фишки (1..6). */
  | { t: 'cleared'; step: number; cells: number[]; pieces: number[] }
  /** Снят слой препятствия; left — сколько слоёв/ударов осталось (0 — снято совсем). */
  | { t: 'obstacle'; step: number; kind: 'ice' | 'crate' | 'chain'; cell: number; left: number }
  /** Создан бонус на месте ряда. */
  | { t: 'bonusCreated'; step: number; cell: number; bonus: BonusPiece }
  /**
   * Упали: пары [from, to] подряд, применять по порядку. За одну ступень может прийти несколько
   * событий fell и spawned вперемешку (падение, появление, сдвиг по диагонали под преграду, снова падение).
   */
  | { t: 'fell'; moves: number[] }
  /** Появились сверху: cells[i] — клетка, pieces[i] — код, drop[i] — с какой высоты (в клетках) падает. */
  | { t: 'spawned'; cells: number[]; pieces: number[]; drop: number[] }
  /** Жёлудь дошёл до низа и собран. */
  | { t: 'acorn'; cell: number }
  /** Заряд изменился. */
  | { t: 'charge'; value: number; threshold: number; full: boolean }
  /** Цель продвинулась: index — номер цели уровня, left — сколько осталось. */
  | { t: 'goal'; index: number; left: number }
  /** Перемешивание: новое содержимое клеток. free — бесплатное (мёртвое поле). */
  | { t: 'shuffle'; free: boolean; cells: number[]; pieces: number[] }
  /** Остаток хода превратился в бонус (конец уровня). */
  | { t: 'endBonus'; cell: number; bonus: BonusPiece }
  /** Добавлены ходы («+5 ходов»). */
  | { t: 'extraMoves'; added: number; left: number; used: number }
  /**
   * «Страховка»: последний ход-обмен отменён. Содержимое всех клеток (длина width × height):
   * pieces — коды, ice — слои льда, crates — удары ящика, chains — цепи. Плюс счётчики после отмены.
   */
  | {
      t: 'undone';
      pieces: number[];
      ice: number[];
      crates: number[];
      chains: number[];
      movesLeft: number;
      charge: number;
      threshold: number;
      goalsLeft: number[];
      score: number;
    }
  /** Победа. movesLeft — остаток ходов до салюта. */
  | { t: 'win'; stars: number; movesLeft: number; score: number }
  /** Проигрыш (при reason = noMoves можно ответить действием extraMoves). */
  | { t: 'lose'; reason: LoseReason; canExtend: boolean };

export const STATUS_PLAYING = 0;
export const STATUS_WON = 1;
export const STATUS_LOST = 2;

/** Разобранный уровень: неизменяемая часть состояния. */
export interface CompiledLevel {
  def: LevelDef;
  w: number;
  h: number;
  n: number;
  mask: Uint8Array;
  xs: Int8Array;
  ys: Int8Array;
  /** Нижняя существующая клетка каждого столбца или -1. */
  bottom: Int8Array;
  threshold: number;
  bonusRocket: boolean;
  bonusBomb: boolean;
  bonusRainbow: boolean;
  comboRR: boolean;
  comboRB: boolean;
  comboBB: boolean;
  comboRainbow: boolean;
  /** Индекс цели «собрать фишки вида c» или -1 (индекс массива — вид). */
  collectGoal: Int8Array;
  iceGoal: number;
  crateGoal: number;
  acornGoal: number;
}

/** Состояние поля. Не изменяйте его снаружи: step возвращает новое. */
export interface GameState {
  level: CompiledLevel;
  piece: Int8Array;
  ice: Int8Array;
  crate: Int8Array;
  chain: Int8Array;
  goalsLeft: Int16Array;
  rng: number;
  /** 0 — идёт игра, 1 — победа, 2 — проигрыш. */
  status: number;
  /** 0 — нет, 1 — кончились ходы, 2 — мёртвое поле. */
  loseReason: number;
  movesLeft: number;
  /** Сколько ходов потрачено. */
  movesUsed: number;
  charge: number;
  /** 0 — молния, 1 — вспышка, 2 — вихрь. */
  dischargeKind: number;
  discharges: number;
  stars: number;
  score: number;
  shufflesUsed: number;
  extraMovesUsed: number;
  hammersUsed: number;
  glovesUsed: number;
  shuffleBoostersUsed: number;
  helpMoves: number;
  /** Остаток ходов в момент победы (до салюта). */
  movesLeftAtWin: number;
  /** Сколько раз использована «страховка» (0 или 1). */
  undoUsed: number;
  /** Состояние до последнего обычного хода-обмена (для «страховки») или null. */
  prev: GameState | null;
}

export interface StepResult {
  state: GameState;
  events: GameEvent[];
}

export interface Move {
  a: number;
  b: number;
  /** Обмен даёт ряд. */
  match: boolean;
  /** Обмен запускает бонус или сочетание. */
  bonus: boolean;
}

/** Журнал прохождения — то, что клиент отправляет серверу (ТЗ 8.2). */
export interface Journal {
  engineVersion: string;
  levelId: number;
  levelVersion: number;
  attempt: number;
  dischargeKind: DischargeKind;
  baseMoves: number;
  helpMoves: number;
  /** Бесплатный бустер защиты выдан (движок не проверяет запасы бустеров). */
  helpBooster?: boolean;
  startBonuses?: BonusName[];
  /** Ходы, разряды, бустеры и «+5 ходов» по порядку; не больше 120. */
  actions: Action[];
}

export interface Outcome {
  status: 'playing' | 'won' | 'lost';
  loseReason: LoseReason | null;
  stars: number;
  score: number;
  movesLeft: number;
  movesUsed: number;
  discharges: number;
  extraMovesUsed: number;
  hammersUsed: number;
  glovesUsed: number;
  shuffleBoostersUsed: number;
  freeShuffles: number;
  undoUsed: number;
  goalsLeft: number[];
  /** Отпечаток итогового состояния (беззнаковое 32-битное). */
  hash: number;
}

export type ReplayError =
  | 'engineVersion'
  | 'levelMismatch'
  | 'baseMoves'
  | 'journalTooLong'
  | 'badOptions'
  | 'illegalAction';

/** Потолки помощи защиты от «стены» для этой попытки (их считает сервер по числу проигрышей подряд). */
export interface HelpLimits {
  maxHelpMoves: number;
  helpBoosterAllowed: boolean;
}

export type ReplayResult =
  | { ok: true; outcome: Outcome }
  | { ok: false; error: ReplayError; index?: number; reason?: RejectReason };
