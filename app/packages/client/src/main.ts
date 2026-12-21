// Оболочка: заставка, Telegram, хранилище, прогресс. Поле и экраны грузятся следующими частями.
import './styles.css';
import { ENGINE_VERSION } from '@storm/engine';
import { pickLang, translate, type Lang } from '@storm/shared';
import { normalizeProgress, PROGRESS_SCHEMA, type Progress } from './core/progress';
import { loadPart } from './core/retry';
import { SlotStore } from './core/save';
import { createStorage } from './ports/storage';
import { Telegram } from './ports/telegram';

const SPLASH_MS = 1200;
async function boot(): Promise<void> {
  const started = performance.now();
  const title = document.getElementById('splash-title') as HTMLElement;
  const sub = document.getElementById('splash-sub') as HTMLElement;
  const paint = (lang: Lang): void => {
    document.documentElement.lang = lang;
    document.title = translate(lang, 'title.game');
    title.textContent = translate(lang, 'title.game');
    sub.textContent = translate(lang, 'title.tagline');
  };
  paint(pickLang(navigator.language));

  await (window as unknown as { __tg?: Promise<void> }).__tg;
  const tg = new Telegram();
  tg.expand();
  tg.ready();

  let storageBroken = false;
  let onStorageBroken: () => void = () => (storageBroken = true);
  const kv = createStorage(() => onStorageBroken());
  const progressStore = new SlotStore<Progress>(kv, 'progress', { schema: PROGRESS_SCHEMA, engine: ENGINE_VERSION, strictEngine: false });
  const now = Date.now();
  const loaded = await progressStore.load().catch(() => null);
  const progress = normalizeProgress(loaded ? loaded.data : null, now);
  const lang = progress.settings.lang ?? pickLang(tg.languageCode() ?? navigator.language);
  paint(lang);

  try {
    const [{ startApp }] = await Promise.all([
      loadPart(() => import('./app')),
      document.fonts ? Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1500))]) : Promise.resolve(),
    ]);
    await startApp({
      tg,
      kv,
      progress,
      progressStore,
      lang,
      storageBroken: () => storageBroken,
      onStorageBroken: (fn) => (onStorageBroken = fn),
      splashDone: async () => {
        const left = SPLASH_MS - (performance.now() - started);
        if (left > 0) await new Promise((r) => setTimeout(r, left));
        const splash = document.getElementById('splash');
        splash?.classList.add('out');
        setTimeout(() => splash?.remove(), 300);
      },
    });
  } catch (e) {
    // Графика или часть игры не запустились: экран «Не получилось запустить игру» с кнопкой «Повторить».
    console.error(e);
    let splash = document.getElementById('splash');
    if (!splash) {
      splash = document.createElement('div');
      splash.id = 'splash';
      splash.className = 'layer';
      document.getElementById('app')?.append(splash);
    }
    splash.classList.remove('out');
    const h = document.createElement('h1');
    h.className = 'display';
    h.textContent = translate(lang, 'err.webgl');
    const again = document.createElement('button');
    again.type = 'button';
    again.className = 'btn second';
    again.textContent = translate(lang, 'btn.try_again');
    again.addEventListener('click', () => location.reload());
    splash.replaceChildren(h, again);
  }
}

void boot();
