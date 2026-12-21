// Тексты игры (ТЗ 8.1, «Тексты»): ключи, подстановки, множественное число.
import ru from '../locales/ru.json';
import en from '../locales/en.json';

export type Lang = 'ru' | 'en';
export type PluralForms = Partial<Record<Intl.LDMLPluralRule, string>> & { other: string };

export interface LocaleEntry {
  /** Строка или формы множественного числа (выбор по подстановке {n}). */
  t: string | PluralForms;
  /** Пояснение для переводчика. */
  note: string;
  /** Предел длины в знаках. */
  max: number;
  /** Короткая форма для тесных кнопок. */
  short?: string;
}

export type Locale = Record<string, LocaleEntry>;

export const LOCALES: Record<Lang, Locale> = { ru: ru as Locale, en: en as Locale };
export const LANGS: readonly Lang[] = ['ru', 'en'];

/** Язык по коду Telegram: ru, be, kk → русский; uk и все остальные → английский (ТЗ 6.5). */
export function pickLang(code: string | null | undefined): Lang {
  const base = (code ?? '').toLowerCase().split(/[-_]/)[0];
  return base === 'ru' || base === 'be' || base === 'kk' ? 'ru' : 'en';
}

export type TextParams = Record<string, string | number>;

const pluralRules: Partial<Record<Lang, Intl.PluralRules>> = {};
const numberFormats: Partial<Record<Lang, Intl.NumberFormat>> = {};

function rules(lang: Lang): Intl.PluralRules {
  return (pluralRules[lang] ??= new Intl.PluralRules(lang));
}

export function formatNumber(lang: Lang, n: number): string {
  return (numberFormats[lang] ??= new Intl.NumberFormat(lang)).format(n);
}

/** Имена подстановок строки: «Ещё {n} ходов» → ['n']. */
export function placeholders(text: string): string[] {
  const out: string[] = [];
  const re = /\{(\w+)\}/g;
  for (let m = re.exec(text); m; m = re.exec(text)) if (!out.includes(m[1])) out.push(m[1]);
  return out.sort();
}

const NBSP = '\u00a0';

/** Текст по ключу. Неизвестный ключ возвращается как есть — тест не даёт такому попасть в сборку. */
export function translate(lang: Lang, key: string, params?: TextParams, short = false): string {
  const entry = LOCALES[lang][key];
  if (!entry) return key;
  let text: string;
  if (short && entry.short) text = entry.short;
  else if (typeof entry.t === 'string') text = entry.t;
  else {
    const n = Number(params?.n ?? 0);
    text = entry.t[rules(lang).select(n)] ?? entry.t.other;
  }
  if (params) {
    text = text.replace(/\{(\w+)\}/g, (whole: string, name: string) => {
      const v = params[name];
      if (v === undefined) return whole;
      return typeof v === 'number' ? formatNumber(lang, v) : v;
    });
  }
  // Между числом и словом — неразрывный пробел.
  return text.replace(/(\d) (?=\p{L})/gu, '$1' + NBSP);
}

/** «12 мин» или «1 ч 15 мин»; единицы — из ключей unit.*. Меньше минуты округляется до одной. */
export function formatDuration(lang: Lang, ms: number): string {
  const total = Math.max(1, Math.ceil(ms / 60000));
  const h = Math.floor(total / 60);
  const m = total % 60;
  const hour = translate(lang, 'unit.hour');
  const minute = translate(lang, 'unit.minute');
  const parts: string[] = [];
  if (h > 0) parts.push(formatNumber(lang, h) + NBSP + hour);
  if (m > 0 || h === 0) parts.push(formatNumber(lang, m) + NBSP + minute);
  return parts.join(' ');
}
