/* Файловая система поверх хранилища Durable Object (SQLite).
   Серверный код игры пишет JSON-файлы как раньше; здесь они ложатся в таблицу.
   Запись отложенная (раз в секунду), чтение — из памяти или из таблицы. */
let sql = null;
const names = new Map();   // путь -> время изменения
const pending = new Map(); // путь -> данные (строка | Uint8Array) | null (удалён)
const dirs = new Set();
let timer = null;
const CHUNK_TXT = 400000, CHUNK_BIN = 1000000;

function attach(s) {
  sql = s;
  sql.exec('CREATE TABLE IF NOT EXISTS files (path TEXT NOT NULL, idx INTEGER NOT NULL, data BLOB, mtime INTEGER, PRIMARY KEY (path, idx))');
  names.clear();
  for (const r of sql.exec('SELECT path, mtime FROM files WHERE idx = 0')) names.set(r.path, r.mtime);
  pending.forEach((v, k) => { if (v === null) names.delete(k); else names.set(k, Date.now()); });
}
function flush() {
  clearTimeout(timer); timer = null;
  if (!sql || !pending.size) return;
  const items = Array.from(pending.entries()); pending.clear();
  for (const [p, data] of items) {
    sql.exec('DELETE FROM files WHERE path = ?', p);
    if (data === null) continue;
    const now = Date.now();
    if (typeof data === 'string') {
      let i = 0, idx = 0;
      do { sql.exec('INSERT INTO files (path, idx, data, mtime) VALUES (?, ?, ?, ?)', p, idx++, data.slice(i, i + CHUNK_TXT), now); i += CHUNK_TXT; } while (i < data.length);
    } else {
      let i = 0, idx = 0;
      do { const part = data.subarray(i, i + CHUNK_BIN); sql.exec('INSERT INTO files (path, idx, data, mtime) VALUES (?, ?, ?, ?)', p, idx++, part.buffer.slice(part.byteOffset, part.byteOffset + part.byteLength), now); i += CHUNK_BIN; } while (i < data.length);
    }
  }
}
function schedule() { if (!timer) timer = setTimeout(flush, 1000); }
function enoent(p) { const e = new Error("ENOENT: no such file or directory, '" + p + "'"); e.code = 'ENOENT'; return e; }
function raw(p) {
  if (pending.has(p)) { const v = pending.get(p); if (v === null) throw enoent(p); return v; }
  if (!names.has(p)) throw enoent(p);
  const rows = sql.exec('SELECT data FROM files WHERE path = ? ORDER BY idx', p).toArray();
  if (!rows.length) throw enoent(p);
  if (typeof rows[0].data === 'string') return rows.map((r) => r.data).join('');
  return Buffer.concat(rows.map((r) => Buffer.from(r.data)));
}
function readFileSync(p, enc) {
  const v = raw(String(p));
  const wantText = enc && (typeof enc === 'string' || enc.encoding);
  if (typeof v === 'string') return wantText ? v : Buffer.from(v, 'utf8');
  return wantText ? Buffer.from(v).toString('utf8') : Buffer.from(v);
}
function writeFileSync(p, data) {
  p = String(p);
  pending.set(p, typeof data === 'string' ? data : new Uint8Array(data));
  names.set(p, Date.now());
  schedule();
}
function unlinkSync(p) { p = String(p); if (!names.has(p)) throw enoent(p); names.delete(p); pending.set(p, null); schedule(); }
function renameSync(a, b) { const v = raw(String(a)); unlinkSync(a); writeFileSync(b, v); }
function copyFileSync(a, b) { writeFileSync(b, raw(String(a))); }
function existsSync(p) {
  p = String(p).replace(/\/+$/, '');
  if (names.has(p) || dirs.has(p)) return true;
  for (const k of names.keys()) if (k.startsWith(p + '/')) return true;
  return false;
}
function mkdirSync(p) { dirs.add(String(p).replace(/\/+$/, '')); }
function readdirSync(dir) {
  dir = String(dir).replace(/\/+$/, '') + '/';
  const out = new Set();
  for (const k of names.keys()) if (k.startsWith(dir)) out.add(k.slice(dir.length).split('/')[0]);
  return Array.from(out).sort();
}
function statSync(p) { p = String(p); if (!names.has(p)) throw enoent(p); return { mtimeMs: names.get(p), isFile: () => true, isDirectory: () => false }; }
function readFile(p, enc, cb) { if (typeof enc === 'function') { cb = enc; enc = null; } let v, err = null; try { v = readFileSync(p, enc); } catch (e) { err = e; } Promise.resolve().then(() => cb(err, v)); }

const api = { attach, flush, readFileSync, writeFileSync, unlinkSync, renameSync, copyFileSync, existsSync, mkdirSync, readdirSync, statSync, readFile };
module.exports = api;
