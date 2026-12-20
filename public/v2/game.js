/* Fruit Blitz 2 — игровой экран на PixiJS (WebGL).
   Правила уровня считает общий движок ../engine.js (тот же, которым сервер проверяет прохождение);
   здесь — только отрисовка, анимация, звук и управление. */
(async function () {
  const ASSET = new URL('../', document.currentScript.src).href; // корень с общими файлами (звуки, движок)
  const E = window.FBEngine, Art = window.FB2Art, P = window.PIXI, G = window.gsap;
  const tg = window.Telegram && window.Telegram.WebApp;
  if (tg) { try { tg.ready(); tg.expand(); tg.disableVerticalSwipes && tg.disableVerticalSwipes(); tg.setHeaderColor && tg.setHeaderColor('#1b6fd6'); } catch (e) { /* вне Telegram */ } }
  let hapticOn = true;
  const haptic = (k) => { if (!hapticOn) return; try { tg && tg.HapticFeedback && (k === 'ok' ? tg.HapticFeedback.notificationOccurred('success') : tg.HapticFeedback.impactOccurred(k)); } catch (e) { /* нет вибрации */ } };
  const $ = (id) => document.getElementById(id);
  const wait = (s) => new Promise((r) => G.delayedCall(s, r));
  const store = { get(k, d) { try { const v = localStorage.getItem('fb2.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('fb2.' + k, JSON.stringify(v)); } catch (e) { /* хранилище недоступно */ } } };

  /* ---------- Звук ---------- */
  const Snd = (() => {
    let ctx = null, on = store.get('sound', true);
    const buf = {}, names = ['pop', 'swap', 'nope', 'special', 'zap', 'thud', 'ice', 'box', 'land', 'star', 'goal', 'click'], music = ['win', 'lose'];
    async function load(n, ext) { try { const a = await (await fetch(`${ASSET}sfx/${n}.${ext}`)).arrayBuffer(); buf[n] = await ctx.decodeAudioData(a); } catch (e) { /* без этого звука */ } }
    function unlock() { if (ctx) { if (ctx.state !== 'running') ctx.resume(); return; } const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return; ctx = new AC(); names.forEach((n) => load(n, 'wav')); music.forEach((n) => load(n, 'mp3')); }
    function play(n, rate, vol) { if (!on || !ctx || !buf[n]) return; const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = buf[n]; s.playbackRate.value = rate || 1; g.gain.value = vol == null ? .7 : vol; s.connect(g).connect(ctx.destination); s.start(); }
    const STEPS = [0, 2, 4, 7, 9, 12, 14, 16, 19];
    return { unlock, play, pop: (combo) => play('pop', Math.pow(2, STEPS[Math.min(combo - 1, STEPS.length - 1)] / 12), .8), toggle() { on = !on; store.set('sound', on); return on; }, get on() { return on; } };
  })();
  window.addEventListener('pointerdown', Snd.unlock, { passive: true });
  hapticOn = store.get('haptic', true);
  $('btnSound').classList.toggle('on', Snd.on);
  $('btnSound').onclick = () => { $('btnSound').classList.toggle('on', Snd.toggle()); Snd.play('click'); };
  $('btnHaptic').classList.toggle('on', hapticOn);
  $('btnHaptic').onclick = () => { hapticOn = !hapticOn; store.set('haptic', hapticOn); $('btnHaptic').classList.toggle('on', hapticOn); haptic('medium'); };
  const svgUrl = (k) => `url("data:image/svg+xml,${encodeURIComponent(Art.svg[k])}")`;
  document.querySelectorAll('.ic.heart').forEach((el) => { el.style.backgroundImage = svgUrl('heart'); });
  document.querySelectorAll('.ic.coin').forEach((el) => { el.style.backgroundImage = svgUrl('coin'); });
  const iconBtn = (id, k) => { $(id).style.background = `${svgUrl(k)} center/28px no-repeat, linear-gradient(#1d5a94, #123a63)`; $(id).textContent = ''; };
  iconBtn('btnPause', 'pause');
  document.documentElement.style.setProperty('--chk', svgUrl('check'));
  ['gift', 'flame', 'skull'].forEach((k) => document.querySelectorAll('.ic.' + k).forEach((el) => { el.style.backgroundImage = svgUrl(k); }));
  let toastT = null;
  const toast = (m) => { const el = $('toast'); el.textContent = m; el.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), 1800); };
  document.documentElement.style.setProperty('--lock', svgUrl('lockIco'));

  /* ---------- Кошелёк: монеты, жизни, бустеры (пока хранятся на устройстве) ---------- */
  const MAX_LIVES = 5, LIFE_MS = 20 * 60000, PRICE = { hammer: 80, rocket: 120, shuffle: 60, bomb: 150, rainbow: 200 }, BK = ['hammer', 'rocket', 'shuffle', 'bomb', 'rainbow'];
  const BICON = { hammer: 'hammer', rocket: 'cross', shuffle: 'shuffle', bomb: 'bombIco', rainbow: 'rainbow' };
  const W = store.get('wallet', null) || { coins: 100, lives: MAX_LIVES, lifeAt: 0, boost: { hammer: 2, rocket: 1, shuffle: 2 } };
  BK.forEach((k) => { if (typeof W.boost[k] !== 'number') W.boost[k] = 0; }); if (typeof W.gems !== 'number') W.gems = 0; if (!W.leg) W.leg = {};
  const saveW = () => { store.set('wallet', W); try { push(); } catch (e) { /* связь с сервером ещё не готова */ } };
  function tickLives() {
    if (W.lives >= MAX_LIVES) { W.lifeAt = 0; return; }
    if (!W.lifeAt) W.lifeAt = Date.now() + LIFE_MS;
    while (W.lives < MAX_LIVES && Date.now() >= W.lifeAt) { W.lives++; W.lifeAt = W.lives < MAX_LIVES ? W.lifeAt + LIFE_MS : 0; }
    saveW();
  }
  function refreshWallet() {
    tickLives();
    $('livesNum').textContent = W.lives; $('coinsNum').textContent = W.coins;
    const left = W.lifeAt ? Math.max(0, W.lifeAt - Date.now()) : 0;
    $('livesTimer').textContent = W.lives >= MAX_LIVES ? 'полные' : `${Math.floor(left / 60000)}:${String(Math.floor(left / 1000) % 60).padStart(2, '0')}`;
    document.querySelectorAll('.boost').forEach((b) => { const k = b.dataset.kind, n = W.boost[k] || 0; b.querySelector('i').style.backgroundImage = svgUrl(BICON[k]); b.querySelector('b').textContent = n > 0 ? n : PRICE[k]; b.classList.toggle('buy', n <= 0); });
  }
  setInterval(() => { if (!$('map').hidden) refreshWallet(); }, 1000);

  /* ---------- Движок отрисовки ---------- */
  const app = new P.Application();
  await app.init({ canvas: $('stage'), resizeTo: window, antialias: true, backgroundAlpha: 0, resolution: Math.min(window.devicePixelRatio || 1, 2.5), autoDensity: true });
  const dpr = app.renderer.resolution;
  const TEX = {};
  await Promise.all(Object.keys(Art.svg).map(async (k) => { TEX[k] = P.Texture.from(await Art.raster(Art.svg[k], k === 'spark' || k === 'dot' ? 64 : Math.round(72 * dpr))); }));

  const world = new P.Container();
  const bgSprite = new P.Sprite();
  const shaker = new P.Container();              // всё поле — трясётся при взрывах
  const panel = new P.Graphics();
  const underL = new P.Container(), tileL = new P.Container(), overL = new P.Container(), fxL = new P.Container();
  const maskG = new P.Graphics();
  app.stage.addChild(bgSprite, world);
  world.addChild(shaker);
  shaker.addChild(panel, underL, tileL, overL, maskG, fxL);
  tileL.mask = maskG;

  let st = null, cfg = null, level = store.get('level', 1), cap = 0, busy = false, over = false, armed = null;
  let run = { kind: 'level', runId: null, log: [] };   // текущий забег: его ходы сервер проигрывает заново и подтверждает победу
  let cell = 48, bx = 0, by = 0, S = 8;
  const sprites = new Map();                     // id фишки -> контейнер
  let iceS = [], boxS = [], lockS = [];
  const X = (c) => bx + c * cell + cell / 2, Y = (r) => by + r * cell + cell / 2;

  async function drawBackground() {
    const w = app.screen.width, h = app.screen.height;
    const c = await Art.raster(Art.background(Math.round(w), Math.round(h)), Math.round(w * dpr));
    const old = bgSprite.texture;
    bgSprite.texture = P.Texture.from(c); bgSprite.width = w; bgSprite.height = h;
    if (old && old !== P.Texture.EMPTY) old.destroy(true);
  }
  function layout() {
    const w = app.screen.width, h = app.screen.height;
    const top = $('progress').getBoundingClientRect().bottom + 16, bottom = h - $('bar').getBoundingClientRect().top + 14;
    cell = Math.floor(Math.min((w - 28) / S, (h - top - bottom - 20) / S, 72));
    bx = Math.round((w - cell * S) / 2); by = Math.round(top + (h - top - bottom - cell * S) / 2);
    const pad = 10, W = cell * S;
    panel.clear();
    panel.roundRect(bx - pad, by - pad + 6, W + pad * 2, W + pad * 2, 26).fill({ color: 0x06203d, alpha: .45 });
    panel.roundRect(bx - pad, by - pad, W + pad * 2, W + pad * 2, 26).fill(0x123a63).stroke({ width: 4, color: 0xffffff });
    for (let r = 0; r < S; r++) for (let c = 0; c < S; c++) panel.roundRect(bx + c * cell + 2, by + r * cell + 2, cell - 4, cell - 4, cell * .22).fill((r + c) % 2 ? 0x1d5489 : 0x1a4c7d);
    maskG.clear().rect(bx - 2, by - 2, W + 4, W + 4).fill(0xffffff);
  }

  /* ---------- Фишки ---------- */
  function texFor(t) { return t === 'ING' ? TEX.ing : (typeof t === 'number' && t >= 0 ? TEX['f' + t] : TEX.rainbow); }
  function dress(node) {
    const { t, s } = node.data;
    node.body.texture = s === 'rainbow' ? TEX.rainbow : texFor(t);
    if (node.badge) { G.killTweensOf(node.badge); G.killTweensOf(node.badge.scale); node.badge.destroy(); node.badge = null; }
    G.killTweensOf(node.body);
    node.body.rotation = 0;
    if (s === 'rh' || s === 'rv' || s === 'bomb') {
      const b = new P.Sprite(s === 'bomb' ? TEX.bomb : TEX.rocket); b.anchor.set(.5); b.width = b.height = cell * 1.02;
      if (s === 'rv') b.rotation = Math.PI / 2;
      node.addChild(b); node.badge = b;
      const k = b.scale.x;
      if (s === 'bomb') G.to(b, { rotation: Math.PI * 2, duration: 6, ease: 'none', repeat: -1 });
      else G.to(b.scale, { x: k * 1.12, y: k * 1.12, duration: .5, ease: 'sine.inOut', yoyo: true, repeat: -1 });
    } else if (s === 'rainbow') G.to(node.body, { rotation: Math.PI * 2, duration: 5, ease: 'none', repeat: -1 });
  }
  function makeTile(id, t, s, r, c) {
    const node = new P.Container();
    node.data = { t, s };
    node.body = new P.Sprite(texFor(t)); node.body.anchor.set(.5); node.body.width = node.body.height = cell * .9;
    node.addChild(node.body);
    node.position.set(X(c), Y(r));
    dress(node);
    tileL.addChild(node); sprites.set(id, node);
    return node;
  }
  function killTile(id) { const n = sprites.get(id); if (!n) return; sprites.delete(id); G.killTweensOf(n); G.killTweensOf(n.scale); if (n.badge) { G.killTweensOf(n.badge); G.killTweensOf(n.badge.scale); } G.killTweensOf(n.body); n.destroy({ children: true }); }
  function overlay(layer, tex, r, c, k) { const s = new P.Sprite(tex); s.anchor.set(.5); s.width = s.height = cell * (k || 1); s.position.set(X(c), Y(r)); layer.addChild(s); return s; }
  function buildBoard() {
    sprites.forEach((n, id) => killTile(id));
    [underL, overL, fxL].forEach((l) => l.removeChildren().forEach((ch) => ch.destroy()));
    iceS = E_grid(); boxS = E_grid(); lockS = E_grid();
    for (let r = 0; r < S; r++) for (let c = 0; c < S; c++) {
      if (st.ice[r][c]) iceS[r][c] = overlay(underL, TEX['ice' + st.ice[r][c]], r, c, .96);
      if (st.box[r][c]) boxS[r][c] = overlay(overL, TEX['box' + st.box[r][c]], r, c, .94);
      const t = st.tiles[r][c];
      if (t) makeTile(t.id, t.t, t.s, r, c);
      if (st.lock[r][c]) lockS[r][c] = overlay(overL, TEX.lock, r, c, .98);
    }
  }
  function E_grid() { return Array.from({ length: S }, () => Array(S).fill(null)); }

  /* ---------- Эффекты ---------- */
  function burst(x, y, color, n, power) {
    for (let i = 0; i < n; i++) {
      const p = new P.Sprite(i % 3 ? TEX.dot : TEX.spark); p.anchor.set(.5); p.tint = i % 4 === 0 ? 0xffffff : color;
      const sz = cell * (.14 + Math.random() * .22); p.width = p.height = sz; p.position.set(x, y); p.blendMode = 'add';
      fxL.addChild(p);
      const a = Math.random() * Math.PI * 2, d = cell * (.5 + Math.random() * (power || 1));
      G.to(p, { x: x + Math.cos(a) * d, y: y + Math.sin(a) * d + cell * .25, alpha: 0, rotation: Math.random() * 4, duration: .4 + Math.random() * .3, ease: 'power2.out', onComplete: () => p.destroy() });
    }
  }
  function ring(x, y, color, size) {
    const g = new P.Graphics().circle(0, 0, cell * .5).stroke({ width: 6, color }); g.position.set(x, y); g.blendMode = 'add'; fxL.addChild(g);
    G.to(g.scale, { x: size, y: size, duration: .4, ease: 'power2.out' }); G.to(g, { alpha: 0, duration: .4, ease: 'power1.in', onComplete: () => g.destroy() });
  }
  function beam(r, c, horiz) {
    const W = cell * S, g = new P.Graphics();
    if (horiz) g.roundRect(bx, Y(r) - cell * .28, W, cell * .56, cell * .28).fill(0xffffff); else g.roundRect(X(c) - cell * .28, by, cell * .56, W, cell * .28).fill(0xffffff);
    g.blendMode = 'add'; g.alpha = .95; fxL.addChild(g);
    G.to(g, { alpha: 0, duration: .32, ease: 'power2.in', onComplete: () => g.destroy() });
    for (let i = 0; i < S; i++) burst(horiz ? X(i) : X(c), horiz ? Y(r) : Y(i), 0xfff2a8, 2, .6);
  }
  function shake(power) { G.killTweensOf(shaker); shaker.position.set(0, 0); G.fromTo(shaker, { x: -power }, { x: 0, duration: .35, ease: `elastic.out(1.2, .25)` }); G.fromTo(shaker, { y: power * .6 }, { y: 0, duration: .3, ease: 'elastic.out(1, .3)' }); }
  function floatText(x, y, text, big) {
    const t = new P.Text({ text, style: { fontFamily: 'Nunito', fontWeight: '900', fontSize: big ? cell * .62 : cell * .44, fill: big ? 0xffd23c : 0xffffff, stroke: { color: 0x123a63, width: 5 }, align: 'center' } });
    t.anchor.set(.5); t.position.set(x, y); fxL.addChild(t);
    G.fromTo(t.scale, { x: .4, y: .4 }, { x: 1, y: 1, duration: .25, ease: 'back.out(3)' });
    G.to(t, { y: y - cell * .9, alpha: 0, duration: .8, delay: .15, ease: 'power1.in', onComplete: () => t.destroy() });
  }
  const WORDS = ['', '', '', 'Отлично!', 'Супер!', 'Невероятно!', 'Фруктовый шторм!'];
  function comboWord(n) { const w = WORDS[Math.min(n, WORDS.length - 1)]; if (!w) return; const el = $('combo'); el.textContent = w; el.classList.remove('show'); void el.offsetWidth; el.classList.add('show'); }

  /* ---------- Проигрывание шагов движка ---------- */
  const tint = (t) => (typeof t === 'number' && t >= 0 ? parseInt(Art.colors[t].slice(1), 16) : 0xffffff);
  async function playSwap(s, back) {
    const a = sprites.get(s.a.id), b = sprites.get(s.b.id);
    const pa = { x: X(s.a.c), y: Y(s.a.r) }, pb = { x: X(s.b.c), y: Y(s.b.r) };
    tileL.addChild(a);
    Snd.play('swap', 1, .5);
    G.to(a, { x: pb.x, y: pb.y, duration: .16, ease: 'power2.out' }); G.to(b, { x: pa.x, y: pa.y, duration: .16, ease: 'power2.out' });
    await wait(.17);
    if (back) { Snd.play('nope', 1, .6); haptic('light'); G.to(a, { x: pa.x, y: pa.y, duration: .16, ease: 'power2.out' }); G.to(b, { x: pb.x, y: pb.y, duration: .16, ease: 'power2.out' }); await wait(.17); }
  }
  async function playClear(s) {
    const big = s.explosions.length > 0;
    s.explosions.forEach((e) => {
      if (e.s === 'rh') beam(e.r, e.c, true); else if (e.s === 'rv') beam(e.r, e.c, false);
      else if (e.s === 'bomb') { ring(X(e.c), Y(e.r), 0xffe08a, 4.2); burst(X(e.c), Y(e.r), 0xffb02e, 16, 2); }
      else { ring(X(e.c), Y(e.r), 0xffffff, 7); }
    });
    if (big) { Snd.play(s.explosions.some((e) => e.s === 'bomb') ? 'thud' : 'zap', 1, .8); shake(Math.min(14, 5 + s.explosions.length * 3)); haptic('heavy'); } else { Snd.pop(s.combo); haptic(s.combo > 1 ? 'medium' : 'light'); }
    let sx = 0, sy = 0;
    s.cleared.forEach((cl) => {
      const n = sprites.get(cl.id); if (!n) return;
      sprites.delete(cl.id); sx += n.x; sy += n.y;
      burst(n.x, n.y, tint(cl.t), big ? 4 : 6, .8);
      G.to(n.scale, { x: 1.25, y: 1.25, duration: .07, ease: 'power1.out', onComplete: () => G.to(n.scale, { x: 0, y: 0, duration: .15, ease: 'back.in(2)' }) });
      G.to(n, { alpha: 0, duration: .12, delay: .1, onComplete: () => { G.killTweensOf(n.body); if (n.badge) { G.killTweensOf(n.badge); G.killTweensOf(n.badge.scale); } n.destroy({ children: true }); } });
    });
    s.iceHits.forEach((h) => { const sp = iceS[h.r][h.c]; if (!sp) return; burst(X(h.c), Y(h.r), 0xbfeaff, 5, .7); if (h.left > 0) sp.texture = TEX['ice' + h.left]; else { iceS[h.r][h.c] = null; G.to(sp, { alpha: 0, duration: .2, onComplete: () => sp.destroy() }); } });
    if (s.iceHits.length) Snd.play('ice', 1, .6);
    s.boxHits.forEach((h) => { const sp = boxS[h.r][h.c]; if (!sp) return; burst(X(h.c), Y(h.r), 0xd9a05c, 7, .9); if (h.left > 0) { sp.texture = TEX['box' + h.left]; G.fromTo(sp.scale, { x: sp.scale.x * 1.15, y: sp.scale.y * 1.15 }, { x: sp.scale.x, y: sp.scale.y, duration: .2 }); } else { boxS[h.r][h.c] = null; G.to(sp.scale, { x: 0, y: 0, duration: .18, ease: 'back.in(2)', onComplete: () => sp.destroy() }); } });
    if (s.boxHits.length) Snd.play('box', 1, .7);
    s.lockBreaks.forEach((h) => { const sp = lockS[h.r][h.c]; if (!sp) return; lockS[h.r][h.c] = null; burst(X(h.c), Y(h.r), 0xc9d2dc, 6, .9); G.to(sp, { alpha: 0, y: sp.y + cell * .4, rotation: .4, duration: .3, onComplete: () => sp.destroy() }); });
    if (s.cleared.length) floatText(sx / s.cleared.length, sy / s.cleared.length, '+' + s.score + (s.combo > 1 ? ' ×' + s.combo : ''), s.combo >= 3);
    if (s.combo >= 3) comboWord(s.combo);
    await wait(.2);
    s.created.forEach((cr) => { const n = makeTile(cr.id, cr.t, cr.s, cr.r, cr.c); G.from(n.scale, { x: 0, y: 0, duration: .3, ease: 'back.out(2.5)' }); ring(n.x, n.y, 0xffffff, 2.2); });
    if (s.created.length) { Snd.play('special', 1, .7); await wait(.12); }
    refreshHud();
  }
  async function playFall(s) {
    let maxT = 0, landed = false;
    const drop = (n, toR, dist, delay) => {
      const d = .13 + Math.sqrt(dist) * .09; maxT = Math.max(maxT, d + delay);
      G.to(n, { y: Y(toR), duration: d, delay, ease: 'power2.in', onComplete: () => { n.scale.set(1.12, .88); G.to(n.scale, { x: 1, y: 1, duration: .28, ease: 'elastic.out(1.1, .4)' }); if (!landed) { landed = true; Snd.play('land', .9 + Math.random() * .3, .35); } } });
    };
    s.moves.forEach((m) => { const n = sprites.get(m.id); if (n) drop(n, m.toR, Math.abs(m.toR - m.fromR), 0); });
    s.spawns.forEach((sp) => { const n = makeTile(sp.id, sp.t, sp.s, sp.fromR, sp.c); drop(n, sp.toR, sp.toR - sp.fromR, .02 * (S - sp.toR) * .5); });
    await wait(maxT + .04);
  }
  async function playCollect(s) {
    s.items.forEach((it) => { const n = sprites.get(it.id); if (!n) return; sprites.delete(it.id); tileL.removeChild(n); fxL.addChild(n); burst(n.x, n.y, 0xffd23c, 10, 1.2); G.to(n, { y: n.y - cell * 1.2, alpha: 0, duration: .5, ease: 'power2.out', onComplete: () => n.destroy({ children: true }) }); G.to(n.scale, { x: 1.5, y: 1.5, duration: .5 }); });
    Snd.play('goal'); haptic('medium'); refreshHud(); await wait(.3);
  }
  async function playShuffle(s) {
    s.tiles.forEach((t) => { const n = sprites.get(t.id); if (!n) return; n.data = { t: t.t, s: t.s }; G.to(n, { x: X(t.c), y: Y(t.r), duration: .45, ease: 'power2.inOut' }); G.to(n.scale, { x: .6, y: .6, duration: .22, yoyo: true, repeat: 1, onRepeat: () => dress(n) }); });
    floatText(app.screen.width / 2, by + cell * S / 2, 'Перемешиваем!', true); await wait(.55);
  }
  async function playTransform(s) { s.tiles.forEach((t) => { const n = sprites.get(t.id); if (!n) return; n.data = { t: t.t, s: t.s }; dress(n); G.from(n.scale, { x: 1.4, y: 1.4, duration: .3, ease: 'back.out(2)' }); }); Snd.play('special'); await wait(.3); }
  async function playSteps(steps) {
    for (const s of steps) {
      if (s.kind === 'swap') await playSwap(s);
      else if (s.kind === 'clear') await playClear(s);
      else if (s.kind === 'fall') await playFall(s);
      else if (s.kind === 'collect') await playCollect(s);
      else if (s.kind === 'shuffle') await playShuffle(s);
      else if (s.kind === 'transform') await playTransform(s);
    }
  }

  /* ---------- Интерфейс ---------- */
  function goalIcon(g) { if (g.type === 'collect') return Art.svg['f' + g.t]; if (g.type === 'ice') return Art.svg.ice1; if (g.type === 'box') return Art.svg.box1; if (g.type === 'ingredient') return Art.svg.ing; return null; }
  function buildHud() {
    $('levelPill').querySelector('.pill-label').textContent = run.kind === 'daily' ? 'Испытание' : 'Уровень';
    $('levelNum').textContent = run.kind === 'daily' ? 'дня' : level; $('levelNum').style.fontSize = run.kind === 'daily' ? '18px' : '';
    $('goals').innerHTML = st.goals.map((g, i) => { const ic = goalIcon(g); return `<div class="goal" id="goal${i}">${ic || '<div class="txt">★</div>'}<b></b></div>`; }).join('');
    refreshHud(true);
  }
  function refreshHud(silent) {
    st.goals.forEach((g, i) => {
      const el = $('goal' + i); if (!el) return;
      const left = Math.max(0, g.target - g.count), b = el.querySelector('b'), txt = g.type === 'score' ? String(left) : String(left);
      if (b.textContent !== txt) { b.textContent = txt; if (!silent) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); } }
      if (left === 0 && !el.classList.contains('done')) { el.classList.add('done'); if (!silent) Snd.play('goal', 1.1, .6); }
    });
    const left = Math.max(0, cap - st.moves);
    $('movesNum').textContent = cap ? left : st.moves;
    $('movesPill').classList.toggle('low', !!cap && left <= 3 && left > 0 && !over);
    $('scoreNum').textContent = st.score;
    // полоса звёзд: чем меньше ходов потрачено, тем она полнее; деления — пороги 3 и 2 звёзд
    const two = Math.ceil(st.par * 1.5);
    const fill = st.moves <= st.par ? 100 - (st.moves / st.par) * 34 : st.moves <= two ? 66 - ((st.moves - st.par) / Math.max(1, two - st.par)) * 33 : Math.max(6, 33 - ((st.moves - two) / Math.max(1, cap - two)) * 27);
    $('starFill').style.width = fill + '%';
  }

  /* ---------- Уровень ---------- */
  async function startLevel(n, special) {
    over = true; busy = true; armed = null;
    $('map').hidden = true; $('ui').hidden = false; world.visible = true; refreshWallet();
    run = { kind: special ? special.kind : 'level', runId: special ? special.runId : null, log: [], at: Date.now() };
    let seed = special ? special.seed : undefined;
    if (!special && online) {
      try { const r = await Promise.race([api('/api/level/start', { level: n }), new Promise((ok) => setTimeout(() => ok(null), 2000))]); if (r && r.data && r.data.runId) { run.runId = r.data.runId; seed = r.data.seed; } } catch (e) { /* без подтверждения сервером */ }
    }
    if (!special) level = n;
    over = false; busy = false;
    cfg = E.levelConfig(special ? special.tpl : n); st = E.createBoard(cfg, seed != null ? { seed } : {}); S = st.size;
    cap = special ? 0 : Math.round(st.par * (n <= 4 ? 3 : 2));
    $('bar').querySelectorAll('.boost').forEach((b) => { b.style.visibility = special ? 'hidden' : ''; });
    $('progress').style.visibility = special ? 'hidden' : '';
    layout(); buildBoard(); buildHud();
    // фишки ссыпаются сверху волной
    sprites.forEach((node) => { const ty = node.y; node.y = ty - cell * (S + 2); G.to(node, { y: ty, duration: .5, delay: (node.x - bx) / cell * .03 + (S - (ty - by) / cell) * .03, ease: 'bounce.out' }); });
    [...underL.children, ...overL.children].forEach((sp) => G.from(sp, { alpha: 0, duration: .4 }));
    armHint();
    const TIPS = { swap: 'Проведи по фрукту, чтобы поменять его с соседним. Собери три одинаковых в ряд!', special: 'Четыре в ряд — ракета, пять — радужная фишка. Нажми на бонус, чтобы взорвать его.', ice: 'Лёд тает, когда на нём собирают ряд.', ingredient: 'Доведи золотой жёлудь до нижнего ряда.', box: 'Ящики ломаются, когда рядом собирают ряд.', lock: 'Фрукт в цепях не двигается. Собери с ним ряд, чтобы освободить.' };
    const tip = cfg.newMechanic && !store.get('tip.' + cfg.newMechanic, false) ? TIPS[cfg.newMechanic] : null;
    $('tip').hidden = !tip; if (tip) $('tip').textContent = tip;
  }
  function hideTip() { if (!$('tip').hidden) { $('tip').hidden = true; store.set('tip.' + cfg.newMechanic, true); } }
  async function afterMove() {
    refreshHud();
    if (E.isComplete(st)) return win();
    if (cap && st.moves >= cap) return lose();
    armHint();
  }
  async function win() {
    over = true; busy = true; clearHint();
    $('movesPill').classList.remove('low');
    await wait(.25);
    const fin = E.detonateAll(st);
    if (fin) { comboWord(6); await playSteps(fin); }
    if (run.kind === 'daily') return finishDaily();
    const stars = E.computeStars(st.moves, st.par);
    if (level >= store.get('level', 1)) store.set('level', level + 1);
    const best = store.get('stars', {}); if ((best[level] || 0) < stars) { best[level] = stars; store.set('stars', best); }
    const reward = 20 + stars * 10; W.coins += reward; st.reward = reward; if (st.score > store.get('bestScore', 0)) store.set('bestScore', st.score); saveW();
    Snd.play('win', 1, .8); haptic('ok');
    for (let i = 0; i < 26; i++) G.delayedCall(Math.random() * .8, () => burst(Math.random() * app.screen.width, by + Math.random() * cell * S, tint(Math.floor(Math.random() * 6)), 6, 2));
    showCard(true, stars);
    if (run.runId) verifyWin(run);
  }
  async function verifyWin(r) {
    // сервер не засчитает слишком быстрый забег, поэтому ждём положенное время
    const wait2 = 1600 + r.log.length * 350 - (Date.now() - r.at); if (wait2 > 0) await new Promise((ok) => setTimeout(ok, wait2));
    try {
      const { data } = await api('/api/level/finish', { runId: r.runId, log: r.log });
      if (data && data.drop) { const def = Items.BY_ID[data.drop.itemId], rar = Items.rarityOf(def ? def.rarity : 0); const el = $('cardDrop'); el.style.setProperty('--rc', rar.color); el.innerHTML = `<small>Выпал предмет · ${rar.name}</small>${def ? def.name : 'Предмет'}${data.drop.shiny ? ' ✨' : ''}`; el.hidden = $('veil').hidden; if (!el.hidden) { Snd.play('special'); haptic('ok'); } else toast('Выпал предмет: ' + (def ? def.name : '')); }
      loadEco();
    } catch (e) { /* подтверждение не дошло — прогресс всё равно сохранён */ }
  }
  function lose() { over = true; busy = true; clearHint(); tickLives(); if (W.lives > 0) { W.lives--; if (!W.lifeAt) W.lifeAt = Date.now() + LIFE_MS; saveW(); } Snd.play('lose', 1, .8); haptic('heavy'); showCard(false, 0); }
  function showCard(won, stars) {
    $('card').classList.toggle('lose', !won);
    $('cardTitle').textContent = won ? 'Победа!' : 'Ходы закончились';
    $('cardText').textContent = won ? `Уровень ${level} пройден · ${st.score} очков` : 'Совсем чуть-чуть не хватило. Попробуем ещё раз?';
    $('cardGoals').innerHTML = won ? '' : st.goals.filter((g) => g.count < g.target).map((g) => `<div class="goal">${goalIcon(g) || '<div class="txt">★</div>'}<b>${g.target - g.count}</b></div>`).join('');
    document.querySelectorAll('#stars i').forEach((el, i) => { el.classList.remove('on'); el.style.backgroundImage = `url("data:image/svg+xml,${encodeURIComponent(i < stars ? Art.svg.star : Art.svg.starOff)}")`; el.style.animationDelay = (.35 + i * .28) + 's'; });
    $('btnMain').textContent = won ? 'Дальше' : (W.lives > 0 ? 'Ещё раз' : 'На карту');
    $('btnAlt').hidden = !(won || W.lives > 0);
    $('cardDrop').hidden = true;
    $('cardReward').hidden = !won; if (won) $('cardReward').querySelector('b').textContent = '+' + st.reward;
    if (!won) $('cardText').textContent = W.lives > 0 ? `Совсем чуть-чуть не хватило. Осталось жизней: ${W.lives}` : 'Жизни закончились. Новая появится через 20 минут.';
    $('veil').hidden = false;
    if (won) { void $('stars').offsetWidth; document.querySelectorAll('#stars i').forEach((el, i) => { el.classList.add('on'); if (i < stars) G.delayedCall(.35 + i * .28, () => Snd.play('star', 1 + i * .12, .7)); }); }
    $('btnMain').onclick = () => { Snd.play('click'); $('veil').hidden = true; if (!won && W.lives <= 0) return showMap(); if (won) tryStart(level + 1); else startLevel(level); };
    $('btnAlt').onclick = () => { Snd.play('click'); $('veil').hidden = true; showMap(); };
  }

  /* ---------- Подсказка ---------- */
  let hintTimer = null, hintTweens = [];
  function clearHint() { if (hintTimer) { hintTimer.kill(); hintTimer = null; } hintTweens.forEach((t) => { t.kill(); const n = t.targets()[0]; if (n && !n.destroyed) n.set ? 0 : 0; }); hintTweens = []; sprites.forEach((n) => { if (n._hint) { n._hint = false; G.to(n.scale, { x: 1, y: 1, duration: .15 }); } }); }
  function armHint() {
    clearHint();
    hintTimer = G.delayedCall(4.5, () => {
      const h = E.findHint(st); if (!h || busy) return;
      const cells = h.tap ? [h.tap] : [h.a, h.b];
      cells.forEach((p) => { const t = st.tiles[p.r][p.c], n = t && sprites.get(t.id); if (!n) return; n._hint = true; hintTweens.push(G.to(n.scale, { x: 1.16, y: 1.16, duration: .4, ease: 'sine.inOut', yoyo: true, repeat: -1 })); });
    });
  }

  /* ---------- Управление ---------- */
  let down = null;
  const cellAt = (x, y) => { const c = Math.floor((x - bx) / cell), r = Math.floor((y - by) / cell); return r >= 0 && c >= 0 && r < S && c < S ? { r, c } : null; };
  async function doSwap(a, b) {
    if (busy || over) return;
    busy = true; clearHint(); hideTip();
    const res = E.trySwap(st, a, b);
    if (!res.valid) { if (res.swapStep) await playSwap(res.swapStep, true); else { const t = st.tiles[a.r][a.c], n = t && sprites.get(t.id); if (n) G.fromTo(n, { x: n.x - 5 }, { x: X(a.c), duration: .3, ease: 'elastic.out(1.5, .2)' }); Snd.play('nope', 1, .6); await wait(.15); } busy = false; armHint(); return; }
    run.log.push({ k: 's', a: [a.r, a.c], b: [b.r, b.c] });
    await playSteps(res.steps); busy = false; afterMove();
  }
  async function useBoost(kind, p) {
    if (busy || over) return;
    busy = true; clearHint(); hideTip();
    const res = E.useBooster(st, kind, p ? p.r : 0, p ? p.c : 0);
    setArmed(null);
    if (res.valid) { run.log.push({ k: 'b', b: kind, r: p ? p.r : 0, c: p ? p.c : 0 }); W.boost[kind]--; saveW(); refreshWallet(); Snd.play('special'); haptic('medium'); if (p) { ring(X(p.c), Y(p.r), 0xffd23c, 3); } await playSteps(res.steps); }
    busy = false; if (res.valid) afterMove(); else armHint();
  }
  function setArmed(k) { armed = k; document.querySelectorAll('.boost').forEach((b) => b.classList.toggle('armed', b.dataset.kind === k)); $('tip').hidden = !k; if (k) $('tip').textContent = ({ hammer: 'Выбери фишку или ящик — молоток его разобьёт.', rocket: 'Выбери клетку — крест очистит её ряд и столбец.', bomb: 'Выбери клетку — бомба взорвёт всё вокруг.', rainbow: 'Выбери фрукт — радуга соберёт все такие же.' })[k]; }
  document.querySelectorAll('.boost').forEach((b) => { b.onclick = () => {
    if (busy || over) return;
    const k = b.dataset.kind; Snd.play('click');
    if (armed === k) return setArmed(null);
    if ((W.boost[k] || 0) <= 0) { if (W.coins < PRICE[k]) { floatText(app.screen.width / 2, by + cell * S / 2, 'Не хватает монет', false); return; } W.coins -= PRICE[k]; W.boost[k] = 1; saveW(); refreshWallet(); }
    if (run.kind !== 'level') return;
    if (k === 'shuffle') return useBoost('shuffle', null);
    setArmed(k);
  }; });
  $('btnPause').onclick = () => {
    if (over) return; Snd.play('click');
    $('card').classList.add('lose'); $('cardTitle').textContent = 'Пауза'; $('cardText').textContent = 'Если выйти сейчас, жизнь сгорит.'; $('cardGoals').innerHTML = ''; $('cardReward').hidden = true;
    $('btnMain').textContent = 'Продолжить'; $('btnAlt').hidden = false; $('btnAlt').textContent = 'Выйти на карту'; $('veil').hidden = false;
    $('btnMain').onclick = () => { $('veil').hidden = true; $('btnAlt').textContent = 'На карту'; };
    $('btnAlt').onclick = () => { $('veil').hidden = true; $('btnAlt').textContent = 'На карту'; over = true; clearHint(); tickLives(); if (st.moves > 0 && W.lives > 0) { W.lives--; if (!W.lifeAt) W.lifeAt = Date.now() + LIFE_MS; saveW(); } showMap(); };
  };
  async function doTap(p) {
    if (busy || over) return;
    if (armed) return useBoost(armed, p);
    const t = st.tiles[p.r][p.c];
    if (!t || !t.s) return;
    busy = true; clearHint();
    const res = E.activateSpecial(st, p.r, p.c);
    if (res.valid) { run.log.push({ k: 't', r: p.r, c: p.c }); await playSteps(res.steps); }
    busy = false; if (res.valid) afterMove(); else armHint();
  }
  app.canvas.addEventListener('pointerdown', (e) => { const p = cellAt(e.clientX, e.clientY); if (!p || busy || over || !st) { down = null; return; } if (armed) { down = { p, x: e.clientX, y: e.clientY, moved: false }; return; } down = { p, x: e.clientX, y: e.clientY, moved: false }; const t = st.tiles[p.r][p.c], n = t && sprites.get(t.id); if (n && E.isMovable(st, p.r, p.c)) { G.to(n.scale, { x: 1.12, y: 1.12, duration: .1 }); down.node = n; } });
  app.canvas.addEventListener('pointermove', (e) => {
    if (!down || down.moved || armed) return;
    const dx = e.clientX - down.x, dy = e.clientY - down.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < cell * .3) return;
    down.moved = true;
    if (down.node && !down.node.destroyed) G.to(down.node.scale, { x: 1, y: 1, duration: .1 });
    const b = Math.abs(dx) > Math.abs(dy) ? { r: down.p.r, c: down.p.c + Math.sign(dx) } : { r: down.p.r + Math.sign(dy), c: down.p.c };
    doSwap(down.p, b);
  });
  const up = () => { if (!down) { return; } if (down.node && !down.node.destroyed) G.to(down.node.scale, { x: 1, y: 1, duration: .1 }); if (!down.moved) doTap(down.p); down = null; };
  app.canvas.addEventListener('pointerup', up); app.canvas.addEventListener('pointercancel', () => { down = null; });

  /* ---------- Карта уровней ---------- */
  const STEP = 92;
  function renderMap() {
    const cur = store.get('level', 1), best = store.get('stars', {});
    const total = Math.ceil((cur + 12) / 10) * 10, w = $('mapScroll').clientWidth, H = total * STEP + 260;
    const xy = (n) => ({ x: w / 2 + Math.sin(n * .9) * w * .27, y: H - 150 - (n - 1) * STEP });
    let html = '';
    for (let ch = 0; ch < total / 10; ch++) {
      const c = E.CHAPTERS[ch % E.CHAPTERS.length], top = xy(ch * 10 + 10).y - STEP / 2, bot = ch === 0 ? H : xy(ch * 10 + 1).y + STEP / 2;
      html += `<div class="chap" style="top:${ch === total / 10 - 1 ? 0 : top}px;height:${bot - (ch === total / 10 - 1 ? 0 : top)}px;background:linear-gradient(${c.bg[1]},${c.bg[0]})"><h2>${c.name}</h2></div>`;
    }
    let d = '';
    for (let n = 1; n <= total; n++) { const p = xy(n); d += (n === 1 ? 'M' : 'L') + p.x.toFixed(0) + ' ' + p.y.toFixed(0); }
    html += `<svg class="road" width="${w}" height="${H}"><path d="${d}" fill="none" stroke="rgba(8,30,60,.35)" stroke-width="26" stroke-linecap="round" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="#fff6dc" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="#e8c98a" stroke-width="4" stroke-dasharray="2 16" stroke-linecap="round"/></svg>`;
    const starUrl = svgUrl('star'), offUrl = svgUrl('starOff');
    for (let n = 1; n <= total; n++) {
      const p = xy(n), s = best[n] || 0, cls = n > cur ? 'locked' : n === cur ? 'cur' : '';
      html += `<button class="node ${cls} ${n % 10 === 0 ? 'hard' : ''}" data-n="${n}" style="left:${p.x.toFixed(0)}px;top:${p.y.toFixed(0)}px">${n}${n < cur ? `<span class="st">${[0, 1, 2].map((i) => `<i style='background-image:${i < s ? starUrl : offUrl}'></i>`).join('')}</span>` : ''}</button>`;
    }
    const path = $('path'); path.style.height = H + 'px'; path.innerHTML = html;
    path.querySelectorAll('.node:not(.locked)').forEach((b) => { b.onclick = () => tryStart(parseInt(b.dataset.n, 10)); });
    $('mapScroll').scrollTop = xy(cur).y - $('mapScroll').clientHeight * .55;
    $('btnPlay').textContent = 'Играть · уровень ' + cur;
    $('btnPlay').onclick = () => tryStart(cur);
  }
  function tryStart(n) {
    Snd.unlock(); Snd.play('click'); tickLives();
    if (W.lives <= 0) { toast('Нет жизней — новая через ' + $('livesTimer').textContent); haptic('heavy'); return; }
    const pc = E.levelConfig(n), ps = E.createBoard(pc);
    $('preTitle').textContent = 'Уровень ' + n;
    $('preGoals').innerHTML = ps.goals.map((g) => `<div class="goal">${goalIcon(g) || '<div class="txt">★</div>'}<b>${g.target}</b></div>`).join('');
    $('preMoves').textContent = 'Ходов: ' + Math.round(ps.par * (n <= 4 ? 3 : 2)) + (pc.hard ? ' · сложный уровень' : '');
    $('pre').hidden = false;
    $('btnGo').onclick = () => { Snd.play('click'); $('pre').hidden = true; startLevel(n); };
    $('btnPreClose').onclick = () => { Snd.play('click'); $('pre').hidden = true; if (!$('ui').hidden) showMap(); };
  }

  /* ---------- Меню: вкладки ---------- */
  let tab = 'tabHome';
  const NAV = { tabShop: 'navShop', tabMap: 'navMap', tabHome: 'navHome', tabTop: 'navTop', tabSet: 'navSet' };
  document.querySelectorAll('#nav button').forEach((b) => { b.querySelector('i').style.backgroundImage = svgUrl(NAV[b.dataset.tab]); b.onclick = () => { Snd.unlock(); Snd.play('click'); showTab(b.dataset.tab); }; });
  function showMap(t) { $('ui').hidden = true; $('map').hidden = false; world.visible = false; $('tip').hidden = true; showTab(t || tab); }
  function showTab(t) {
    tab = t;
    document.querySelectorAll('.tab').forEach((el) => { el.hidden = el.id !== t; });
    document.querySelectorAll('#nav button').forEach((b) => b.classList.toggle('on', b.dataset.tab === t));
    refreshWallet();
    ({ tabHome: renderHome, tabMap: renderMap, tabShop: renderShop, tabTop: renderTop, tabSet: renderSet })[t]();
  }
  const totalStars = () => Object.values(store.get('stars', {})).reduce((a, b) => a + b, 0);
  function renderHome() {
    const cur = store.get('level', 1), ch = E.CHAPTERS[Math.floor((cur - 1) / 10) % E.CHAPTERS.length];
    if (!$('homeFruits').innerHTML) { $('homeFruits').innerHTML = [0, 1, 2, 3, 4, 5].map((i) => Art.svg['f' + i]).join(''); $('tabHome').style.setProperty('--homebg', `url("data:image/svg+xml,${encodeURIComponent(Art.background(400, 760))}")`); }
    $('homeChapter').textContent = ch.name; $('homeStars').textContent = '★ ' + totalStars();
    $('btnPlayHome').textContent = 'Играть · ' + cur;
    $('btnPlayHome').onclick = () => tryStart(cur);
    $('dailyDot').hidden = !dailyReady();
    $('btnDaily').onclick = () => { Snd.play('click'); openDaily(); };
    $('btnArena').onclick = () => { Snd.play('click'); openArena(); };
    $('btnBoss').onclick = () => { Snd.play('click'); openBoss(); };
  }

  /* ---------- Магазин ---------- */
  const SHOP = [
    { id: 'hammer', pic: 'hammer', name: 'Молоток ×3', text: 'Разбивает любую фишку или ящик', price: 200, give: () => { W.boost.hammer += 3; } },
    { id: 'rocket', pic: 'cross', name: 'Крест ×3', text: 'Очищает ряд и столбец', price: 300, give: () => { W.boost.rocket += 3; } },
    { id: 'shuffle', pic: 'shuffle', name: 'Перемешивание ×3', text: 'Меняет фишки местами', price: 150, give: () => { W.boost.shuffle += 3; } },
    { id: 'bomb', pic: 'bombIco', name: 'Бомба ×3', text: 'Взрывает всё вокруг клетки', price: 400, give: () => { W.boost.bomb += 3; } },
    { id: 'rainbow', pic: 'rainbow', name: 'Радуга ×3', text: 'Собирает все фрукты одного вида', price: 500, give: () => { W.boost.rainbow += 3; } },
    { id: 'lives', pic: 'heart', name: 'Полные жизни', text: 'Сразу пять жизней', price: 250, can: () => W.lives < MAX_LIVES, give: () => { W.lives = MAX_LIVES; W.lifeAt = 0; } }
  ];
  const starPic = (p) => (p.grant.shards && !p.grant.soft ? 'gem' : p.grant.vipDays ? 'crown' : p.id === 'coins5k' ? 'coin' : p.legendary ? 'bombIco' : 'gift');
  function renderShop() {
    const coinIc = `<i class="ic coin" style='background-image:${svgUrl('coin')}'></i>`, starIc = `<i class="ic" style='background-image:${svgUrl('star')}'></i>`;
    const prods = online && Items ? Items.STARS_PRODUCTS.filter((p) => !p.hidden && !p.id.startsWith('item_') && !(p.once && eco && eco.once && eco.once.includes(p.id))) : [];
    $('shopList').innerHTML = SHOP.map((it) => `<div class="item"><div class="pic">${Art.svg[it.pic]}</div><div class="txt"><b>${it.name}</b><small>${it.text}</small></div><button class="price ${W.coins < it.price || (it.can && !it.can()) ? 'no' : ''}" data-id="${it.id}">${coinIc}${it.price}</button></div>`).join('') +
      `<p class="note">У вас: молоток ${W.boost.hammer}, крест ${W.boost.rocket}, перемешивание ${W.boost.shuffle}, бомба ${W.boost.bomb}, радуга ${W.boost.rainbow}.${eco ? `<br>Самоцветы: ${eco.shards || 0}${eco.vipUntil > Date.now() ? ' · VIP активен' : ''}` : ''}</p>` +
      (prods.length ? '<h2 class="sub">За Telegram Stars</h2>' + prods.map((p) => `<div class="item"><div class="pic">${Art.svg[starPic(p)]}</div><div class="txt"><b>${escH(plain(p.title))}${p.tag ? `<span class="tag">${escH(p.tag)}</span>` : ''}</b><small>${escH(plain(p.desc))}</small></div><button class="price stars" data-star="${p.id}">${starIc}${p.stars}</button></div>`).join('') : '');
    $('shopList').querySelectorAll('.price[data-id]').forEach((b) => { b.onclick = () => {
      const it = SHOP.find((x) => x.id === b.dataset.id);
      if (it.can && !it.can()) return toast('Жизни и так полные');
      if (W.coins < it.price) { haptic('heavy'); return toast('Не хватает монет'); }
      W.coins -= it.price; it.give(); saveW(); Snd.play('special'); haptic('ok'); toast('Куплено: ' + it.name); refreshWallet(); renderShop();
    }; });
    $('shopList').querySelectorAll('.price[data-star]').forEach((b) => { b.onclick = () => { Snd.play('click'); buyStars(b.dataset.star); }; });
    if (online && !eco) loadEco().then((e) => { if (e && tab === 'tabShop') renderShop(); });
  }

  /* ---------- Подарок дня: 7 дней подряд, пропуск сбрасывает серию ---------- */
  const DAILY = [30, 40, 50, 60, 80, 100, 200];
  const dayNum = () => Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 86400000);
  const dailyState = () => { const d = store.get('daily', { last: 0, streak: 0 }); if (d.last && dayNum() - d.last > 1) d.streak = 0; return d; };
  const dailyReady = () => dailyState().last !== dayNum();
  function openDaily() {
    const d = dailyState(), ready = d.last !== dayNum(), idx = d.streak % 7;
    $('dailyGrid').innerHTML = DAILY.map((c, i) => `<div class="day ${i < idx ? 'got' : ''} ${i === idx && ready ? 'now' : ''}"><small>День ${i + 1}</small><i class="ic coin" style='background-image:${svgUrl(i === 6 ? 'gift' : 'coin')}'></i><div>${c}${i === 6 ? ' + молоток' : ''}</div></div>`).join('');
    $('btnClaim').hidden = !ready; $('btnDailyClose').textContent = ready ? 'Позже' : 'Приходите завтра';
    $('daily').hidden = false;
    $('btnDailyClose').onclick = () => { $('daily').hidden = true; };
    $('btnClaim').onclick = () => {
      W.coins += DAILY[idx]; if (idx === 6) W.boost.hammer += 1;
      store.set('daily', { last: dayNum(), streak: d.streak + 1 }); saveW();
      Snd.play('win', 1, .6); haptic('ok'); $('daily').hidden = true; toast('+' + DAILY[idx] + ' монет'); refreshWallet(); if (tab === 'tabHome') renderHome();
    };
  }

  /* ---------- Связь с сервером (только внутри Telegram) ---------- */
  const initData = (tg && tg.initData) || '';
  const me = tg && tg.initDataUnsafe && tg.initDataUnsafe.user ? String(tg.initDataUnsafe.user.id) : null;
  const meta = store.get('meta', { synced: false, adminRev: 0 });
  let online = false, pushT = null;
  async function api(path, body) {
    const r = await fetch(path, { method: body ? 'POST' : 'GET', headers: Object.assign({ 'X-Telegram-Init-Data': initData }, body ? { 'Content-Type': 'application/json' } : {}), body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, data: await r.json().catch(() => ({})) };
  }
  function adopt(p, full) {
    if (p.bestLevel > store.get('level', 1)) { store.set('level', p.bestLevel); level = p.bestLevel; }
    if (full) { W.coins = p.coins; W.gems = p.gems || 0; BK.forEach((k) => { W.boost[k] = p.boosters && typeof p.boosters[k] === 'number' ? p.boosters[k] : W.boost[k]; }); }
    meta.adminRev = p.adminRev || 0; meta.synced = true; store.set('meta', meta); store.set('wallet', W);
  }
  async function pull() {
    if (!initData) return;
    try {
      const { status, data } = await api('/api/player-sync');
      if (status !== 200 || !data.player) return;
      online = true;
      const p = data.player, fresh = !meta.synced && store.get('level', 1) <= 1;
      if (fresh) { W.coins = Math.max(W.coins, p.coins || 0); W.gems = Math.max(W.gems, p.gems || 0); BK.forEach((k) => { W.boost[k] = Math.max(W.boost[k], (p.boosters && p.boosters[k]) || 0); }); }
      adopt(p, meta.synced && (p.adminRev || 0) > meta.adminRev);
      push(); loadEco();
    } catch (e) { /* нет сети — играем с сохранением на устройстве */ }
  }
  function push() {
    if (!initData || !online) return;
    clearTimeout(pushT);
    pushT = setTimeout(async () => {
      try {
        const { status, data } = await api('/api/save-progress', { level: store.get('level', 1), coins: W.coins, totalStars: totalStars(), score: store.get('bestScore', 0), gems: W.gems, boosters: Object.assign({}, W.boost), legendary: Object.assign({}, W.leg), adminRev: meta.adminRev });
        if (status === 409 && data.player) { adopt(data.player, true); refreshWallet(); }
      } catch (e) { /* отправим при следующем изменении */ }
    }, 800);
  }
  /* ---------- Экономика на сервере: начисления, предметы, самоцветы ---------- */
  const Items = window.FBItems;
  let eco = null;
  function applyReward(rw) {
    if (!rw) return;
    if (rw.coins) W.coins += rw.coins;
    if (rw.gems) W.gems += rw.gems;
    if (rw.lives) { W.lives = MAX_LIVES; W.lifeAt = 0; }
    if (rw.boosters) Object.keys(rw.boosters).forEach((k) => { if (BK.includes(k)) W.boost[k] += rw.boosters[k]; });
    if (rw.legendary) Object.keys(rw.legendary).forEach((k) => { W.leg[k] = (W.leg[k] || 0) + rw.legendary[k]; });
  }
  async function loadEco() {
    if (!online) return null;
    try {
      const { status, data } = await api('/api/eco/me');
      if (status !== 200) return eco;
      eco = data;
      if (data.grants && data.grants.length) {
        data.grants.forEach((g) => applyReward(g.rw));
        const ack = await api('/api/eco/grants/ack', { ids: data.grants.map((g) => g.id) });
        if (ack.status === 200) { saveW(); refreshWallet(); toast('Получено: ' + String(data.grants[0].title || 'награда').replace(/^[^\wА-Яа-яЁё]+/, '')); Snd.play('goal'); }
        eco.grants = [];
      }
    } catch (e) { /* попробуем позже */ }
    return eco;
  }
  const plain = (t) => String(t).replace(/[\u{1F000}-\u{1FFFF}\u2600-\u27BF\uFE0F\u200D]/gu, '').replace(/💵|💠/g, '').trim();
  async function buyStars(id) {
    if (!online) return toast('Покупки доступны только в Telegram');
    const { status, data } = await api('/api/stars/invoice', { productId: id });
    if (status !== 200 || !data.link) return toast(data.error || 'Не удалось создать счёт');
    const done = (s) => { if (s === 'paid') { toast('Оплата прошла, зачисляем…'); setTimeout(async () => { await loadEco(); if (tab === 'tabShop') renderShop(); }, 1500); } else if (s === 'failed') toast('Оплата не прошла'); };
    if (tg && tg.openInvoice) tg.openInvoice(data.link, done); else window.open(data.link, '_blank');
  }

  /* ---------- Испытание дня: одно поле для всех, побеждает тот, кто потратил меньше ходов ---------- */
  const escH = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function openEvent(title, html, btn, onBtn) {
    $('eventTitle').textContent = title; $('eventBody').innerHTML = html;
    $('btnEvent').hidden = !btn; if (btn) { $('btnEvent').textContent = btn; $('btnEvent').onclick = () => { Snd.play('click'); onBtn(); }; }
    $('btnEventClose').onclick = () => { $('event').hidden = true; };
    $('event').hidden = false;
  }
  const rankRows = (list, val) => list.map((x, i) => `<div class="mini-rank ${String(x.uid || x.id) === me ? 'me' : ''}"><span>${i + 1}</span><span>${escH(x.name || 'Игрок')}</span><span>${val(x)}</span></div>`).join('');
  async function openArena() {
    if (!online) return openEvent('Испытание дня', '<p>Испытание доступно только внутри Telegram: все игроки проходят одно и то же поле, и сервер сравнивает результаты.</p>');
    openEvent('Испытание дня', '<p>Загрузка…</p>');
    try {
      const { data: d } = await api('/api/arena/daily');
      const left = Math.max(0, d.endsAt - Date.now()), hh = Math.floor(left / 3600000), mm = Math.floor(left / 60000) % 60;
      const html = `<p>Одно поле для всех. Побеждает тот, кто выполнит цель за меньшее число ходов. Бустеры запрещены.</p><p>До конца: ${hh} ч ${mm} мин · призы первым трём</p>` +
        (d.best ? `<p>Ваш лучший результат: ${d.best.moves} ходов${d.myRank ? ' · место ' + d.myRank : ''}</p>` : '') +
        (d.top && d.top.length ? rankRows(d.top, (x) => x.moves + ' ход.') : '<p>Пока никто не прошёл — будьте первым!</p>');
      openEvent('Испытание дня', html, d.attemptsLeft > 0 ? `Играть · попыток ${d.attemptsLeft}` : null, async () => {
        const { status, data: s } = await api('/api/arena/daily/start', {});
        if (status !== 200 || !s.runId) return toast(s.error || 'Не удалось начать');
        $('event').hidden = true; startLevel(0, { kind: 'daily', tpl: s.tpl, seed: s.seed, runId: s.runId });
      });
    } catch (e) { openEvent('Испытание дня', '<p>Не удалось загрузить. Проверьте связь и попробуйте ещё раз.</p>'); }
  }
  async function finishDaily() {
    Snd.play('win', 1, .8); haptic('ok');
    const r = run, moves = st.moves;
    let text = `Цель выполнена за ${moves} ходов.`;
    try { const { data } = await api('/api/arena/daily/finish', { runId: r.runId, log: r.log }); if (data && data.verified) text += data.myRank ? ` Ваше место: ${data.myRank}.` : ' Результат записан.'; else text += ' Сервер не подтвердил результат.'; loadEco(); } catch (e) { text += ' Нет связи — результат не записан.'; }
    $('card').classList.remove('lose'); $('cardTitle').textContent = 'Готово!'; $('cardText').textContent = text; $('cardGoals').innerHTML = ''; $('cardReward').hidden = true; $('cardDrop').hidden = true;
    document.querySelectorAll('#stars i').forEach((el) => { el.classList.remove('on'); el.style.backgroundImage = ''; });
    $('btnMain').textContent = 'К испытанию'; $('btnAlt').hidden = false; $('btnAlt').textContent = 'На главную'; $('veil').hidden = false;
    $('btnMain').onclick = () => { $('veil').hidden = true; $('btnAlt').textContent = 'На карту'; showMap('tabHome'); openArena(); };
    $('btnAlt').onclick = () => { $('veil').hidden = true; $('btnAlt').textContent = 'На карту'; showMap('tabHome'); };
  }
  async function openBoss() {
    if (!online) return openEvent('Мировой босс', '<p>Босс доступен только внутри Telegram: его бьют все игроки вместе.</p>');
    openEvent('Мировой босс', '<p>Загрузка…</p>');
    try {
      const { data } = await api('/api/boss/status'), b = data.boss;
      const left = Math.max(0, b.endsAt - Date.now()), dd = Math.floor(left / 86400000), hh = Math.floor(left / 3600000) % 24;
      openEvent(plain(b.name) || 'Мировой босс', `<div class="hp"><i style="width:${Math.max(0, Math.min(100, b.hp / b.maxHp * 100))}%"></i><b>${b.hp.toLocaleString('ru')} / ${b.maxHp.toLocaleString('ru')}</b></div>` +
        `<p>Каждая победа на уровне, подтверждённая сервером, наносит боссу урон, равный вашим очкам. Когда босс падёт, награду получат все участники.</p><p>Осталось: ${dd} д ${hh} ч · участников: ${b.participants}</p>` +
        `<p>Ваш урон: ${b.myDamage.toLocaleString('ru')}${b.myRank ? ' · место ' + b.myRank : ''}</p>` + rankRows(b.top || [], (x) => x.dmg.toLocaleString('ru')),
        'В бой!', () => { $('event').hidden = true; tryStart(store.get('level', 1)); });
    } catch (e) { openEvent('Мировой босс', '<p>Не удалось загрузить. Проверьте связь и попробуйте ещё раз.</p>'); }
  }

  function renderSet() {
    $('syncNote').textContent = online ? 'Прогресс сохраняется на сервере и привязан к вашему Telegram.' : (initData ? 'Нет связи с сервером — прогресс пока сохраняется на этом устройстве.' : 'Игра открыта вне Telegram — прогресс сохраняется только на этом устройстве.');
    $('btnNews').onclick = () => { const u = 'https://t.me/fruitblitz_news'; try { tg && tg.openTelegramLink ? tg.openTelegramLink(u) : window.open(u, '_blank'); } catch (e) { window.open(u, '_blank'); } };
  }
  async function renderTop() {
    const box = $('topList');
    box.innerHTML = '<p class="note">Загрузка…</p>';
    try {
      const { data } = await api('/api/leaderboard?limit=50');
      const list = (data && data.leaderboard) || [];
      const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
      box.innerHTML = list.length ? list.map((p, i) => `<div class="rank p${i + 1} ${p.id === me ? 'me' : ''}"><span class="pos">${i + 1}</span><span class="nm">${esc(p.name || 'Игрок')}</span><span class="lv">ур. ${p.bestLevel} <small>★ ${p.totalStars}</small></span></div>`).join('') : '<p class="note">Пока никого. Пройдите первый уровень — и будете первым!</p>';
    } catch (e) { box.innerHTML = '<p class="note">Не удалось загрузить рейтинг. Проверьте связь и откройте вкладку ещё раз.</p>'; }
  }

  /* ---------- Запуск ---------- */
  let rz = null;
  window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(async () => { await drawBackground(); if (!st || $('ui').hidden) { if (!$('map').hidden) showMap(); return; } layout(); sprites.forEach((n) => { G.killTweensOf(n); }); const pos = new Map(); for (let r = 0; r < S; r++) for (let c = 0; c < S; c++) { const t = st.tiles[r][c]; if (t) pos.set(t.id, [r, c]); } buildBoard(); }, 150); });
  try { await document.fonts.load('900 20px Nunito'); } catch (e) { /* шрифт подгрузится позже */ }
  await drawBackground();
  const q = new URLSearchParams(location.search).get('level');
  await Promise.race([pull(), new Promise((r) => setTimeout(r, 1500))]);
  if (q) startLevel(Math.max(1, parseInt(q, 10) || 1)); else { showMap('tabHome'); if (dailyReady() && store.get('level', 1) > 2) openDaily(); }
  $('splash').classList.add('gone'); setTimeout(() => $('splash').remove(), 500);
  window.__fb2 = { get st() { return st; }, startLevel, showMap, W, doSwap, doTap, E, get busy() { return busy; }, get over() { return over; } };
})();
