/* Небольшая замена Express для Cloudflare: тот же способ объявлять маршруты,
   но на входе Request, на выходе Response. Раздачей файлов занимается сам Cloudflare. */
function compile(p) {
  if (p === '*' || p === '/*') return () => ({});
  const keys = [];
  const re = new RegExp('^' + p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/:(\w+)/g, (m, k) => { keys.push(k); return '([^/]+)'; }).replace(/\*/g, '.*') + '/?$');
  return (path) => { const m = re.exec(path); if (!m) return null; const o = {}; keys.forEach((k, i) => { o[k] = decodeURIComponent(m[i + 1]); }); return o; };
}
function express() {
  const layers = [];
  const add = (method) => (p, ...hs) => { [].concat(p).forEach((one) => layers.push({ method, match: compile(one), hs })); return app; };
  const app = {
    get: add('GET'), post: add('POST'), put: add('PUT'), delete: add('DELETE'), all: add(null),
    use(p, ...hs) {
      if (typeof p === 'function') { hs.unshift(p); layers.push({ method: null, match: () => ({}), hs }); }
      else { const pre = String(p).replace(/\/+$/, ''); layers.push({ method: null, match: (path) => (path === pre || path.startsWith(pre + '/') ? {} : null), hs }); }
      return app;
    },
    set() { return app; }, disable() { return app; },
    listen(port, cb) { if (typeof cb === 'function') cb(); return { close() {} }; },
    async handle(request) {
      const url = new URL(request.url);
      const headers = {};
      request.headers.forEach((v, k) => { headers[k.toLowerCase()] = v; });
      const query = {};
      url.searchParams.forEach((v, k) => { query[k] = v; });
      let rawBody = '';
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        const len = Number(headers['content-length'] || 0);
        if (len > 4500000) return new Response('{"success":false,"error":"Слишком большой запрос"}', { status: 413, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
        rawBody = await request.text();
      }
      return new Promise((resolve) => {
        const outHeaders = new Headers();
        let done = false;
        const finish = (body) => { if (done) return; done = true; resolve(new Response(request.method === 'HEAD' ? null : body, { status: res.statusCode, headers: outHeaders })); };
        const req = {
          method: request.method, url: url.pathname + url.search, originalUrl: url.pathname + url.search, path: url.pathname,
          query, params: {}, headers, body: {}, _raw: rawBody,
          ip: headers['cf-connecting-ip'] || '', get: (n) => headers[String(n).toLowerCase()], header: (n) => headers[String(n).toLowerCase()]
        };
        const res = {
          statusCode: 200, req,
          get headersSent() { return done; },
          status(c) { res.statusCode = c; return res; },
          setHeader(k, v) { outHeaders.set(k, String(v)); return res; },
          set(k, v) { if (k && typeof k === 'object') Object.keys(k).forEach((x) => outHeaders.set(x, String(k[x]))); else outHeaders.set(k, String(v)); return res; },
          type(t) { outHeaders.set('Content-Type', t === 'html' ? 'text/html; charset=utf-8' : t === 'json' ? 'application/json; charset=utf-8' : t); return res; },
          json(o) { if (!outHeaders.has('Content-Type')) outHeaders.set('Content-Type', 'application/json; charset=utf-8'); finish(JSON.stringify(o)); return res; },
          send(b) { if (b && typeof b === 'object' && !(b instanceof Uint8Array)) return res.json(b); if (typeof b === 'string' && !outHeaders.has('Content-Type')) outHeaders.set('Content-Type', 'text/html; charset=utf-8'); finish(b == null ? null : b); return res; },
          end(b) { outHeaders.delete('Content-Length'); finish(b == null ? null : b); return res; },
          sendStatus(c) { res.statusCode = c; finish(null); return res; },
          redirect(u) { res.statusCode = 302; outHeaders.set('Location', u); finish(null); return res; }
        };
        const fail = (e) => { console.error('Ошибка обработчика', req.path, e && e.stack || e); if (!done) { res.statusCode = 500; res.json({ success: false, error: 'Ошибка сервера' }); } };
        let li = 0;
        const nextLayer = () => {
          if (done) return;
          while (li < layers.length) {
            const L = layers[li++];
            if (L.method && L.method !== req.method && !(L.method === 'GET' && req.method === 'HEAD')) continue;
            const params = L.match(req.path);
            if (!params) continue;
            req.params = params;
            let hi = 0;
            const nextH = (err) => {
              if (err) return fail(err);
              if (done) return;
              if (hi >= L.hs.length) return nextLayer();
              const fn = L.hs[hi++];
              try { const r = fn(req, res, nextH); if (r && typeof r.then === 'function') r.catch(fail); } catch (e) { fail(e); }
            };
            return nextH();
          }
          res.statusCode = 404; res.json({ success: false, error: 'Не найдено' });
        };
        nextLayer();
      });
    }
  };
  return app;
}
express.json = (opts) => {
  const lim = opts && opts.limit ? String(opts.limit) : '100kb';
  const max = parseFloat(lim) * (/mb/i.test(lim) ? 1048576 : 1024);
  return (req, res, next) => {
    if (!req._raw) return next();
    if (req._raw.length > max) return res.status(413).json({ success: false, error: 'Слишком большой запрос' });
    if ((req.headers['content-type'] || '').includes('json')) { try { req.body = JSON.parse(req._raw) || {}; } catch (e) { return res.status(400).json({ success: false, error: 'Неверный запрос' }); } }
    next();
  };
};
express.static = () => (req, res, next) => next();
express.urlencoded = () => (req, res, next) => next();
module.exports = express;
