/* Fruit Blitz на Cloudflare.
   Вся игра живёт в одном Durable Object: он, как и прежний сервер, держит состояние в памяти
   и сохраняет его в своё хранилище. Картинки, скрипты и звуки раздаёт Cloudflare напрямую. */
import { DurableObject } from 'cloudflare:workers';
import fsShim from './shims/fs.js';
import nodeCrypto from 'node:crypto';

const intervals = [];
globalThis.__fbSetInterval = (fn, ms) => { intervals.push({ fn, ms, next: Date.now() + ms }); return { unref() {}, ref() {} }; };
// Словарь, который переживает выгрузку объекта из памяти (начатые уровни не должны теряться)
globalThis.__fbMap = (name) => {
  const file = '/data/_map_' + name + '.json';
  class PMap extends Map {
    set(k, v) { super.set(k, v); this._save(); return this; }
    delete(k) { const r = super.delete(k); if (r) this._save(); return r; }
    _save() { if (this._ready) fsShim.writeFileSync(file, JSON.stringify(Array.from(this.entries()))); }
  }
  const m = new PMap();
  const old = Date.now() - 3 * 3600000;
  try { JSON.parse(fsShim.readFileSync(file, 'utf8')).forEach(([k, v]) => { if (!v || !v.at || v.at > old) Map.prototype.set.call(m, k, v); }); } catch (e) { /* файла ещё нет */ }
  m._ready = true;
  return m;
};

let server = null;
const ALARM_MS = 5 * 60000;

const SECRETS = '/data/_secrets.json';
const SETUP_PAGE = `<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Fruit Blitz — настройка</title>
<style>body{font:16px system-ui,sans-serif;background:#12305e;color:#fff;margin:0;padding:24px 16px;display:flex;justify-content:center}main{max-width:420px;width:100%}h1{font-size:22px}label{display:block;margin:16px 0 6px;font-weight:600}input{width:100%;box-sizing:border-box;padding:12px;border-radius:10px;border:0;font-size:16px}button{margin-top:20px;width:100%;padding:14px;border:0;border-radius:12px;background:#ffc93c;color:#3a2600;font-size:17px;font-weight:700}p{opacity:.85;line-height:1.4}#out{margin-top:16px;font-weight:600}</style>
<main><h1>🍓 Fruit Blitz — подключение бота</h1>
<p>Токен отправляется напрямую на ваш сервер в Cloudflare по защищённому соединению и хранится только там. После сохранения эта страница закрывается.</p>
<form id="f"><label>Токен бота (из BotFather)</label><input name="token" type="password" autocomplete="off" required placeholder="123456789:AA...">
<label>Ваш Telegram ID (для админки)</label><input name="admin" inputmode="numeric" pattern="[0-9, ]*" placeholder="например 123456789">
<button>Сохранить</button></form><div id="out"></div></main>
<script>f.onsubmit=async e=>{e.preventDefault();out.textContent='Проверяю…';const d=new FormData(f);try{const r=await fetch('/setup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:d.get('token').trim(),admin:d.get('admin').trim()})});const j=await r.json();out.textContent=j.ok?'✅ Готово! Бот @'+j.bot+' подключён. Страницу можно закрыть.':'⚠️ '+j.error;if(j.ok)f.remove()}catch(x){out.textContent='⚠️ Нет связи, попробуйте ещё раз'}}</script></html>`;

export class Game extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    fsShim.attach(ctx.storage.sql);
    for (const k of Object.keys(env)) if (typeof env[k] === 'string') process.env[k] = env[k];
    process.env.DATA_DIR = '/data';
    // Токен берём из секретов Cloudflare, а если их нет — из сохранённого через страницу /setup
    if (!process.env.BOT_TOKEN) {
      try { const sec = JSON.parse(fsShim.readFileSync(SECRETS, 'utf8')); if (sec.token) { process.env.BOT_TOKEN = sec.token; if (sec.admin && !process.env.ADMIN_ID) process.env.ADMIN_ID = sec.admin; } } catch (e) { /* ещё не настроено */ }
    }
    // Админ не указан при настройке: им становится владелец, если в базе пока только он один.
    // Выбор делается один раз и сохраняется — новые игроки на него уже не влияют.
    if (process.env.BOT_TOKEN && !process.env.ADMIN_ID) {
      try {
        const ids = Object.keys(JSON.parse(fsShim.readFileSync('/data/players.json', 'utf8')));
        if (ids.length === 1 && /^\d+$/.test(ids[0])) {
          const sec = JSON.parse(fsShim.readFileSync(SECRETS, 'utf8'));
          sec.admin = ids[0]; fsShim.writeFileSync(SECRETS, JSON.stringify(sec)); fsShim.flush();
          process.env.ADMIN_ID = ids[0];
        }
      } catch (e) { /* игроков ещё нет */ }
    }
    this.hookSecret = '';
    if (process.env.BOT_TOKEN || env.DEV === '1') this.start();
  }
  start() {
    if (!server) server = require('../server.js');
    const t = process.env.BOT_TOKEN;
    this.hookSecret = t ? nodeCrypto.createHash('sha256').update('hook:' + t).digest('hex').slice(0, 48) : '';
    this.ctx.waitUntil(this.setup());
  }
  async setupPage(request) {
    if (server) return new Response('Уже настроено', { status: 404 });
    if (request.method !== 'POST') return new Response(SETUP_PAGE, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
    let b = {};
    try { b = await request.json(); } catch (e) { /* пусто */ }
    const token = String(b.token || '').trim(), admin = String(b.admin || '').replace(/[^0-9,]/g, '');
    if (!/^\d{5,}:[\w-]{30,}$/.test(token)) return Response.json({ ok: false, error: 'Это не похоже на токен бота' });
    let me = null;
    try { me = await (await fetch(`https://api.telegram.org/bot${token}/getMe`)).json(); } catch (e) { /* нет связи */ }
    if (!me || !me.ok) return Response.json({ ok: false, error: 'Telegram не принял токен' });
    const want = String(this.env.BOT_USERNAME || '').toLowerCase();
    if (want && String(me.result.username).toLowerCase() !== want) return Response.json({ ok: false, error: 'Это токен другого бота, нужен @' + this.env.BOT_USERNAME });
    fsShim.writeFileSync(SECRETS, JSON.stringify({ token, admin }));
    fsShim.flush();
    process.env.BOT_TOKEN = token;
    if (admin) process.env.ADMIN_ID = admin;
    this.start();
    return Response.json({ ok: true, bot: me.result.username });
  }
  async setup() {
    if (!(await this.ctx.storage.getAlarm())) await this.ctx.storage.setAlarm(Date.now() + 60000);
    const bot = server.getBot();
    const base = this.env.WEBAPP_URL;
    if (!bot || !base) return;
    const mark = '/data/_webhook.txt';
    let cur = '';
    try { cur = fsShim.readFileSync(mark, 'utf8'); } catch (e) { /* ещё не настраивали */ }
    if (cur === base) return;
    try {
      await bot._call('setWebhook', { url: base + '/tg/hook', secret_token: this.hookSecret, allowed_updates: ['message', 'callback_query', 'pre_checkout_query'] });
      // Кнопка меню бота могла вести на старый адрес — переводим её на новый
      try {
        const btn = await bot._call('getChatMenuButton', {});
        if (btn && btn.type === 'web_app' && btn.web_app && !String(btn.web_app.url).startsWith(base)) await bot._call('setChatMenuButton', { menu_button: { type: 'web_app', text: btn.text, web_app: { url: base } } });
      } catch (e) { console.warn('Кнопка меню не обновлена:', e.message); }
      fsShim.writeFileSync(mark, base);
      console.log('Вебхук бота настроен на', base);
    } catch (e) { console.error('Вебхук не настроен:', e.message); }
  }
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/_genbudget') {
      const day = new Date().toISOString().slice(0, 10), file = '/data/_genbudget.json', cost = Number(url.searchParams.get('cost')) || 0, LIMIT = 9000;
      let b = { day, used: 0 };
      try { const x = JSON.parse(fsShim.readFileSync(file, 'utf8')); if (x.day === day) b = x; } catch (e) { /* первый вызов за день */ }
      if (b.used + cost > LIMIT) return Response.json({ used: b.used, limit: LIMIT }, { status: 429 });
      b.used += cost; fsShim.writeFileSync(file, JSON.stringify(b)); fsShim.flush();
      return Response.json({ used: b.used, limit: LIMIT });
    }
    if (url.pathname === '/tg/hook') {
      if (!this.hookSecret || request.headers.get('X-Telegram-Bot-Api-Secret-Token') !== this.hookSecret) return new Response('forbidden', { status: 403 });
      try { const bot = server.getBot(); if (bot) bot.processUpdate(await request.json()); } catch (e) { console.error('Вебхук:', e.message); }
      return new Response('ok');
    }
    if (url.pathname === '/setup') return this.setupPage(request);
    // Без токена бота подписи игроков проверить нельзя — в таком виде игру наружу не выпускаем
    if (!server) return Response.json({ success: false, ok: false, error: 'Сервер настраивается' }, { status: 503 });
    return server.app.handle(request);
  }
  async alarm() {
    await this.ctx.storage.setAlarm(Date.now() + ALARM_MS);
    if (!server) return;
    const t = Date.now();
    for (const it of intervals) {
      if (it.next > t + 30000) continue;
      it.next = t + it.ms;
      try { await it.fn(); } catch (e) { console.error('Таймер:', e.message); }
    }
    fsShim.flush();
  }
}

export default {
  async fetch(request, env) {
    // Служебная генерация картинок для графики игры (Workers AI). Доступ только по ключу разработки.
    const url = new URL(request.url);
    // Служебный замер: сколько процессора уходит на серверную проверку одного прохождения уровня
    if (url.pathname === '/bench') {
      if (!env.GEN_KEY || request.headers.get('x-gen-key') !== env.GEN_KEY) return new Response('not found', { status: 404 });
      const E = require('../public/engine.js');
      const lv = Number(url.searchParams.get('level')) || 30, seed = Number(url.searchParams.get('seed')) || 7919;
      const play = (log) => { const st = E.createBoard(E.levelConfig(lv), { seed }); if (log) { for (const a of log) { if (a.k === 's') E.trySwap(st, a.a, a.b); else E.activateSpecial(st, a.r, a.c); } return st; } const out = []; let g = 0; while (!E.isComplete(st) && g++ < 120) { const h = E.findHint(st); if (!h) break; if (h.tap) { E.activateSpecial(st, h.tap.r, h.tap.c); out.push({ k: 't', r: h.tap.r, c: h.tap.c }); } else { E.trySwap(st, h.a, h.b); out.push({ k: 's', a: h.a, b: h.b }); } } return out; };
      if (request.method === 'GET') return Response.json(play(null));          // бот проходит уровень и отдаёт журнал ходов
      const log = await request.json(); const st = play(log);                   // чистая проверка журнала — её и замеряем
      return Response.json({ moves: log.length, complete: E.isComplete(st), score: st.score });
    }
    if (url.pathname === '/gen') {
      if (!env.GEN_KEY || request.headers.get('x-gen-key') !== env.GEN_KEY || request.method !== 'POST') return new Response('not found', { status: 404 });
      try {
        // По умолчанию дешёвая модель; дорогая 9B — только по явной просьбе. Суточный расход ограничен
        // 9 000 единиц при бесплатной норме 10 000, чтобы генерация никогда не вышла в платную зону.
        const model = url.searchParams.get('model') || '@cf/black-forest-labs/flux-2-klein-4b';
        const mp = Math.max(1, (Number(url.searchParams.get('w')) || 1024) * (Number(url.searchParams.get('h')) || 1024) / 1048576), refs = Number(url.searchParams.get('refs')) || 0;
        const cost = Math.ceil(model.includes('klein-9b') ? 1364 + 182 * (mp - 1) + 182 * refs : model.includes('klein-4b') ? 26.05 * 4 * mp + 5.37 * 4 * refs : 60 * mp);
        const gate = await env.GAME.get(env.GAME.idFromName('main')).fetch('https://do/_genbudget?cost=' + cost);
        if (gate.status !== 200) return Response.json({ error: 'суточная норма генерации исчерпана', ...(await gate.json()) }, { status: 429 });
        const out = await env.AI.run(model, { multipart: { body: request.body, contentType: request.headers.get('content-type') } });
        const b64 = out && (out.image || (out.result && out.result.image));
        if (!b64) return Response.json({ error: 'нет картинки', out: JSON.stringify(out).slice(0, 300) }, { status: 502 });
        return new Response(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), { headers: { 'Content-Type': 'image/png' } });
      } catch (e) { return Response.json({ error: String(e && e.message || e) }, { status: 500 }); }
    }
    return env.GAME.get(env.GAME.idFromName('main')).fetch(request);
  }
};
