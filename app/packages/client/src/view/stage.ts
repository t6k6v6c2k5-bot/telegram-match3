// Сцена PixiJS: слои поля, подложка, рама, плотность пикселей, замер времени кадра.
import { Application, Container, Graphics, Sprite, Texture, UPDATE_PRIORITY } from 'pixi.js';
import { renderDensity, type FieldLayout } from '../core/layout';
import { nextGfxMode, sampleCounts, startGfxMode, WINDOW, type GfxMode } from '../core/perf';
import { hexRgba, num, rgba, S, shade, TOK } from '../core/tokens';
import { decode } from './assets';
import { buildGlowAtlas, buildPieceAtlas, type Atlas, type GlowKey, type PieceKey } from './atlas';

/** Тень рамы на фон: 30% чёрного, размытие 24 px, сдвиг 8 px вниз; ореол 12 px цвета горизонта, 40% (ТЗ 7.9). */
const FRAME_SHADOW = { opacity: 0.3, blur: S[4], y: S[1] };
const HALO = { width: S[2], opacity: 0.4 };
/** Рама заходит на поле на 2 px, чтобы между ней и клетками не было щели. */
const FRAME_OVERLAP = 2;
/** Разметка картинки рамы для девяти частей: границы углов по x и по y. */
const FRAME_SRC = { x: [22, 150, 366, 489], y: [7, 135, 375, 505], bar: 88 };

export interface BoardShape {
  cols: number;
  rows: number;
  mask: ArrayLike<number>;
}

export class Stage {
  app = new Application();
  world = new Container();
  under = new Sprite();
  zone = new Graphics();
  hot = new Container();
  pieces = new Container();
  glints = new Container();
  ice = new Container();
  dim = new Graphics();
  glow = new Container();
  parts = new Container();
  frame = new Sprite();
  pieceAtlas: Atlas<PieceKey> | null = null;
  glowAtlas: Atlas<GlowKey> | null = null;
  density = 1;
  gfx: GfxMode = startGfxMode();
  /** Режим графики закреплён (отладка и снимки экрана). */
  pinned = false;
  onGfx: ((mode: GfxMode) => void) | null = null;
  private trash: Atlas<PieceKey>[] = [];
  private frameTimes: number[] = [];
  private intervals: number[] = [];
  private pending: GfxMode | null = null;
  private lastFrame = 0;
  private stale = false;
  private levelStart = 0;
  private resumedAt = 0;
  private frameStart = 0;
  private width = 1;
  private height = 1;
  private sky = 1;

  async init(host: HTMLElement): Promise<void> {
    await this.app.init({
      backgroundAlpha: 0,
      antialias: false,
      autoDensity: true,
      resolution: 1,
      preference: 'webgl',
      powerPreference: 'high-performance',
      width: 1,
      height: 1,
    });
    host.appendChild(this.app.canvas);
    this.world.addChild(this.under, this.zone, this.hot, this.pieces, this.glints, this.ice, this.dim, this.glow, this.frame, this.parts);
    this.app.stage.addChild(this.world);
    this.glowAtlas = await buildGlowAtlas();
    this.app.ticker.add(() => (this.frameStart = performance.now()), null, UPDATE_PRIORITY.INTERACTION);
    this.app.ticker.add(() => this.measure(), null, UPDATE_PRIORITY.UTILITY);
  }

  /**
   * Время работы кадра (скрипт и отрисовка) и интервал между кадрами → решение о частоте и лёгкой
   * графике (ТЗ 8.6). Первые 2 с уровня и 1 с после возврата из фона не считаются. Решение
   * откладывается: применяется в покое поля, между ходами (applyPendingGfx).
   */
  private measure(): void {
    const now = performance.now();
    const interval = now - this.lastFrame;
    this.lastFrame = now;
    if (this.pinned || this.gfx.light || this.pending) return;
    if (!sampleCounts(now - this.levelStart, now - this.resumedAt)) {
      this.frameTimes = [];
      this.intervals = [];
      return;
    }
    this.frameTimes.push(now - this.frameStart);
    this.intervals.push(interval);
    if (this.frameTimes.length < WINDOW) return;
    const next = nextGfxMode(this.frameTimes, this.gfx, this.intervals);
    this.frameTimes = [];
    this.intervals = [];
    if (next !== this.gfx) this.pending = next;
  }

  /** Вызывается, когда поле ждёт хода: переход режима графики применяется только здесь. */
  applyPendingGfx(): boolean {
    const next = this.pending;
    if (!next) return false;
    this.pending = null;
    this.gfx = next;
    this.app.ticker.maxFPS = next.fps === 30 ? 30 : 0;
    this.onGfx?.(next);
    return true;
  }

  /** Отрисовка возобновилась (возврат из фона, закрытое окно): секунду замер не идёт. */
  markResume(): void {
    this.resumedAt = performance.now();
    this.lastFrame = this.resumedAt;
  }

  /** Каждый уровень начинается с 60 к/с в обычной графике. */
  resetGfx(): void {
    this.gfx = startGfxMode();
    this.pending = null;
    this.frameTimes = [];
    this.intervals = [];
    this.levelStart = performance.now();
    this.app.ticker.maxFPS = 0;
  }

  /** Потеря графического контекста: атлас поля собирается заново при следующей вёрстке. */
  invalidate(): void {
    this.stale = true;
  }

  resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    this.density = renderDensity(width, height, window.devicePixelRatio || 1, this.gfx.light);
    this.app.renderer.resolution = this.density;
    this.app.renderer.resize(width, height);
  }

  setSky(chapter: number): void {
    this.sky = chapter;
  }

  /** Собирает под размер клетки атлас поля, подложку с тенью и раму. */
  async layout(l: FieldLayout, shape: BoardShape): Promise<void> {
    const d = this.density;
    const slot = Math.max(8, Math.ceil(l.cell * d));
    if (!this.pieceAtlas || this.pieceAtlas.slot !== slot || this.stale) {
      this.stale = false;
      if (this.pieceAtlas) this.trash.push(this.pieceAtlas);
      this.pieceAtlas = await buildPieceAtlas(slot);
    }
    const pad = l.frame + FRAME_SHADOW.blur + FRAME_SHADOW.y + HALO.width;
    const w = l.board.w + 2 * pad;
    const h = l.board.h + 2 * pad;
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(w * d);
    canvas.height = Math.ceil(h * d);
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
    ctx.scale(d, d);
    const ox = pad - l.frame;
    const oy = pad - l.frame;
    const ow = l.board.w + 2 * l.frame;
    const oh = l.board.h + 2 * l.frame;
    const radius = TOK.radius.button;
    const rounded = (x: number, y: number, rw: number, rh: number, r: number): void => {
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, rw, rh, r);
      else ctx.rect(x, y, rw, rh);
    };
    // Тень: фигура рисуется за краем холста, на холст попадает только её тень.
    ctx.save();
    ctx.shadowColor = shade(FRAME_SHADOW.opacity);
    ctx.shadowBlur = FRAME_SHADOW.blur * d;
    ctx.shadowOffsetX = (w + 100) * d;
    ctx.shadowOffsetY = FRAME_SHADOW.y * d;
    rounded(ox - (w + 100), oy, ow, oh, radius);
    ctx.fill();
    ctx.restore();
    // Ореол между рамой и фоном — цвет горизонта главы.
    const sky = TOK.sky[String(this.sky) as keyof typeof TOK.sky] ?? TOK.sky['1'];
    ctx.strokeStyle = hexRgba(sky[1], HALO.opacity);
    ctx.lineWidth = HALO.width;
    rounded(ox - HALO.width / 2, oy - HALO.width / 2, ow + HALO.width, oh + HALO.width, radius + HALO.width / 2);
    ctx.stroke();
    // Подложка поля — сплошная, одна и та же во всех главах; только под существующими клетками.
    ctx.fillStyle = rgba(TOK.board.plateColor as 'violet-900', TOK.board.plateOpacity);
    for (let i = 0; i < shape.cols * shape.rows; i++) {
      if (!shape.mask[i]) continue;
      ctx.fillRect(pad + (i % shape.cols) * l.cell, pad + Math.floor(i / shape.cols) * l.cell, l.cell, l.cell);
    }
    this.swapTexture(this.under, canvas);
    this.under.position.set(l.board.x - pad, l.board.y - pad);
    this.under.scale.set(1 / d);

    // Рама: девять частей из одной картинки, без середины.
    const bar = l.frame + FRAME_OVERLAP;
    const k = bar / FRAME_SRC.bar;
    const fc = document.createElement('canvas');
    fc.width = Math.ceil(ow * d);
    fc.height = Math.ceil(oh * d);
    const fctx = fc.getContext('2d') as CanvasRenderingContext2D;
    fctx.scale(d, d);
    fctx.imageSmoothingQuality = 'high';
    const bmp = await decode('ui_frame');
    const sx = FRAME_SRC.x;
    const sy = FRAME_SRC.y;
    const cw = (sx[1] - sx[0]) * k;
    const ch = (sy[1] - sy[0]) * k;
    const cw2 = (sx[3] - sx[2]) * k;
    const ch2 = (sy[3] - sy[2]) * k;
    const dx = [0, cw, ow - cw2, ow];
    const dy = [0, ch, oh - ch2, oh];
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 3; col++) {
        if (row === 1 && col === 1) continue;
        fctx.drawImage(bmp, sx[col], sy[row], sx[col + 1] - sx[col], sy[row + 1] - sy[row], dx[col], dy[row], dx[col + 1] - dx[col], dy[row + 1] - dy[row]);
      }
    }
    bmp.close();
    this.swapTexture(this.frame, fc);
    this.frame.position.set(l.board.x - l.frame, l.board.y - l.frame);
    this.frame.scale.set(1 / d);

    this.dim.clear().rect(l.board.x, l.board.y, l.board.w, l.board.h).fill({ color: num('ink-900'), alpha: 1 });
    this.dim.alpha = 0;
  }

  /** Старый атлас удаляется, когда поле уже перешло на новый: иначе кадр рисовался бы удалённой текстурой. */
  dropOld(): void {
    for (const a of this.trash) a.destroy();
    this.trash = [];
  }

  private swapTexture(sprite: Sprite, canvas: HTMLCanvasElement): void {
    const old = sprite.texture;
    const tex = Texture.from(canvas);
    tex.source.autoGenerateMipmaps = false;
    sprite.texture = tex;
    if (old && old !== Texture.EMPTY && old !== Texture.WHITE) old.destroy(true);
  }

  get size(): { w: number; h: number } {
    return { w: this.width, h: this.height };
  }
}
