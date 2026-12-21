import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { formatDuration, LOCALES, pickLang, placeholders, translate, type LocaleEntry } from '@storm/shared';

const forms = (e: LocaleEntry): string[] => (typeof e.t === 'string' ? [e.t] : Object.values(e.t)).concat(e.short ? [e.short] : []);

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...sources(p));
    else if (/\.(ts|css|html)$/.test(name)) out.push(p);
  }
  return out;
}

const root = join(__dirname, '..');
const files = [...sources(join(root, 'src')), join(root, 'index.html')];

describe('тексты (ТЗ 8.1)', () => {
  it('все ключи есть в обоих языках, подстановки совпадают', () => {
    const ru = Object.keys(LOCALES.ru).sort();
    const en = Object.keys(LOCALES.en).sort();
    expect(ru).toEqual(en);
    expect(ru.length).toBeGreaterThan(90);
    for (const key of ru) {
      const a = new Set(forms(LOCALES.ru[key]).flatMap(placeholders));
      const b = new Set(forms(LOCALES.en[key]).flatMap(placeholders));
      expect([...a].sort(), key).toEqual([...b].sort());
      for (const lang of ['ru', 'en'] as const) {
        const e = LOCALES[lang][key];
        expect(e.note.length, key).toBeGreaterThan(0);
        for (const text of forms(e)) {
          expect(text.length, key + ' ' + lang).toBeGreaterThan(0);
          expect(text.length, key + ' ' + lang).toBeLessThanOrEqual(e.max);
        }
      }
    }
  });

  it('русский: четыре формы множественного числа там, где они нужны', () => {
    for (const [key, e] of Object.entries(LOCALES.ru)) {
      if (typeof e.t === 'string') continue;
      expect(Object.keys(e.t).sort(), key).toEqual(['few', 'many', 'one', 'other']);
    }
    expect(translate('ru', 'goal.collect.1', { n: 1 })).toBe('Собери 1\u00a0клубнику');
    expect(translate('ru', 'goal.collect.1', { n: 3 })).toBe('Собери 3\u00a0клубники');
    expect(translate('ru', 'goal.collect.1', { n: 47 })).toBe('Собери 47\u00a0клубник');
    expect(translate('ru', 'goal.collect.2', { n: 21 })).toBe('Собери 21\u00a0апельсин');
    expect(translate('en', 'goal.collect.1', { n: 1 })).toBe('Collect 1\u00a0strawberry');
    expect(translate('en', 'goal.collect.1', { n: 2 })).toBe('Collect 2\u00a0strawberries');
    expect(translate('ru', 'voice.offer_moves', { n: 5 })).toBe('Ещё 5\u00a0ходов?');
  });

  it('голос: русские строки не длиннее шести слов, без «вы»; герой по-английски — Rumble', () => {
    for (const [key, e] of Object.entries(LOCALES.ru)) {
      if (!key.startsWith('voice.')) continue;
      for (const text of forms(e)) {
        const words = text.split(/\s+/).filter((w) => /[\p{L}\p{N}{]/u.test(w));
        expect(words.length, key + ': ' + text).toBeLessThanOrEqual(6);
        expect(/(^|[^\p{L}])(вы|вас|вам|ваш\p{L}*)([^\p{L}]|$)/iu.test(text), key).toBe(false);
      }
    }
    // Английский голос: предел задан длиной — 40 знаков.
    for (const [key, e] of Object.entries(LOCALES.en)) {
      if (!key.startsWith('voice.')) continue;
      for (const text of forms(e)) expect(text.length, key + ': ' + text).toBeLessThanOrEqual(40);
    }
    expect(translate('en', 'voice.cascade3')).toBe("Now that's thunder!");
    expect(translate('en', 'voice.first_launch')).toContain('Rumble');
    expect(translate('ru', 'voice.first_launch')).toContain('Громыч');
  });

  it('игрока не называем по полу: в кнопках и голосе нет глаголов прошедшего времени мужского рода', () => {
    const past = /(?:^|[^\p{L}])(?:\p{L}+(?:ал|ял|ил|ел|ёл|ул|ыл|ол)|нашёл|шёл)(?:ся)?(?![\p{L}])/iu;
    for (const [key, e] of Object.entries(LOCALES.ru)) {
      if (!key.startsWith('voice.') && !key.startsWith('btn.')) continue;
      for (const text of forms(e)) expect(past.test(text), key + ': ' + text).toBe(false);
    }
    expect(past.test('Нашёл опечатку')).toBe(true);
    expect(past.test('Ты собрал всё')).toBe(true);
    expect(translate('ru', 'btn.typo')).toBe('Сообщить об опечатке');
    expect(translate('ru', 'btn.more_moves', { n: 5 })).toBe('+5\u00a0ходов');
  });

  it('корень «искр» — только в ключах награды за уровень', () => {
    for (const [key, e] of Object.entries(LOCALES.ru)) {
      const reward = key === 'win.sparks' || key === 'a11y.sparks';
      for (const text of forms(e)) expect(/искр/i.test(text) && !reward, key + ': ' + text).toBe(false);
    }
    for (const [key, e] of Object.entries(LOCALES.en)) {
      const reward = key === 'win.sparks' || key === 'a11y.sparks';
      for (const text of forms(e)) expect(/\bsparks?\b/i.test(text) && !reward, key + ': ' + text).toBe(false);
    }
  });

  it('награда за уровень названа «искры» / Sparks; слова «звёзды» про неё нет', () => {
    expect(translate('ru', 'win.sparks')).toBe('Искры');
    expect(translate('en', 'win.sparks')).toBe('Sparks');
    for (const lang of ['ru', 'en'] as const) {
      for (const [key, e] of Object.entries(LOCALES[lang])) {
        if (key === 'pay.failed') continue;
        for (const text of forms(e)) expect(/зв[её]зд|\bstars?\b/i.test(text), key).toBe(false);
      }
    }
  });

  it('язык из Telegram: ru, be, kk → русский; uk и остальные → английский', () => {
    expect(['ru', 'be', 'kk', 'ru-RU', 'RU'].map(pickLang)).toEqual(['ru', 'ru', 'ru', 'ru', 'ru']);
    expect(['uk', 'en', 'de', '', undefined, null].map(pickLang)).toEqual(['en', 'en', 'en', 'en', 'en', 'en']);
  });

  it('время: «12 мин» и «1 ч 15 мин», единицы — из ключей', () => {
    expect(formatDuration('ru', 12 * 60000)).toBe('12\u00a0мин');
    expect(formatDuration('ru', 75 * 60000)).toBe('1\u00a0ч 15\u00a0мин');
    expect(formatDuration('en', 75 * 60000)).toBe('1\u00a0h 15\u00a0min');
    expect(formatDuration('en', 5000)).toBe('1\u00a0min');
    expect(translate('ru', 'voice.no_lives', { time: formatDuration('ru', 12 * 60000) })).toBe('Жизни кончились. Вернутся через 12\u00a0мин');
  });

  it('короткая форма для тесных кнопок', () => {
    expect(translate('en', 'btn.more_moves', { n: 5 }, true)).toBe('+5');
    expect(translate('en', 'btn.more_moves', { n: 5 })).toBe('+5\u00a0moves');
    expect(translate('ru', 'btn.undo')).toBe('Страховка');
    expect(translate('en', 'btn.undo')).toBe('Safety net');
  });

  it('каждый ключ, который просит код, есть в файлах; строк для игрока мимо файлов в коде нет', () => {
    const used = new Set<string>();
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1').replace(/<!--[\s\S]*?-->/g, '');
      expect(/['"`>][^'"`<>]*[а-яё][^'"`<>]*['"`<]/i.test(code), 'кириллица в коде: ' + file).toBe(false);
      const re = /['"`]((?:voice|btn|hud|goal|win|lose|pause|pick|discharge|settings|about|home|a11y|err|title|splash|fx|unit|pay)\.[a-z0-9_.]+)['"`]/g;
      for (let m = re.exec(code); m; m = re.exec(code)) used.add(m[1]);
    }
    expect(used.size).toBeGreaterThan(40);
    for (const key of used) {
      // Ключ целиком либо начало составного ключа ('voice.win' + число искр).
      const known = key in LOCALES.ru || Object.keys(LOCALES.ru).some((k) => k.startsWith(key));
      expect(known, 'нет ключа ' + key).toBe(true);
    }
  });
});

describe('дизайн-система: цвета только из tokens.json (ТЗ 7.4.1)', () => {
  it('в коде и стилях клиента нет цветов мимо файла', () => {
    for (const file of files) {
      if (file.endsWith('tokens.ts')) continue;
      const text = readFileSync(file, 'utf8');
      expect(/#[0-9a-fA-F]{3,8}\b(?![-\w])/.test(text.replace(/&#\d+;/g, '')), 'цвет в ' + file).toBe(false);
      expect(/\b(?:rgb|hsl)a?\(\s*['"]?\d/.test(text), 'цвет в ' + file).toBe(false);
      expect(/0x[0-9a-fA-F]{6}\b/.test(text), 'цвет в ' + file).toBe(false);
    }
  });

  it('отступы и размеры шрифта в стилях — только из шкалы токенов', () => {
    const css = readFileSync(join(root, 'src', 'styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const re = /(?:^|[;{\s])(margin|padding|gap|row-gap|column-gap|font-size|border-radius)(-[a-z]+)?\s*:\s*([^;}]+)/g;
    let count = 0;
    for (let m = re.exec(css); m; m = re.exec(css)) {
      count++;
      expect(/\d(px|rem|em|pt)\b/.test(m[3].replace(/\b0px\b/g, '')), m[0].trim()).toBe(false);
    }
    expect(count).toBeGreaterThan(60);
  });
});
