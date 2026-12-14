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

export class Game extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    fsShim.attach(ctx.storage.sql);
    for (const k of Object.keys(env)) if (typeof env[k] === 'string') process.env[k] = env[k];
    process.env.DATA_DIR = '/data';
    if (!server) server = require('../server.js');
    this.hookSecret = env.BOT_TOKEN ? nodeCrypto.createHash('sha256').update('hook:' + env.BOT_TOKEN).digest('hex').slice(0, 48) : '';
    ctx.waitUntil(this.setup());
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
    if (url.pathname === '/tg/hook') {
      if (!this.hookSecret || request.headers.get('X-Telegram-Bot-Api-Secret-Token') !== this.hookSecret) return new Response('forbidden', { status: 403 });
      try { const bot = server.getBot(); if (bot) bot.processUpdate(await request.json()); } catch (e) { console.error('Вебхук:', e.message); }
      return new Response('ok');
    }
    // Без токена бота подписи игроков проверить нельзя — в таком виде игру наружу не выпускаем
    if (!this.env.BOT_TOKEN && this.env.DEV !== '1' && url.pathname.startsWith('/api')) return Response.json({ success: false, error: 'Сервер настраивается' }, { status: 503 });
    return server.app.handle(request);
  }
  async alarm() {
    await this.ctx.storage.setAlarm(Date.now() + ALARM_MS);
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
    return env.GAME.get(env.GAME.idFromName('main')).fetch(request);
  }
};
