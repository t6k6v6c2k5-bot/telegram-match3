/* Замена node-telegram-bot-api: те же методы, но обновления приходят вебхуком (processUpdate),
   а не постоянным опросом — на Cloudflare нет постоянно работающего процесса. */
class TelegramBot {
  constructor(token) { this.token = token; this.handlers = {}; this.texts = []; }
  on(ev, fn) { (this.handlers[ev] || (this.handlers[ev] = [])).push(fn); return this; }
  onText(re, fn) { this.texts.push({ re, fn }); return this; }
  _emit(ev, arg) { (this.handlers[ev] || []).forEach((fn) => { try { const r = fn(arg); if (r && r.catch) r.catch((e) => console.error('bot', ev, e.message)); } catch (e) { console.error('bot', ev, e.message); } }); }
  processUpdate(u) {
    if (u.message) {
      const msg = u.message;
      this._emit('message', msg);
      if (typeof msg.text === 'string') this.texts.forEach(({ re, fn }) => { const m = re.exec(msg.text); re.lastIndex = 0; if (m) { try { const r = fn(msg, m); if (r && r.catch) r.catch((e) => console.error('bot text', e.message)); } catch (e) { console.error('bot text', e.message); } } });
    } else if (u.callback_query) this._emit('callback_query', u.callback_query);
    else if (u.pre_checkout_query) this._emit('pre_checkout_query', u.pre_checkout_query);
  }
  async _call(method, params) {
    const base = (typeof process !== 'undefined' && process.env && process.env.TG_API_BASE) || 'https://api.telegram.org';
    const r = await fetch(`${base}/bot${this.token}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(params) });
    let j = null;
    try { j = await r.json(); } catch (e) { /* не JSON */ }
    if (!j || !j.ok) {
      const err = new Error(`ETELEGRAM: ${r.status} ${(j && j.description) || 'ошибка Telegram'}`);
      err.code = 'ETELEGRAM'; err.response = { statusCode: r.status, body: j };
      throw err;
    }
    return j.result;
  }
  sendMessage(chat_id, text, opts) { return this._call('sendMessage', Object.assign({ chat_id, text }, opts)); }
  answerCallbackQuery(callback_query_id, opts) { return this._call('answerCallbackQuery', Object.assign({ callback_query_id }, opts)); }
  editMessageText(text, opts) { return this._call('editMessageText', Object.assign({ text }, opts)); }
  editMessageReplyMarkup(reply_markup, opts) { return this._call('editMessageReplyMarkup', Object.assign({ reply_markup }, opts)); }
  deleteMessage(chat_id, message_id) { return this._call('deleteMessage', { chat_id, message_id }); }
}
module.exports = TelegramBot;
