// Игра: связывает движок, отрисовку, интерфейс, сохранение и Telegram.
// Поле общается с интерфейсом через узкий порт: к полю — ход и пауза, от поля — события очереди.
import { gsap } from 'gsap';
import {
  createLevel,
  deserializeState,
  ENGINE_VERSION,
  EXTRA_MOVES,
  hashState,
  legalMoves,
  newJournal,
  serializeState,
  step,
  stepQuiet,
  STATUS_LOST,
  STATUS_PLAYING,
  STATUS_WON,
  type Action,
  type DischargeKind,
  type GameState,
  type Journal,
  type Move,
} from '@storm/engine';
import { getLevel, helpFor, LEVELS, type Lang, type LevelFile } from '@storm/shared';
import { Gesture, type GestureOut } from './core/gesture';
import { blocker, fieldLayout, type FieldLayout, type Viewport } from './core/layout';
import { dischargeZone, isChipCode, modelFromState, type BoardModel } from './core/model';
import {
  applyWin,
  countLoss,
  lossesInRow,
  undoPrice,
  DISCHARGE_CHOICE_LEVEL,
  HOME_AFTER_LEVEL,
  LEVEL_SCHEMA,
  livesAt,
  loseOffer,
  MAX_LIVES,
  spendLife,
  totalSparks,
  withLives,
  type Progress,
  type Settings,
} from './core/progress';
import { SlotStore, type KV } from './core/save';
import type { MotionMode } from './core/shake';
import { buildPlan, type HudEvent, type Plan, type PlanResult } from './core/timeline';
import { Voice } from './core/voice';
import type { Sfx, SfxName } from './ports/audio';
import type { Haptic, Telegram } from './ports/telegram';
import { assetUrl, preload } from './view/assets';
import { BoardView } from './view/board';
import { Fx } from './view/fx';
import { Stage } from './view/stage';
import { el, img, installSprites, setLang, setPressHandler, t } from './ui/dom';
import { Hud } from './ui/hud';
import { openError, openLose, openPause, openQuitConfirm, openWin, Windows } from './ui/windows';
import { loadPart } from './core/retry';
import type { AssetName } from './view/assets';
import type { Home } from './ui/screens';

export interface Boot {
  tg: Telegram;
  kv: KV;
  progress: Progress;
  progressStore: SlotStore<Progress>;
  lang: Lang;
  storageBroken(): boolean;
  onStorageBroken(fn: () => void): void;
  splashDone(): Promise<void>;
}

/** Что пишется на каждом ходе: уровень продолжается с того же хода после перезагрузки. */
interface LevelSave {
  levelId: number;
  seed: number;
  state: string;
  journal: Journal;
  said: string[];
}

interface Session {
  def: LevelFile;
  state: GameState;
  model: BoardModel;
  journal: Journal;
  seed: number;
  voice: Voice;
  said: string[];
  /** Сорвавшиеся жесты подряд. */
  fails: number;
  lastInput: number;
  handShown: boolean;
  lowSaid: boolean;
}

const VERSION = '0.1.0';
const IDLE_HINT_MS = 5000;
const SLEEPY_MS = 15000;
const CHARGE_ALMOST = 0.8;
const SETTLE_MS = 1000;
const SCREEN_SWAP_S = 0.28;
const CHAPTER_LEVELS = 25;
const CHAPTERS = 6;
const CRASH_WINDOW_MS = 30000;
const CRASH_LIMIT = 3;

/** Глава по номеру уровня: 25 уровней на главу, у каждой своё небо. */
function chapterOf(level: number): number {
  return Math.min(CHAPTERS, Math.max(1, Math.ceil(level / CHAPTER_LEVELS)));
}
const FIELD_ASSETS = [
  'token_strawberry', 'token_orange', 'token_banana', 'token_pear', 'token_blueberry', 'token_grape',
  'bonus_rocket', 'bonus_bomb', 'bonus_rainbow', 'ui_plate', 'ice', 'crate', 'chain', 'acorn',
  'ui_frame', 'p_spark', 'p_wedge', 'p_drop', 'p_ring', 'p_flash', 'crate_2', 'ice_2',
] as const;

class Game {
  private tg: Telegram;
  private progress: Progress;
  private progressStore: SlotStore<Progress>;
  private levelStore: SlotStore<LevelSave>;
  private lang: Lang;
  private stage = new Stage();
  private fx!: Fx;
  private board!: BoardView;
  private hud: Hud;
  private windows: Windows;
  private sfx: Sfx | null = null;
  private home: Home | null = null;
  private screens: typeof import('./ui/screens') | null = null;
  private session: Session | null = null;
  private gesture: Gesture | null = null;
  private screen: 'boot' | 'home' | 'field' = 'boot';
  private vp: Viewport = { w: 1, h: 1, safeTop: 0, safeBottom: 0 };
  private l: FieldLayout | null = null;
  private tight = false;
  private saving: Promise<unknown> = Promise.resolve();
  private pendingPause = false;
  private pendingLayout = false;
  private blocked = false;
  private hidden = false;
  private seedParam: number | null = null;
  private sky = el('div', 'layer');
  private fieldRoot = el('div', 'layer');
  private canvasHost = el('div', 'layer');
  private windowRoot = el('div', 'layer');
  private blockerEl = el('div', 'layer hidden');
  private app = document.getElementById('app') as HTMLElement;
  private probe = el('div');
  private keepUntil = 0;

  constructor(private boot: Boot) {
    this.tg = boot.tg;
    this.progress = boot.progress;
    this.progressStore = boot.progressStore;
    this.lang = boot.lang;
    this.levelStore = new SlotStore<LevelSave>(boot.kv, 'level', { schema: LEVEL_SCHEMA, engine: ENGINE_VERSION, strictEngine: true });
    setLang(this.lang);
    installSprites();
    setPressHandler(() => {
      this.sound('button');
      this.haptic('light');
    });
    this.hud = new Hud(() => this.requestPause(), () => this.undo());
    this.windows = new Windows(this.windowRoot, (open) => this.onWindows(open));
    this.probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)';
    this.app.append(this.probe);
    this.sky.id = 'sky';
    this.canvasHost.id = 'canvas-host';
    this.blockerEl.id = 'blocker';
    this.windowRoot.style.pointerEvents = 'none';
    this.fieldRoot.append(this.hud.root);
    this.fieldRoot.classList.add('hidden');
    this.sky.classList.add('hidden');
    this.canvasHost.classList.add('hidden');
    this.hud.overlay.classList.add('hidden');
    const splash = document.getElementById('splash');
    for (const node of [this.sky, this.fieldRoot, this.canvasHost, this.hud.overlay, this.windowRoot, this.blockerEl]) this.app.insertBefore(node, splash);
    const seed = new URLSearchParams(location.search).get('seed');
    if (seed !== null && /^\d{1,9}$/.test(seed)) this.seedParam = Number(seed);
  }

  // ——— Запуск ———

  async start(): Promise<void> {
    await this.stage.init(this.canvasHost);
    if (new URLSearchParams(location.search).get('gfx') === 'normal') this.stage.pinned = true;
    this.fx = new Fx(this.stage.glow, this.stage.parts, (this.stage.glowAtlas as NonNullable<Stage['glowAtlas']>).textures);
    this.board = new BoardView(this.stage, this.fx, {
      sfx: (name) => this.sound(name),
      note: (stepNo) => this.sfx?.clear(stepNo),
      haptic: (kind) => this.haptic(kind),
      hud: (ev) => this.onHud(ev),
      label: (stepNo, x, y) => this.onLabel(stepNo, x, y),
      cascade: (stepNo) => {
        this.hud.cheer(stepNo >= 3);
        // Изумление — на каскаде ×3 и выше.
        if (stepNo >= 3) this.hud.surprise();
      },
      discharge: () => this.say('voice.discharge'),
      shuffle: (free) => {
        if (free) this.say('voice.no_moves_shuffle');
      },
      gauge: () => this.hud.gaugePoint(),
    });
    this.stage.onGfx = () => this.applyMotion();
    this.bind();
    this.guard();
    this.measure();
    this.applyMotion();
    this.boot.onStorageBroken(() => this.hud.toast(t('err.storage')));

    this.tg.disableVerticalSwipes();
    this.tg.lockOrientation();
    this.tg.onViewport(() => this.onResize());
    this.tg.onActive((active) => this.onVisibility(!active));

    const saved = await this.levelStore.load().catch(() => null);
    await preload([...FIELD_ASSETS, ('bg_sky' + chapterOf(saved ? saved.data.levelId : this.progress.level)) as AssetName]);
    const resumed = saved ? await this.resume(saved.data) : false;
    if (!resumed) {
      if (this.progress.level <= HOME_AFTER_LEVEL && !this.progress.homeSeen) await this.startLevel(this.progress.level);
      else await this.showHome();
    }
    await this.boot.splashDone();
    if (this.boot.storageBroken()) this.hud.toast(t('err.storage'));
    if (this.screen === 'field') this.greet();
    this.debug();
  }

  private bind(): void {
    const unlock = (): void => {
      if (this.sfx) {
        this.sfx.unlock();
        return;
      }
      // Звук — отдельная часть: грузится и запускается по первому касанию.
      void import('./ports/audio').then((m) => {
        this.sfx = new m.Sfx();
        this.sfx.enabled = this.progress.settings.sound;
        this.sfx.unlock();
      });
    };
    window.addEventListener('pointerdown', unlock, { capture: true });
    const point = (e: PointerEvent, kind: 'down' | 'move' | 'up'): void => {
      const g = this.gesture;
      if (!g || !this.canInput()) return;
      const now = performance.now();
      const out = kind === 'down' ? g.down(e.clientX, e.clientY, now) : kind === 'move' ? g.move(e.clientX, e.clientY, now) : g.up(e.clientX, e.clientY, now);
      if (kind !== 'move' && this.session) this.session.lastInput = now;
      this.onGesture(out);
    };
    this.fieldRoot.addEventListener('pointerdown', (e) => point(e, 'down'));
    window.addEventListener('pointermove', (e) => point(e, 'move'));
    window.addEventListener('pointerup', (e) => point(e, 'up'));
    window.addEventListener('pointercancel', () => this.gesture && this.onGesture(this.gesture.cancel()));
    window.addEventListener('resize', () => this.onResize());
    document.addEventListener('visibilitychange', () => this.onVisibility(document.hidden));
    window.addEventListener('pagehide', () => this.onVisibility(true));
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.back();
    });
    window.matchMedia('(prefers-reduced-motion: reduce)').addEventListener?.('change', () => this.applyMotion());
    window.setInterval(() => this.tick(), 250);
  }

  // ——— Ошибки (ТЗ 8.1) ———

  private crashes = 0;
  private lastCrash = 0;
  private recovering = false;

  /** Общий перехватчик ошибок и необработанных обещаний; восстановление после потери контекста WebGL. */
  private guard(): void {
    window.addEventListener('error', (e) => {
      // Ошибки чужих скриптов приходят без подробностей — они не наши.
      if (!e.error && /^Script error/i.test(e.message)) return;
      this.onCrash(e.error ?? e.message);
    });
    window.addEventListener('unhandledrejection', (e) => this.onCrash(e.reason));
    const canvas = this.stage.app.canvas;
    canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
    canvas.addEventListener('webglcontextrestored', () => {
      // Текстуры PixiJS загружает заново сам; атлас поля и подложку собираем под контекст ещё раз.
      this.stage.invalidate();
      if (this.screen === 'field' && this.session && !this.board.busy) void this.relayout();
      else this.pendingLayout = true;
    });
  }

  private onCrash(reason: unknown): void {
    console.error(reason);
    if (this.recovering || this.screen === 'boot') return;
    const now = performance.now();
    this.crashes = now - this.lastCrash > CRASH_WINDOW_MS ? 1 : this.crashes + 1;
    this.lastCrash = now;
    this.recovering = true;
    void this.recover()
      .catch((e) => console.error(e))
      .finally(() => (this.recovering = false));
  }

  /** Упало поле — мягкий перезапуск с сохранённого хода; три падения подряд — предложение сбросить кэш. */
  private async recover(): Promise<void> {
    for (const tween of gsap.globalTimeline.getChildren(false, true, true)) tween.kill();
    gsap.globalTimeline.resume();
    this.fx.frozen = false;
    this.board.busy = false;
    this.pendingPause = false;
    this.windows.reset();
    await this.saving;
    if (this.crashes >= CRASH_LIMIT) {
      await new Promise<void>((resolve) => {
        const again = (): void => void win.close().then(resolve);
        const win = openError(
          this.windows,
          [
            { key: 'btn.try_again', primary: true, run: again },
            { key: 'btn.reset_cache', primary: false, run: () => void this.resetCache() },
          ],
          again,
        );
      });
      this.crashes = 0;
    }
    if (this.screen !== 'field') {
      await this.showHome();
      return;
    }
    const saved = await this.levelStore.load().catch(() => null);
    if (saved && (await this.resume(saved.data))) return;
    if (this.homeOpen()) await this.showHome();
    else await this.startLevel(Math.min(this.progress.level, LEVELS.length));
  }

  /** Сброс кэша: кэши браузера и сервис-воркеры; сохранение не трогается. */
  private async resetCache(): Promise<void> {
    try {
      if ('caches' in window) for (const key of await caches.keys()) await caches.delete(key);
      const regs = (await navigator.serviceWorker?.getRegistrations?.()) ?? [];
      for (const r of regs) await r.unregister();
    } catch {
      /* кэша нет */
    }
    location.reload();
  }

  // ——— Вёрстка, режимы, жизнь страницы ———

  private measure(): void {
    const v = this.tg.viewport();
    // Запасной путь для безопасных отступов — env(safe-area-inset-*), прочитанные через пробный элемент.
    const css = getComputedStyle(this.probe);
    const cssTop = parseFloat(css.paddingTop) || 0;
    const cssBottom = parseFloat(css.paddingBottom) || 0;
    this.vp = { w: window.innerWidth, h: v.height, safeTop: Math.max(v.safeTop, cssTop), safeBottom: Math.max(v.safeBottom, cssBottom) };
    this.stage.resize(this.vp.w, window.innerHeight);
    const b = blocker(this.vp.w, this.vp.h);
    this.blocked = b !== null;
    this.blockerEl.classList.toggle('hidden', !this.blocked);
    if (b) this.blockerEl.replaceChildren(img('rumble_sleepy'), el('h1', 'display', t(b === 'rotate' ? 'err.rotate' : 'err.small')));
    this.syncTicker();
  }

  private onResize(): void {
    this.measure();
    if (this.screen !== 'field' || !this.session) return;
    if (this.board.busy) this.pendingLayout = true;
    else void this.relayout();
  }

  private async relayout(): Promise<void> {
    const s = this.session;
    if (!s) return;
    this.pendingLayout = false;
    const l = fieldLayout(this.vp, s.model.w, s.model.h, this.tight);
    this.tight = l.tight;
    this.l = l;
    await this.stage.layout(l, { cols: s.model.w, rows: s.model.h, mask: s.model.mask });
    this.board.relayout(l);
    this.hud.layout(l);
    this.gesture = new Gesture({ x: l.board.x, y: l.board.y, cell: l.cell, cols: s.model.w, rows: s.model.h, mask: s.model.mask });
  }

  private reduced(): boolean {
    return this.progress.settings.reduceMotion ?? window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  private mode(): MotionMode {
    return this.reduced() ? 'reduced' : this.stage.gfx.light ? 'light' : 'normal';
  }

  /** «Меньше движения» (настройка или система) и автоматическая «лёгкая графика» (ТЗ 7.7, 8.6). */
  private applyMotion(): void {
    const mode = this.mode();
    this.board.mode = mode;
    this.fx.setMode(mode);
    const still = mode === 'reduced';
    this.hud.still = still;
    this.windows.still = still;
    document.body.classList.toggle('still', still);
    if (this.stage.gfx.light) {
      this.stage.resize(this.vp.w, window.innerHeight);
      if (this.screen === 'field' && !this.board.busy) void this.relayout();
      else this.pendingLayout = true;
    }
    if (this.session) this.updateHot();
  }

  /** Пока открыто окно, стоит плашка или игра свёрнута, поле не перерисовывается (ТЗ 8.6). */
  private syncTicker(): void {
    const settling = performance.now() < this.keepUntil;
    const run = this.screen === 'field' && !this.hidden && !this.blocked && (this.windows.count === 0 || this.board.busy || settling);
    if (run && !this.stage.app.ticker.started) {
      this.stage.markResume();
      this.stage.app.ticker.start();
    } else if (!run) this.stage.app.ticker.stop();
  }

  private onVisibility(hidden: boolean): void {
    this.hidden = hidden;
    this.sfx?.suspend(hidden);
    if (hidden && this.session) this.saveLevel();
    if (hidden) void this.saveProgress();
    this.syncTicker();
  }

  private onWindows(open: number): void {
    this.windowRoot.style.pointerEvents = open > 0 ? 'auto' : 'none';
    // Пока открыто окно, Громыч поля скрыт (в окне свой), а главная кнопка главной спрятана: лаймовая кнопка на экране одна.
    this.hud.setRumbleVisible(open === 0);
    this.home?.root.classList.toggle('modal', open > 0);
    if (open > 0) {
      this.hud.hideHand();
      // Частицы салюта и приземления доигрывают; затем поле под окном не перерисовывается.
      this.keepUntil = performance.now() + SETTLE_MS;
      window.setTimeout(() => this.syncTicker(), SETTLE_MS + 50);
    }
    this.syncBack();
    this.syncTicker();
  }

  /** Кнопка «Назад»: на главной скрыта; на поле и в окнах показана. */
  private syncBack(): void {
    const visible = this.screen === 'field' || this.windows.count > 0;
    this.tg.back(visible, () => this.back());
  }

  /** «Назад»: окно — по своему правилу; на поле — пауза; на главной — ничего (ТЗ 6.5). */
  back(): void {
    const top = this.windows.top();
    if (top) top.onBack();
    else if (this.screen === 'field') this.requestPause();
  }

  private sound(name: SfxName): void {
    this.sfx?.play(name);
  }

  private haptic(kind: Haptic): void {
    if (this.progress.settings.haptics) this.tg.haptic(kind);
  }

  private say(key: string, params?: Record<string, number>): void {
    const s = this.session;
    if (!s || !s.voice.say(key)) return;
    this.hud.say(t(key, params));
  }

  private tick(): void {
    const now = performance.now();
    const s = this.session;
    if (this.screen === 'home' && this.home) {
      const l = livesAt(this.progress, Date.now());
      this.home.tick(l.lives, MAX_LIVES, l.nextIn);
      return;
    }
    if (!s || this.screen !== 'field' || !this.gesture) return;
    if (!this.canInput()) return;
    // Режим графики меняется только в покое поля, между ходами.
    this.stage.applyPendingGfx();
    this.onGesture(this.gesture.tick(now));
    const idle = now - s.lastInput;
    // На уровне 1 рука показывает ход, если игрок не двигается 5 с.
    if (s.def.id === 1 && idle >= IDLE_HINT_MS && !s.handShown && this.gesture.selected < 0) this.hintMove(false);
    if (idle >= SLEEPY_MS) this.hud.setMood('sleepy');
  }

  // ——— Сохранение ———

  private queue(work: () => Promise<unknown>): void {
    this.saving = this.saving.then(work).catch(() => undefined);
  }

  private saveProgress(): Promise<unknown> {
    const data = this.progress;
    this.queue(() => this.progressStore.save(data, Date.now()));
    return this.saving;
  }

  private saveLevel(): void {
    const s = this.session;
    if (!s) return;
    const data: LevelSave = { levelId: s.def.id, seed: s.seed, state: serializeState(s.state), journal: s.journal, said: s.said };
    this.queue(() => this.levelStore.save(data, Date.now()));
  }

  private clearLevel(): void {
    this.queue(() => this.levelStore.clear());
  }

  // ——— Уровень ———

  private newSeed(levelId: number): number {
    if (this.seedParam !== null) return this.seedParam + levelId;
    const box = new Uint32Array(1);
    crypto.getRandomValues(box);
    return box[0] & 0x7fffffff;
  }

  /** Вход на уровень: с 12-го — сначала выбор вида разряда. */
  private async beginLevel(levelId: number): Promise<void> {
    this.progress = withLives(this.progress, Date.now());
    if (this.progress.lives <= 0) {
      await this.showHome();
      return;
    }
    const def = getLevel(levelId);
    if (levelId >= DISCHARGE_CHOICE_LEVEL && def.dischargeKinds.length > 1) {
      const screens = await this.loadScreens();
      const last = this.progress.lastDischarge;
      const win = screens.openPick(this.windows, {
        kinds: def.dischargeKinds,
        recommended: def.recommendedDischarge,
        selected: last && def.dischargeKinds.includes(last) ? last : def.recommendedDischarge,
        onStart: (kind) => {
          this.progress = { ...this.progress, lastDischarge: kind };
          void win.close().then(() => this.startLevel(levelId, kind));
        },
        // «Назад» закрывает окно и возвращает на главную; попытка не начата, жизнь цела.
        onBack: () => void win.close().then(() => this.showHome()),
      });
      return;
    }
    await this.startLevel(levelId);
  }

  private async startLevel(levelId: number, kind?: DischargeKind): Promise<void> {
    const def = getLevel(levelId);
    this.progress = { ...this.progress, attempt: this.progress.attempt + 1 };
    // Защита от «стены»: после серии проигрышей — бесплатные ходы (бустер защиты не выдаётся: бустеров в этой сборке нет).
    const helpMoves = helpFor(levelId, lossesInRow(this.progress, levelId)).moves;
    let seed = this.newSeed(levelId);
    let state: GameState | null = null;
    // createLevel бросает ошибку на поле без двух ходов — берём следующее зерно.
    for (let i = 0; i < 8 && !state; i++) {
      try {
        state = createLevel(def, seed, { dischargeKind: kind ?? def.dischargeKinds[0], helpMoves });
      } catch {
        seed = (seed + 1) & 0x7fffffff;
      }
    }
    if (!state) {
      await this.showHome();
      return;
    }
    void this.saveProgress();
    await this.enterField(def, state, newJournal(state, this.progress.attempt), seed, []);
    this.saveLevel();
    if (this.screen === 'field' && !document.getElementById('splash')) this.greet();
  }

  /** Холодный старт с сохранённого хода. false — сохранение не подошло, уровень начнётся заново без потери жизни. */
  private async resume(save: LevelSave): Promise<boolean> {
    try {
      const def = getLevel(save.levelId);
      const state = deserializeState(save.state);
      if (state.level.def.id !== def.id || state.level.def.version !== def.version) return false;
      if (state.status === STATUS_WON) {
        // Победа уже записана в прогресс: остаётся убрать уровень.
        this.clearLevel();
        return false;
      }
      await this.enterField(def, state, save.journal, save.seed, Array.isArray(save.said) ? save.said : []);
      if (state.status === STATUS_LOST) {
        this.showLose({ t: 'lose', reason: state.loseReason === 1 ? 'noMoves' : 'deadBoard', canExtend: state.loseReason === 1 && state.extraMovesUsed < 4 });
      }
      return true;
    } catch {
      this.clearLevel();
      return false;
    }
  }

  private async enterField(def: LevelFile, state: GameState, journal: Journal, seed: number, said: string[]): Promise<void> {
    const model = modelFromState(state);
    this.session = {
      def,
      state,
      model,
      journal,
      seed,
      said,
      voice: new Voice(def.id, said, () => this.progress.settings.voice),
      fails: 0,
      lastInput: performance.now(),
      handShown: false,
      lowSaid: said.includes('voice.moves_low'),
    };
    this.screen = 'field';
    const chapter = chapterOf(def.id);
    this.sky.style.backgroundImage = 'url("' + assetUrl(('bg_sky' + chapter) as AssetName) + '")';
    this.swapScreen(this.fieldNodes(), this.home ? [this.home.root] : []);
    this.stage.resetGfx();
    this.stage.setSky(chapter);
    this.measure();
    const l = fieldLayout(this.vp, model.w, model.h, this.tight);
    this.tight = l.tight;
    this.l = l;
    await this.stage.layout(l, { cols: model.w, rows: model.h, mask: model.mask });
    // Начальная расстановка — единственное чтение состояния отрисовкой; дальше только события.
    this.board.build(model, l);
    this.hud.hush();
    this.hud.hideHand();
    this.hud.setLevel(def.id, def.goals, state.goalsLeft, state.movesLeft, state.charge, state.level.threshold);
    this.hud.layout(l);
    this.gesture = new Gesture({ x: l.board.x, y: l.board.y, cell: l.cell, cols: model.w, rows: model.h, mask: model.mask });
    this.applyMotion();
    this.tg.closingConfirmation(true);
    this.syncBack();
    this.syncTicker();
    this.updateHot();
    this.hud.setUndo(this.undoOffer());
  }

  private fieldNodes(): HTMLElement[] {
    return [this.sky, this.fieldRoot, this.canvasHost, this.hud.overlay];
  }

  /** Смена экрана: 280 мс, сдвиг и растворение (ТЗ 7.7). */
  private swapScreen(show: HTMLElement[], hide: HTMLElement[]): void {
    const visible = hide.filter((n) => !n.classList.contains('hidden'));
    for (const n of show) n.classList.remove('hidden');
    gsap.killTweensOf([...show, ...hide]);
    gsap.set([...show, ...hide], { clearProps: 'opacity,transform' });
    if (visible.length === 0 || this.reduced() || document.getElementById('splash')) {
      for (const n of hide) n.classList.add('hidden');
      return;
    }
    gsap.fromTo(show, { opacity: 0, x: 24 }, { opacity: 1, x: 0, duration: SCREEN_SWAP_S, ease: 'power2.inOut', clearProps: 'opacity,transform' });
    gsap.to(hide, {
      opacity: 0,
      x: -24,
      duration: SCREEN_SWAP_S,
      ease: 'power2.inOut',
      onComplete: () => {
        for (const n of hide) n.classList.add('hidden');
        gsap.set(hide, { clearProps: 'opacity,transform' });
      },
    });
  }

  private greet(): void {
    const s = this.session;
    if (!s || s.def.id !== 1 || this.progress.greeted) return;
    this.progress = { ...this.progress, greeted: true };
    void this.saveProgress();
    this.say('voice.first_launch');
  }

  private canInput(): boolean {
    const s = this.session;
    return !!s && this.screen === 'field' && !this.board.busy && this.windows.count === 0 && !this.blocked && s.state.status === STATUS_PLAYING;
  }

  private full(): boolean {
    const s = this.session;
    return !!s && s.state.level.threshold > 0 && s.state.charge >= s.state.level.threshold;
  }

  private matchingMoves(): Move[] {
    const s = this.session;
    return s ? legalMoves(s.state).filter((m) => m.match) : [];
  }

  /** Полная шкала: фишки, которыми можно сделать разряд, подсвечены. */
  private updateHot(): void {
    const s = this.session;
    if (!s || !this.full() || s.state.status !== STATUS_PLAYING) {
      this.board.setHot([]);
      return;
    }
    const cells = new Set<number>();
    for (const m of this.matchingMoves()) {
      cells.add(m.a);
      cells.add(m.b);
    }
    this.board.setHot([...cells]);
  }

  /** Контур зоны, которую очистит разряд, — при касании фишки, до хода. */
  private previewZone(cell: number): void {
    const s = this.session;
    if (!s || !this.full()) return;
    const mv = this.matchingMoves().find((m) => m.a === cell || m.b === cell);
    if (!mv) {
      this.board.showZone(null);
      return;
    }
    const center = mv.a === cell ? mv.b : mv.a;
    const own = s.model.piece[cell];
    const color = isChipCode(own) ? own : s.model.piece[center];
    const kind = s.journal.dischargeKind;
    let zone = dischargeZone(s.model, kind, center, color);
    if (kind === 'flash') zone = zone.filter((c) => c !== cell);
    this.board.showZone(zone);
  }

  private onGesture(out: GestureOut[]): void {
    const s = this.session;
    if (!s) return;
    for (const o of out) {
      switch (o.t) {
        case 'press':
          this.hud.hideHand();
          this.hud.setMood('happy');
          this.board.press(o.cell);
          this.previewZone(o.cell);
          break;
        case 'pull':
          this.board.pull(o.cell, o.dx, o.dy);
          break;
        case 'release':
          this.board.release(o.cell);
          break;
        case 'select':
          this.board.setSelected(o.cell);
          this.previewZone(o.cell);
          this.sound('tap');
          this.haptic('select');
          break;
        case 'deselect':
          this.board.setSelected(-1);
          this.board.showZone(null);
          if (o.failed) this.onFailedGesture();
          break;
        case 'swap':
          void this.move(o.a, o.b);
          break;
      }
    }
  }

  /** После двух сорвавшихся жестов подряд рука показывает ход касаниями — один раз за всю игру. */
  private onFailedGesture(): void {
    const s = this.session;
    if (!s) return;
    s.fails++;
    if (s.fails >= 2 && !this.progress.tapHintShown) {
      this.progress = { ...this.progress, tapHintShown: true };
      void this.saveProgress();
      this.hintMove(true);
    }
  }

  private hintMove(taps: boolean): void {
    const s = this.session;
    if (!s) return;
    const moves = legalMoves(s.state);
    const legal = (a: number, b: number): boolean => moves.some((m) => (m.a === a && m.b === b) || (m.a === b && m.b === a));
    // На расписанных вручную уровнях рука показывает ходы из файла уровня.
    const hint = s.def.hintMoves?.[s.state.movesUsed];
    const any = moves.find((m) => m.match) ?? moves[0];
    const mv = hint && legal(hint[0], hint[1]) ? { a: hint[0], b: hint[1] } : any;
    if (!mv) return;
    s.handShown = true;
    this.hud.showHand(this.board.cx(mv.a), this.board.cy(mv.a), this.board.cx(mv.b), this.board.cy(mv.b), taps);
  }

  /** Ход: при полной шкале обмен, дающий ряд, отправляется действием разряда. */
  async move(a: number, b: number): Promise<void> {
    const s = this.session;
    if (!s || !this.canInput()) return;
    const mv = legalMoves(s.state).find((m) => (m.a === a && m.b === b) || (m.a === b && m.b === a));
    const action: Action = this.full() && mv && mv.match ? { t: 'discharge', a, b } : { t: 'swap', a, b };
    await this.act(action);
  }

  private undoOffer(): number | null {
    const s = this.session;
    if (!s) return null;
    const can = s.state.prev !== null && s.state.undoUsed === 0 && s.state.status !== STATUS_WON;
    return undoPrice(s.def.id, this.progress.coins, can);
  }

  /** «Страховка»: вернуть последний ход за 150 монет, один раз за уровень. */
  private undo(): void {
    const s = this.session;
    const price = this.undoOffer();
    if (!s || price === null || this.board.busy) return;
    if (s.state.status === STATUS_PLAYING && this.windows.count > 0) return;
    this.progress = { ...this.progress, coins: this.progress.coins - price };
    void this.saveProgress();
    void this.act({ t: 'undo' });
  }

  private async act(action: Action): Promise<void> {
    const s = this.session;
    if (!s) return;
    const r = step(s.state, action);
    const plan = buildPlan(s.model, r.events, { mode: this.mode() });
    this.hud.hideHand();
    this.board.showZone(null);
    if (!plan.rejected) {
      s.state = r.state;
      s.journal.actions.push(action);
      s.fails = 0;
      s.handShown = false;
      this.saveLevel();
    }
    s.lastInput = performance.now();
    this.syncTicker();
    await this.board.play(plan);
    this.afterPlan(plan);
  }

  private afterPlan(plan: Plan): void {
    const s = this.session;
    if (!s) return;
    s.lastInput = performance.now();
    if (this.pendingLayout) void this.relayout();
    if (plan.result) {
      this.pendingPause = false;
      if (plan.result.t === 'win') this.showWin(plan.result);
      else this.showLose(plan.result);
      return;
    }
    if (!plan.rejected) this.crashes = 0;
    this.stage.applyPendingGfx();
    this.updateHot();
    this.hud.setUndo(this.undoOffer());
    // Первый разряд ведёт рука.
    if (this.full() && s.def.id <= 2 && s.state.discharges === 0 && !plan.rejected) this.hintMove(false);
    if (this.pendingPause) {
      this.pendingPause = false;
      this.openPauseWindow();
    }
    this.syncTicker();
  }

  // ——— События очереди → интерфейс ———

  private onHud(ev: HudEvent): void {
    const s = this.session;
    if (!s) return;
    if (ev.t === 'moves' || ev.t === 'extraMoves') {
      const low = this.hud.setMoves(ev.left);
      if (ev.t === 'extraMoves') {
        this.hud.setMood('happy');
        return;
      }
      if (low) this.haptic('light');
      if (ev.left === 5 && !s.lowSaid) {
        s.lowSaid = true;
        this.say('voice.moves_low', { n: ev.left });
      } else if (ev.left === 1) this.say('voice.last_move');
      if (ev.left <= 3) this.hud.setMood('sad');
    } else if (ev.t === 'charge') {
      const was = this.hud.chargePercent;
      this.hud.setCharge(ev.value, ev.threshold, ev.full);
      if (ev.full && was < 100) {
        this.sound('full');
        this.hud.setMood('happy');
        // Заряд полон: Громыч — «изумление».
        this.hud.surprise(2400);
        this.hud.cheer(true);
        this.say('voice.charge_full');
      } else if (!ev.full && ev.threshold > 0 && ev.value >= ev.threshold * CHARGE_ALMOST && was < CHARGE_ALMOST * 100) this.say('voice.charge_almost');
    } else {
      this.hud.setGoal(ev.index, ev.left);
    }
  }

  private onLabel(stepNo: number, x: number, y: number): void {
    this.hud.label(t('fx.cascade', { n: stepNo }), x, y);
    if (stepNo === 3) this.say('voice.cascade3');
    else if (stepNo === 5) this.say('voice.cascade5');
  }

  // ——— Конец уровня ———

  private showWin(res: Extract<PlanResult, { t: 'win' }>): void {
    const s = this.session;
    if (!s) return;
    const reward = applyWin(this.progress, s.def.id, res.stars);
    this.progress = reward.progress;
    void this.saveProgress();
    this.clearLevel();
    this.tg.closingConfirmation(false);
    this.hud.setMood('happy');
    this.hud.hush();
    this.hud.finishMoves();
    this.hud.setUndo(null);
    const levelId = s.def.id;
    const win = openWin(this.windows, {
      stars: res.stars,
      coins: reward.coins,
      sound: (name) => this.sound(name),
      onNext: () => void win.close().then(() => this.afterWin(levelId)),
    });
  }

  private async afterWin(levelId: number): Promise<void> {
    // Главный экран впервые показывается после уровня 3; дальше «Дальше» ведёт на следующий уровень.
    const first = levelId >= HOME_AFTER_LEVEL && !this.progress.homeSeen;
    if (first || levelId >= LEVELS.length) await this.showHome();
    else await this.beginLevel(levelId + 1);
  }

  private showLose(res: Extract<PlanResult, { t: 'lose' }>): void {
    const s = this.session;
    if (!s) return;
    this.sound('lose');
    this.haptic('error');
    this.hud.setMood('sad');
    this.hud.hush();
    const levelId = s.def.id;
    const offer = loseOffer(levelId, s.state.extraMovesUsed, this.progress.coins, res.canExtend);
    const leave = (): void => {
      // Проигрыш тратит жизнь.
      this.progress = countLoss(spendLife(this.progress, Date.now()), levelId);
      void this.saveProgress();
      this.clearLevel();
      this.session = null;
    };
    this.hud.setUndo(null);
    const win = openLose(this.windows, {
      dead: res.reason === 'deadBoard',
      offer,
      extra: EXTRA_MOVES,
      onExtend: () => {
        if (offer.kind === 'paid') {
          if (this.progress.coins < offer.price) return;
          this.progress = { ...this.progress, coins: this.progress.coins - offer.price };
          void this.saveProgress();
        }
        void win.close().then(() => this.act({ t: 'extraMoves' }));
      },
      onRetry: () => {
        leave();
        void win.close().then(() => this.beginLevel(levelId));
      },
      // «Назад» в окне проигрыша ведёт на главную: жизнь списывается, новая попытка не начинается.
      // Пока главный экран ещё не открыт (уровни 1–3), вести некуда — это то же, что «Заново».
      onBack: () => {
        leave();
        void win.close().then(() => (this.homeOpen() ? this.showHome() : this.beginLevel(levelId)));
      },
    });
  }

  // ——— Пауза и настройки ———

  /** Во время каскада «Назад» ставит паузу после его окончания. */
  private requestPause(): void {
    if (this.screen !== 'field' || !this.session || this.windows.count > 0) return;
    if (this.board.busy) this.pendingPause = true;
    else this.openPauseWindow();
  }

  private openPauseWindow(): void {
    if (!this.session || this.session.state.status !== STATUS_PLAYING) return;
    this.onGesture(this.gesture ? this.gesture.cancel() : []);
    this.hud.setMood('sleepy');
    const resume = (): void => {
      this.hud.setMood('happy');
      if (this.session) this.session.lastInput = performance.now();
      void win.close();
    };
    const win = openPause(
      this.windows,
      resume,
      () => {
        const confirm = openQuitConfirm(
          this.windows,
          () => {
            const levelId = this.session ? this.session.def.id : this.progress.level;
            this.progress = countLoss(spendLife(this.progress, Date.now()), levelId);
            void this.saveProgress();
            this.clearLevel();
            this.session = null;
            // До первого показа главного экрана «Выйти» начинает тот же уровень заново.
            void this.windows.closeAll().then(() => (this.homeOpen() ? this.showHome() : this.beginLevel(levelId)));
          },
          () => void confirm.close(),
        );
      },
      () => void this.openSettingsWindow(),
    );
  }

  /** Главный экран уже открыт игроку (после уровня 3) — на него можно вести. */
  private homeOpen(): boolean {
    return this.progress.homeSeen || this.progress.level > HOME_AFTER_LEVEL;
  }

  /** Часть «экраны»: три повтора загрузки, затем плашка с кнопкой «Повторить». */
  private async loadScreens(): Promise<typeof import('./ui/screens')> {
    while (!this.screens) {
      try {
        this.screens = await loadPart(() => import('./ui/screens'));
      } catch {
        await new Promise<void>((resolve) => {
          const again = (): void => void win.close().then(resolve);
          const win = openError(this.windows, [{ key: 'btn.try_again', primary: true, run: again }], again);
        });
      }
    }
    return this.screens;
  }

  private async openSettingsWindow(): Promise<void> {
    const screens = await this.loadScreens();
    const win = screens.openSettings(this.windows, {
      settings: () => this.progress.settings,
      lang: () => this.lang,
      reduced: () => this.reduced(),
      version: VERSION,
      onClose: () => void win.close(),
      onChange: (patch: Partial<Settings>) => {
        this.progress = { ...this.progress, settings: { ...this.progress.settings, ...patch } };
        void this.saveProgress();
        if (this.sfx) this.sfx.enabled = this.progress.settings.sound;
        if (patch.haptics) this.tg.haptic('light');
        if (patch.voice === false) this.hud.hush();
        if (patch.reduceMotion !== undefined) this.applyMotion();
        if (patch.lang && patch.lang !== this.lang) {
          // Язык меняется сразу: переводится всё видимое — поле, главная и все открытые окна.
          this.lang = patch.lang;
          setLang(patch.lang);
          document.title = t('title.game');
          this.hud.retext();
          if (this.screen === 'home') this.renderHome();
          this.windows.retext();
        }
      },
    });
  }

  // ——— Главный экран ———

  private async showHome(): Promise<void> {
    const screens = await this.loadScreens();
    if (!this.home) {
      this.home = new screens.Home();
      this.app.insertBefore(this.home.root, this.windowRoot);
    }
    this.session = null;
    this.gesture = null;
    this.screen = 'home';
    this.progress = { ...withLives(this.progress, Date.now()), homeSeen: true };
    void this.saveProgress();
    this.renderHome();
    this.swapScreen([this.home.root], this.fieldNodes());
    this.tg.closingConfirmation(false);
    this.syncBack();
    this.syncTicker();
  }

  private renderHome(): void {
    if (!this.home) return;
    const lives = livesAt(this.progress, Date.now());
    const allDone = this.progress.level > LEVELS.length;
    const level = Math.min(this.progress.level, LEVELS.length);
    this.home.render({
      level,
      allDone,
      chapter: chapterOf(level),
      lives: lives.lives,
      maxLives: MAX_LIVES,
      nextLifeIn: lives.nextIn,
      coins: this.progress.coins,
      sparks: totalSparks(this.progress),
      onPlay: () => void this.beginLevel(level),
      onSettings: () => void this.openSettingsWindow(),
    });
  }

  // ——— Отладочный вход для автотестов ———

  private debug(): void {
    const value = (s: GameState, before: GameState): number => {
      let goals = 0;
      for (let i = 0; i < s.goalsLeft.length; i++) goals += before.goalsLeft[i] - s.goalsLeft[i];
      return (s.status === STATUS_WON ? 100000 : 0) + goals * 100 + (s.charge - before.charge) * 10 + s.score / 1000;
    };
    const pick = (sign: number): { a: number; b: number } | null => {
      const s = this.session;
      if (!s) return null;
      const full = this.full();
      let top: { a: number; b: number } | null = null;
      let topValue = -Infinity;
      for (const m of legalMoves(s.state)) {
        for (const [a, b] of [[m.a, m.b], [m.b, m.a]]) {
          const next = stepQuiet(s.state, { t: full && m.match ? 'discharge' : 'swap', a, b });
          if (next === s.state) continue;
          const v = sign * value(next, s.state);
          if (v > topValue) {
            topValue = v;
            top = { a, b };
          }
        }
      }
      return top;
    };
    const api = {
      screen: (): string => (this.windows.top() ? 'window:' + (this.windows.top() as { name: string }).name : this.screen),
      busy: (): boolean => this.board.busy,
      moves: (): Move[] => (this.session ? legalMoves(this.session.state) : []),
      /** Лучший ход жадной оценкой: победа, продвижение цели, заряд. */
      best: (): { a: number; b: number } | null => pick(1),
      /** Худший ход той же оценкой — чтобы автотест мог проиграть уровень. */
      worst: (): { a: number; b: number } | null => pick(-1),
      play: (a: number, b: number): Promise<void> => this.move(a, b),
      state: (): Record<string, unknown> | null => {
        const s = this.session;
        if (!s) return null;
        return {
          level: s.def.id,
          movesLeft: s.state.movesLeft,
          movesUsed: s.state.movesUsed,
          charge: s.state.charge,
          threshold: s.state.level.threshold,
          status: s.state.status,
          goalsLeft: Array.from(s.state.goalsLeft),
          hash: hashState(s.state),
          actions: s.journal.actions.length,
          cell: this.l ? this.l.cell : 0,
          tight: this.tight,
        };
      },
      progress: (): Progress => this.progress,
      cellPoint: (cell: number): { x: number; y: number } => ({ x: this.board.cx(cell), y: this.board.cy(cell) }),
      idle: (): Promise<unknown> => this.saving,
      speed: (k: number): void => void gsap.globalTimeline.timeScale(k),
      gfx: (): unknown => ({ ...this.stage.gfx, mode: this.mode(), density: this.stage.density, particles: this.fx.liveCount() }),
      back: (): void => this.back(),
      /** Только с ?debug=1: уронить поле (проверка мягкого перезапуска). */
      crash: (): void => {
        if (new URLSearchParams(location.search).get('debug') === '1') window.setTimeout(() => {
          throw new Error('debug crash');
        }, 0);
      },
      /** Только с ?debug=1: перейти к уровню (для снимков экранов дальних уровней). */
      jump: async (level: number, coins = 0): Promise<void> => {
        if (new URLSearchParams(location.search).get('debug') !== '1') return;
        await this.windows.closeAll();
        this.clearLevel();
        this.progress = { ...this.progress, level, coins: this.progress.coins + coins, lives: MAX_LIVES };
        await this.showHome();
      },
    };
    (window as unknown as { __storm: typeof api }).__storm = api;
  }
}

export async function startApp(boot: Boot): Promise<void> {
  const game = new Game(boot);
  await game.start();
}
