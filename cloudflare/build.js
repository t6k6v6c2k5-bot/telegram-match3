/* Готовит папку с файлами игры для Cloudflare: подставляет номер сборки в адреса скриптов
   и стилей (чтобы после обновления игроки получали свежие файлы) и задаёт сроки хранения. */
const fs = require('fs');
const path = require('path');
const src = path.join(__dirname, '..', 'public');
const out = path.join(__dirname, 'dist');
fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(src, out, { recursive: true });
const id = Date.now().toString(36);
// Новая игра (public/v2) становится главной страницей, прежняя остаётся по адресу /classic
fs.renameSync(path.join(out, 'index.html'), path.join(out, 'classic.html'));
fs.writeFileSync(path.join(out, 'index.html'), fs.readFileSync(path.join(out, 'v2', 'index.html'), 'utf8')
  .replace(/(src|href)="\.\.\//g, '$1="').replace(/(src|href)="(?!https?:|\/|engine\.js|items\.js)([^"]+)"/g, '$1="v2/$2"'));
// С 21.12.2026 главная страница — новая игра «Сочная гроза» (public/next, собрана Vite с адресами /next/...).
// Игра первой части v2 остаётся по адресу /v2/, классическая — /classic.html.
const nextIndex = path.join(out, 'next', 'index.html');
if (fs.existsSync(nextIndex)) {
  fs.renameSync(path.join(out, 'index.html'), path.join(out, 'v2', 'start.html'));
  fs.copyFileSync(nextIndex, path.join(out, 'index.html'));
}
for (const idx of [path.join(out, 'index.html'), path.join(out, 'classic.html'), path.join(out, 'v2', 'index.html')]) {
  if (fs.existsSync(idx)) fs.writeFileSync(idx, fs.readFileSync(idx, 'utf8').replace(/\?v=[\w.]+/g, '?v=' + id));
}
fs.writeFileSync(path.join(out, '_headers'), [
  '/', '  Cache-Control: no-cache', '/index.html', '  Cache-Control: no-cache', '/v2/', '  Cache-Control: no-cache', '/next/', '  Cache-Control: no-cache', '/next/index.html', '  Cache-Control: no-cache',
  '/*.js', '  Cache-Control: public, max-age=2592000, immutable',
  '/*.css', '  Cache-Control: public, max-age=2592000, immutable',
  '/emo/*', '  Cache-Control: public, max-age=2592000',
  '/fonts/*', '  Cache-Control: public, max-age=2592000',
  '/sfx/*', '  Cache-Control: public, max-age=2592000', ''
].join('\n'));
console.log('Сборка', id, '→', out);
