// Общие типы и данные: уровень, журнал, события, таблицы из ТЗ.
import { compileLevel, createLevel, type DischargeKind, type LevelDef } from '@storm/engine';
import { LEVEL_FILES } from './levels';

export type {
  Action,
  AttemptOptions,
  BonusName,
  BonusPiece,
  BoosterKind,
  ComboFired,
  ComboName,
  DischargeKind,
  GameEvent,
  Goal,
  Journal,
  LevelDef,
  LoseReason,
  Move,
  Outcome,
  RejectReason,
  ReplayError,
  ReplayResult,
} from '@storm/engine';

export type Band = 'tutorial' | 'ramp' | 'main' | 'hard';
export type Role = 'lesson' | 'easy' | 'normal' | 'hard' | 'rest';

/** Файл уровня: правила для движка + сведения для конвейера и интерфейса. */
export interface LevelFile extends LevelDef {
  band: Band;
  role: Role;
  /** Что вводит или закрепляет уровень (для отчётов). */
  note: string;
  /** Вид разряда, выбранный заранее («Советую»). */
  recommendedDischarge: DischargeKind;
}

/** Единый порядок ввода нового на поле (ТЗ 5.2). */
export const INTRO_LEVEL = {
  discharge: 1,
  rocket: 4,
  ice: 8,
  dischargeChoice: 12,
  bomb: 16,
  crate: 21,
  rainbow: 26,
  chain: 31,
  rocketRocket: 36,
  acorn: 41,
  rocketBomb: 46,
  bombBomb: 46,
  rainbowBonus: 51,
  vortex: 56,
} as const;

export interface BotRanges {
  weak: [number, number];
  greedy: [number, number];
  strong: [number, number];
  /** Минимальная разница побед сильного и слабого ботов, пункты. */
  skillGap: number;
}

/** Диапазоны долей побед ботов, проценты (ТЗ 5.7). */
export const BOT_RANGES: Record<Band, BotRanges> = {
  tutorial: { weak: [40, 70], greedy: [93, 100], strong: [95, 100], skillGap: 15 },
  ramp: { weak: [25, 50], greedy: [84, 97], strong: [90, 100], skillGap: 30 },
  main: { weak: [10, 35], greedy: [69, 88], strong: [70, 95], skillGap: 30 },
  hard: { weak: [3, 15], greedy: [38, 56], strong: [45, 75], skillGap: 30 },
};

export function bandOf(levelId: number, hard = false): Band {
  if (levelId <= 10) return 'tutorial';
  if (levelId <= 50) return 'ramp';
  return hard ? 'hard' : 'main';
}

export const LEVELS: readonly LevelFile[] = LEVEL_FILES;

export function getLevel(id: number): LevelFile {
  const level = LEVELS.find((l) => l.id === id);
  if (!level) throw new Error('no level ' + id);
  return level;
}

/** Проверка файла уровня по правилам ТЗ (5.1, 5.2, 5.6, 3.1). Возвращает список нарушений. */
export function validateLevelFile(level: LevelFile): string[] {
  const errors: string[] = [];
  const add = (text: string): void => {
    errors.push('уровень ' + level.id + ': ' + text);
  };
  try {
    compileLevel(level);
    createLevel(level, 1);
  } catch (e) {
    add('движок не принимает: ' + (e as Error).message);
    return errors;
  }
  if (level.width < 6 || level.height < 6 || level.width > 8 || level.height > 8) add('поле должно быть от 6×6 до 8×8');
  if (level.colors < 4 || level.colors > 6) add('видов фишек должно быть 4–6');
  if (level.moves > 40) add('норма ходов больше 40');
  const t = level.chargeThreshold;
  if (t !== 0 && (t < 15 || t > 40 || t % 5 !== 0)) add('порог шкалы вне 15–40 с шагом 5');
  if (level.band !== bandOf(level.id, level.band === 'hard')) add('полоса не соответствует номеру');
  const has = (name: string): boolean => (level.enabledBonuses as string[]).includes(name);
  if (has('rocket') && level.id < INTRO_LEVEL.rocket) add('ракета до уровня 4');
  if (has('bomb') && level.id < INTRO_LEVEL.bomb) add('бомба до уровня 16');
  if (has('rainbow') && level.id < INTRO_LEVEL.rainbow) add('радуга до уровня 26');
  const combo = (name: string): boolean => (level.enabledCombos as string[]).includes(name);
  if (combo('rocketRocket') && level.id < INTRO_LEVEL.rocketRocket) add('сочетание ракета + ракета до уровня 36');
  if ((combo('rocketBomb') || combo('bombBomb')) && level.id < INTRO_LEVEL.rocketBomb) add('сочетания с бомбой до уровня 46');
  if (combo('rainbowBonus') && level.id < INTRO_LEVEL.rainbowBonus) add('сочетание с радугой до уровня 51');
  const kinds = level.dischargeKinds;
  if (kinds.includes('flash') && level.id < INTRO_LEVEL.dischargeChoice) add('«Вспышка» до уровня 12');
  if (kinds.includes('vortex') && level.id < INTRO_LEVEL.vortex) add('«Вихрь» до уровня 56');
  if (!kinds.includes(level.recommendedDischarge)) add('советуемый вид разряда недоступен');
  const text = level.layout.join('');
  if (level.ice && level.ice.join('').replace(/0/g, '') !== '' && level.id < INTRO_LEVEL.ice) add('лёд до уровня 8');
  if (/[CD]/.test(text) && level.id < INTRO_LEVEL.crate) add('ящик до уровня 21');
  if (level.chains && level.chains.join('').includes('1') && level.id < INTRO_LEVEL.chain) add('цепь до уровня 31');
  if (text.includes('A') && level.id < INTRO_LEVEL.acorn) add('жёлудь до уровня 41');
  return errors;
}
