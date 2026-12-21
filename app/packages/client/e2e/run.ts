// Сквозной сценарий: собранная игра из public/next через локальный статический сервер.
// Запуск: npm run e2e (после npm run build:client).
import { createServer, type Server } from 'node:http';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

// Playwright установлен глобально, а не в пакете: типов в сборке нет.
/* eslint-disable @typescript-eslint/no-explicit-any */
type Page = any;
type BrowserContext = any;
type Browser = any;
const require = createRequire(import.meta.url);
const { chromium } = require('playwright') as { chromium: { launch(): Promise<Browser> } };

const PUBLIC = fileURLToPath(new URL('../../../../public', import.meta.url));
const SHOTS = fileURLToPath(new URL('../../../reports/shots', import.meta.url));
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

interface Storm {
  screen(): string;
  busy(): boolean;
  moves(): { a: number; b: number; match: boolean; bonus: boolean }[];
  best(): { a: number; b: number } | null;
  play(a: number, b: number): Promise<void>;
  state(): { level: number; movesLeft: number; movesUsed: number; charge: number; threshold: number; status: number; hash: number; actions: number; cell: number; tight: boolean; goalsLeft: number[] } | null;
  progress(): { level: number; coins: number; lives: number; stars: Record<string, number> };
  cellPoint(cell: number): { x: number; y: number };
  idle(): Promise<unknown>;
  speed(k: number): void;
  gfx(): { fps: number; light: boolean; mode: string; density: number; particles: number };
  back(): void;
  jump(level: number, coins?: number): Promise<void>;
}
declare global {
  interface Window {
    __storm: Storm;
  }
}

function serve(): Promise<{ server: Server; url: string }> {
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      let path = decodeURIComponent((req.url ?? '/').split('?')[0]);
      if (path.endsWith('/')) path += 'index.html';
      const file = normalize(join(PUBLIC, path));
      if (!file.startsWith(PUBLIC) || !existsSync(file) || statSync(file).isDirectory()) {
        res.writeHead(404).end('not found');
        return;
      }
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(readFileSync(file));
    });
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      resolve({ server, url: 'http://127.0.0.1:' + port + '/next/' });
    });
  });
}

const errors: string[] = [];
let checks = 0;

function check(ok: boolean, what: string): void {
  checks++;
  if (!ok) throw new Error('Проверка не прошла: ' + what);
  console.log('  ✓ ' + what);
}

async function open(ctx: BrowserContext, url: string): Promise<Page> {
  const page = await ctx.newPage();
  page.on('pageerror', (e: Error) => errors.push('pageerror: ' + e.message));
  page.on('console', (m: any) => {
    if (m.type() === 'error' && !/telegram|ERR_FAILED|ERR_BLOCKED|net::/i.test(m.text())) errors.push('console: ' + m.text());
  });
  // Скрипт Telegram в песочнице недоступен: игра обязана работать и без него.
  await page.route(/telegram\.org/, (route: any) => route.abort());
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  return page;
}

async function ready(page: Page): Promise<void> {
  await page.waitForFunction(() => typeof window.__storm === 'object' && !document.getElementById('splash'), null, { timeout: 30000 });
}

async function shot(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: join(SHOTS, name + '.png') });
  console.log('  снимок ' + name + '.png');
}

const screen = (page: Page): Promise<string> => page.evaluate(() => window.__storm.screen());

async function settle(page: Page): Promise<void> {
  await page.waitForFunction(() => !window.__storm.busy(), null, { timeout: 20000 });
}

/** Играет лучшими ходами, пока не откроется окно; возвращает его имя. */
async function playOut(page: Page, limit = 80): Promise<string> {
  for (let i = 0; i < limit; i++) {
    const s = await screen(page);
    if (s !== 'field') return s;
    await page.evaluate(async () => {
      const mv = window.__storm.best();
      if (mv) await window.__storm.play(mv.a, mv.b);
    });
  }
  return screen(page);
}

async function clickButton(page: Page, text: string): Promise<void> {
  await page.locator('.window button', { hasText: text }).last().click();
}

async function waitScreen(page: Page, want: string): Promise<void> {
  await page.waitForFunction((w: string) => window.__storm.screen() === w && !window.__storm.busy(), want, { timeout: 20000 });
}

async function main(): Promise<void> {
  mkdirSync(SHOTS, { recursive: true });
  const { server, url } = await serve();
  const browser: Browser = await chromium.launch();
  try {
    // ——— 390×844: уровень 1 автоходами до победы ———
    let ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ru-RU' });
    let page: Page | null = null;
    let seed = 1;
    for (; seed <= 12; seed++) {
      await ctx.close();
      ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'ru-RU' });
      page = await open(ctx, url + '?gfx=normal&debug=1&seed=' + seed);
      if (seed === 1) {
        await page.waitForSelector('#splash-title:not(:empty)');
        await shot(page, '390-01-splash');
      }
      await ready(page);
      if (seed === 1) {
        check((await screen(page)) === 'field', 'после заставки сразу поле, без меню');
        const st = await page.evaluate(() => window.__storm.state());
        check(st !== null && st.level === 1 && st.cell === 62 && !st.tight, 'уровень 1, клетка 62 px на 390×844 (6×6)');
        await page.waitForTimeout(600);
        await shot(page, '390-02-level1-start');

        // Ход жестом: настоящие события указателя.
        const mv = await page.evaluate(() => {
          const m = window.__storm.moves().find((x) => x.match) as { a: number; b: number };
          return { a: window.__storm.cellPoint(m.a), b: window.__storm.cellPoint(m.b) };
        });
        await page.mouse.move(mv.a.x, mv.a.y);
        await page.mouse.down();
        await page.mouse.move((mv.a.x + mv.b.x) / 2, (mv.a.y + mv.b.y) / 2, { steps: 4 });
        await page.mouse.up();
        await page.waitForTimeout(350);
        await shot(page, '390-03-level1-cascade');
        await settle(page);
        check((await page.evaluate(() => window.__storm.state()?.actions)) === 1, 'ход жестом принят');

        // Ход двумя касаниями.
        const tap = await page.evaluate(() => {
          const m = window.__storm.moves().find((x) => x.match) as { a: number; b: number };
          return { a: window.__storm.cellPoint(m.a), b: window.__storm.cellPoint(m.b) };
        });
        await page.mouse.click(tap.a.x, tap.a.y);
        await page.waitForTimeout(150);
        await shot(page, '390-04-level1-selected');
        await page.mouse.click(tap.b.x, tap.b.y);
        await page.waitForTimeout(100);
        await settle(page);
        check((await page.evaluate(() => window.__storm.state()?.actions)) === 2, 'ход двумя касаниями принят');

        // До полной шкалы — и снимок разряда.
        for (let i = 0; i < 12; i++) {
          const st2 = await page.evaluate(() => window.__storm.state());
          if (!st2 || st2.status !== 0 || st2.charge >= st2.threshold) break;
          await page.evaluate(async () => {
            const m = window.__storm.best();
            if (m) await window.__storm.play(m.a, m.b);
          });
        }
        const charged = await page.evaluate(() => window.__storm.state());
        if (charged && charged.status === 0 && charged.charge >= charged.threshold) {
          await page.waitForTimeout(500);
          await shot(page, '390-05-level1-charged');
          await page.evaluate(() => {
            const m = window.__storm.moves().find((x) => x.match) as { a: number; b: number };
            void window.__storm.play(m.a, m.b);
          });
          await page.waitForTimeout(430);
          await shot(page, '390-06-level1-discharge');
          await settle(page);
          check(((await page.evaluate(() => window.__storm.state()))?.charge ?? 1) < (charged.threshold as number), 'при полной шкале ход ушёл разрядом, шкала сброшена');
        }
      }
      await page.evaluate(() => window.__storm.speed(5));
      const end = await playOut(page);
      if (end === 'window:win') break;
      console.log('  зерно ' + seed + ': уровень 1 не пройден (' + end + '), пробую следующее');
    }
    if (!page) throw new Error('нет страницы');
    check((await screen(page)) === 'window:win', 'уровень 1 пройден автоходами, открыто окно победы (зерно ' + seed + ')');
    await page.evaluate(() => window.__storm.speed(1));
    await page.waitForTimeout(1800);
    await shot(page, '390-07-win');
    const p1 = await page.evaluate(() => window.__storm.progress());
    check(p1.level === 2 && p1.coins >= 20 && p1.stars['1'] >= 1, 'прогресс: уровень 2, монеты ' + p1.coins + ', искры ' + p1.stars['1']);

    // ——— Уровень 2: перезагрузка посреди уровня ———
    await clickButton(page, 'Дальше');
    await page.waitForFunction(() => window.__storm.screen() === 'field' && window.__storm.state()?.level === 2, null, { timeout: 20000 });
    check((await page.evaluate(() => window.__storm.state()?.level)) === 2, '«Дальше» ведёт на уровень 2 без меню');
    for (let i = 0; i < 3; i++) {
      await page.evaluate(async () => {
        const m = window.__storm.best();
        if (m) await window.__storm.play(m.a, m.b);
      });
    }
    await page.waitForTimeout(400);
    const before = await page.evaluate(async () => {
      await window.__storm.idle();
      return window.__storm.state();
    });
    check(before !== null && before.status === 0 && before.actions === 3, 'на уровне 2 сделано 3 хода, осталось ' + before?.movesLeft);
    await shot(page, '390-08-level2-before-reload');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await ready(page);
    const after = await page.evaluate(() => window.__storm.state());
    check((await screen(page)) === 'field' && after !== null && after.level === 2, 'после перезагрузки снова поле уровня 2');
    check(after?.hash === before?.hash, 'поле то же: отпечаток состояния ' + after?.hash);
    check(after?.movesLeft === before?.movesLeft && after?.actions === 3 && after?.charge === before?.charge, 'ход, заряд и журнал сохранились');
    await page.waitForTimeout(500);
    await shot(page, '390-09-level2-after-reload');

    // Пауза и настройки.
    await page.locator('.bottom .icon-btn').click();
    await waitScreen(page, 'window:pause');
    await page.waitForTimeout(400);
    await shot(page, '390-10-pause');
    await page.locator('.window .corner .icon-btn').click();
    await waitScreen(page, 'window:settings');
    await page.waitForTimeout(400);
    await shot(page, '390-11-settings');
    await page.locator('.seg button', { hasText: 'English' }).click();
    await page.waitForTimeout(600);
    check((await page.locator('.window h2').last().textContent()) === 'Settings', 'язык переключается в настройках');
    await shot(page, '390-12-settings-en');
    await page.locator('.seg button', { hasText: 'Русский' }).click();
    await page.waitForTimeout(600);
    await clickButton(page, 'Закрыть');
    await waitScreen(page, 'window:pause');
    await clickButton(page, 'Выйти');
    await waitScreen(page, 'window:quit');
    await page.waitForTimeout(400);
    await shot(page, '390-13-quit-confirm');
    await page.evaluate(() => window.__storm.back());
    await waitScreen(page, 'window:pause');
    await page.evaluate(() => window.__storm.back());
    await waitScreen(page, 'field');
    check(true, '«Назад» в подтверждении возвращает в паузу, в паузе — продолжает игру');

    // Доиграть уровни 2 и 3 — главный экран впервые после уровня 3.
    await page.evaluate(() => window.__storm.speed(5));
    for (const level of [2, 3]) {
      const end = await playOut(page);
      if (end === 'window:lose') {
        await page.waitForTimeout(300);
        await clickButton(page, 'Ещё');
        await page.waitForFunction(() => window.__storm.screen() === 'field' && window.__storm.state()?.status === 0, null, { timeout: 20000 });
        const again = await playOut(page);
        check(again === 'window:win', 'уровень ' + level + ' пройден после бесплатных «+5 ходов»');
      } else check(end === 'window:win', 'уровень ' + level + ' пройден');
      await page.waitForTimeout(500);
      await clickButton(page, 'Дальше');
      await page.waitForFunction(() => window.__storm.screen() !== 'window:win', null, { timeout: 10000 });
      if (level === 2) await page.waitForFunction(() => window.__storm.screen() === 'field' && window.__storm.state()?.level === 3, null, { timeout: 20000 });
    }
    await waitScreen(page, 'home');
    await page.evaluate(() => window.__storm.speed(1));
    await page.waitForTimeout(700);
    check(true, 'после уровня 3 показан главный экран');
    await shot(page, '390-14-home');

    // Уровень 12: выбор вида разряда.
    await page.evaluate(() => window.__storm.jump(12, 200));
    await page.locator('#home .btn.primary').click();
    await waitScreen(page, 'window:pick');
    await page.waitForTimeout(700);
    check((await page.locator('.card .pick').count()) === 1, 'на карточке вида разряда — метка «Советую»');
    await shot(page, '390-15-pick-discharge');
    await clickButton(page, 'Играть');
    await page.waitForFunction(() => window.__storm.screen() === 'field' && window.__storm.state()?.level === 12, null, { timeout: 20000 });
    await page.waitForTimeout(600);
    await shot(page, '390-16-level12');

    // «Страховка»: вернуть ход за 150 монет.
    const coinsBefore = (await page.evaluate(() => window.__storm.progress())).coins;
    await page.evaluate(async () => {
      const m = window.__storm.best();
      if (m) await window.__storm.play(m.a, m.b);
    });
    await page.waitForSelector('.undo-box .btn');
    await page.waitForTimeout(300);
    await shot(page, '390-16b-undo-button');
    await page.locator('.undo-box .btn').click();
    await page.waitForFunction(() => window.__storm.state()?.movesUsed === 0 && !window.__storm.busy(), null, { timeout: 10000 });
    const coinsAfter = (await page.evaluate(() => window.__storm.progress())).coins;
    check(coinsBefore - coinsAfter === 150, '«Страховка» вернула ход и списала 150 монет');
    check((await page.locator('.undo-box .btn').count()) === 0, 'вторая «Страховка» за уровень не предлагается');

    // Уровень 20 (8×8, четыре цели) и окно проигрыша.
    await page.evaluate(() => window.__storm.jump(20, 0));
    await page.locator('#home .btn.primary').click();
    await waitScreen(page, 'window:pick');
    await clickButton(page, 'Играть');
    await page.waitForFunction(() => window.__storm.screen() === 'field' && window.__storm.state()?.level === 20, null, { timeout: 20000 });
    const l20 = await page.evaluate(() => window.__storm.state());
    check(l20 !== null && l20.level === 20 && l20.cell >= 46, 'уровень 20: клетка ' + l20?.cell + ' px');
    await page.waitForTimeout(600);
    await shot(page, '390-17-level20');
    await page.evaluate(() => window.__storm.speed(6));
    // Худшие ходы: первый попавшийся — до проигрыша.
    for (let i = 0; i < 60 && (await screen(page)) === 'field'; i++) {
      await page.evaluate(async () => {
        const all = window.__storm.moves();
        const m = all.find((x) => x.match && !x.bonus) ?? all[0];
        if (m) await window.__storm.play(m.a, m.b);
      });
    }
    await page.evaluate(() => window.__storm.speed(1));
    if ((await screen(page)) === 'window:lose') {
      await page.waitForTimeout(600);
      await shot(page, '390-18-lose');
      check((await page.locator('.window .btn.primary').count()) === 1, 'в окне проигрыша одна главная кнопка');
      await clickButton(page, 'Ещё');
      await page.waitForFunction(() => window.__storm.screen() === 'field' && window.__storm.state()?.movesLeft === 5, null, { timeout: 20000 });
      check((await page.evaluate(() => window.__storm.state()?.movesLeft)) === 5, 'бесплатные «+5 ходов» добавили 5 ходов');
    } else console.log('  (уровень 20 случайно пройден — окно проигрыша не снято)');
    const gfx = await page.evaluate(() => window.__storm.gfx());
    console.log('  графика: ' + JSON.stringify(gfx));
    await ctx.close();

    // ——— 320×568: тесный режим ———
    ctx = await browser.newContext({ viewport: { width: 320, height: 568 }, locale: 'ru-RU' });
    page = await open(ctx, url + '?gfx=normal&debug=1&seed=' + seed);
    await ready(page);
    const small = await page.evaluate(() => window.__storm.state());
    check(small !== null && small.tight && small.cell === 47, 'на 320×568 тесный режим, клетка 47 px (6×6, половина высоты)');
    await page.waitForTimeout(600);
    await shot(page, '320-01-level1');
    await page.evaluate(() => window.__storm.speed(5));
    const end = await playOut(page);
    await page.evaluate(() => window.__storm.speed(1));
    await page.waitForTimeout(1600);
    await shot(page, '320-02-' + end.replace('window:', ''));
    await page.evaluate(() => window.__storm.jump(20, 0));
    await page.waitForTimeout(600);
    await shot(page, '320-03-home');
    await page.locator('#home .btn.primary').click();
    await waitScreen(page, 'window:pick');
    await page.waitForTimeout(600);
    await shot(page, '320-04-pick-discharge');
    await clickButton(page, 'Играть');
    await page.waitForFunction(() => window.__storm.screen() === 'field' && window.__storm.state()?.level === 20, null, { timeout: 20000 });
    const small20 = await page.evaluate(() => window.__storm.state());
    check(small20 !== null && small20.level === 20 && small20.cell >= 31, 'на 320×568 уровень 20: клетка ' + small20?.cell + ' px (не меньше 31)');
    await page.waitForTimeout(600);
    await shot(page, '320-05-level20');
    await page.locator('.bottom .icon-btn').click();
    await waitScreen(page, 'window:pause');
    await page.locator('.window .corner .icon-btn').click();
    await waitScreen(page, 'window:settings');
    await page.waitForTimeout(500);
    await shot(page, '320-06-settings');
    const overflow = await page.evaluate(() => {
      const bad: string[] = [];
      for (const e of Array.from(document.querySelectorAll('.window, .window .btn, .hud-top, .bottom'))) {
        const r = e.getBoundingClientRect();
        if (r.left < -0.5 || r.right > window.innerWidth + 0.5 || r.top < -0.5 || r.bottom > window.innerHeight + 0.5) bad.push(e.className);
      }
      return bad;
    });
    check(overflow.length === 0, 'на 320×568 ни одно окно и панель не выходят за экран ' + overflow.join(','));
    await ctx.close();

    // ——— «Меньше движения» по системной настройке ———
    ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US', reducedMotion: 'reduce' });
    page = await open(ctx, url + '?debug=1&seed=' + seed);
    await ready(page);
    const reduced = await page.evaluate(() => window.__storm.gfx());
    check(reduced.mode === 'reduced', 'системная настройка «меньше движения» учтена');
    check((await page.locator('.moves .cap').textContent()) === 'Moves', 'язык не из списка ru/be/kk → английский');
    await page.evaluate(async () => {
      for (let i = 0; i < 4; i++) {
        const m = window.__storm.best();
        if (m) await window.__storm.play(m.a, m.b);
      }
    });
    await page.waitForTimeout(300);
    await shot(page, '390-19-reduced-motion-en');
    await ctx.close();

    check(errors.length === 0, 'ошибок страницы нет' + (errors.length ? ': ' + errors.join(' | ') : ''));
    console.log('\nСквозной сценарий пройден: проверок ' + checks + ', снимки — ' + SHOTS);
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((e) => {
  console.error(e);
  if (errors.length) console.error(errors.join('\n'));
  process.exit(1);
});
