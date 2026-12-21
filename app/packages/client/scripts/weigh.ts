// Вес сборки: сжатый (brotli) размер каждой части и проверка пределов из ТЗ 8.1.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants } from 'node:zlib';
import { ENGINE_VERSION } from '@storm/engine';

const out = fileURLToPath(new URL('../../../../public/next', import.meta.url));

function walk(dir: string): string[] {
  const files: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) files.push(...walk(p));
    else files.push(p);
  }
  return files;
}

const br = (buf: Buffer): number => brotliCompressSync(buf, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length;
const kb = (n: number): string => (n / 1024).toFixed(1).padStart(7) + ' КБ';

/** Пределы сжатого веса частей кода, КБ. */
const LIMITS: Record<string, number> = { shell: 120, field: 300, screens: 100, sound: 40 };
const NAMES: Record<string, string> = {
  shell: 'оболочка и заставка',
  field: 'движок и поле',
  screens: 'экраны',
  sound: 'звук',
  fonts: 'шрифты',
  images: 'картинки',
};

function part(file: string): string {
  const name = file.split('/').pop() as string;
  if (/\.woff2$/.test(name)) return 'fonts';
  if (/\.(webp|png|jpg)$/.test(name)) return 'images';
  if (/^screens-/.test(name)) return 'screens';
  if (/^audio-/.test(name)) return 'sound';
  if (/^shell-/.test(name) || /\.css$/.test(name) || /\.html$/.test(name)) return 'shell';
  if (/\.js$/.test(name)) return 'field';
  return 'other';
}

const files = walk(out).filter((f) => !f.endsWith('build.json'));
const totals: Record<string, { raw: number; br: number; files: string[] }> = {};
const list: { file: string; bytes: number; brotli: number; part: string }[] = [];
for (const f of files) {
  const buf = readFileSync(f);
  const p = part(f);
  const compressed = p === 'images' || p === 'fonts' ? buf.length : br(buf);
  const rel = relative(out, f);
  (totals[p] ??= { raw: 0, br: 0, files: [] }).raw += buf.length;
  totals[p].br += compressed;
  totals[p].files.push(rel);
  list.push({ file: rel, bytes: buf.length, brotli: compressed, part: p });
}

console.log('\nВес сборки (brotli; картинки и шрифты уже сжаты — как есть):');
for (const row of list.filter((r) => r.part !== 'images').sort((a, b) => a.part.localeCompare(b.part))) {
  console.log('  ' + kb(row.brotli) + '  ' + row.part.padEnd(8) + row.file);
}
console.log('\nПо частям:');
let failed = false;
for (const key of ['shell', 'field', 'screens', 'sound', 'fonts', 'images']) {
  const tot = totals[key];
  if (!tot) continue;
  const limit = LIMITS[key];
  const over = limit !== undefined && tot.br > limit * 1024;
  if (over) failed = true;
  console.log('  ' + kb(tot.br) + '  ' + NAMES[key] + (limit !== undefined ? ' (предел ' + limit + ' КБ)' + (over ? ' — ПРЕВЫШЕН' : '') : '') + ', файлов: ' + tot.files.length);
}
const first = (totals.shell?.br ?? 0) + (totals.field?.br ?? 0);
const code = first + (totals.screens?.br ?? 0) + (totals.sound?.br ?? 0);
console.log('\n  ' + kb(first) + '  код до первого уровня (цель ≤ 420 КБ)' + (first > 420 * 1024 ? ' — ПРЕВЫШЕН' : ''));
console.log('  ' + kb(code) + '  весь код (цель ≤ 680 КБ)');
if (first > 420 * 1024) failed = true;

// Список файлов и версия движка — в build.json (ТЗ 8.1, «Кэш»).
writeFileSync(join(out, 'build.json'), JSON.stringify({ engine: ENGINE_VERSION, files: list.map((r) => r.file).sort() }, null, 1) + '\n');
if (failed) {
  console.error('\nПревышен предел веса — сборка остановлена.');
  process.exit(1);
}
