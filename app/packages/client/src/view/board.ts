// Поле: спрайты фишек и проигрывание очереди анимаций. Меняется только операциями очереди,
// то есть событиями step; состояние движка сюда не попадает (ТЗ 8.1).
import { gsap } from 'gsap';
import { Sprite, type Texture } from 'pixi.js';
import type { BonusPiece, DischargeKind } from '@storm/engine';
import { chipParticles, PARTICLES } from '../core/budget';
import type { FieldLayout } from '../core/layout';
import { ACORN, BOMB, CRATE, EMPTY, RAINBOW, ROCKET_H, ROCKET_V, type BoardModel } from '../core/model';
import type { MotionMode } from '../core/shake';
import { T, type HudEvent, type Op, type Plan } from '../core/timeline';
import { num, tokenName, tokenTint, WHITE } from '../core/tokens';
import type { Haptic } from '../ports/telegram';
import type { SfxName } from '../ports/audio';
import type { GlowKey, PieceKey } from './atlas';
import type { Fx } from './fx';
import type { Stage } from './stage';

export interface BoardHooks {
  sfx(name: SfxName): void;
  note(step: number): void;
  haptic(kind: Haptic): void;
  hud(ev: HudEvent): void;
  label(step: number, x: number, y: number): void;
  cascade(step: number): void;
  discharge(kind: DischargeKind): void;
  shuffle(free: boolean): void;
  /** Точка шкалы заряда на экране: оттуда искра бежит к фишке. */
  gauge(): { x: number; y: number };
}

interface Piece {
  s: Sprite;
  /** Золотой блик-искра справа сверху: фрукты «заряжены» (ТЗ 0.1). */
  g: Sprite | null;
  code: number;
  cell: number;
  x: number;
  y: number;
  sx: number;
  sy: number;
  rot: number;
  alpha: number;
  phase: number;
}

const BREATH_MS = 2400;
const BREATH_AMP = 0.02;
/** Блик: около 18% клетки (видимая звезда занимает около половины спрайта), мерцание со случайной фазой. */
const GLINT_SIZE = 0.36;
const GLINT_AT = 0.24;
const GLINT_MS = 1700;
/** Осколок по виду фишки: «капля» у клубники, винограда и голубики, «клин» у апельсина и груши, «искра» у банана. */
const SHARD: Record<string, GlowKey> = { strawberry: 'drop', grape: 'drop', blueberry: 'drop', orange: 'wedge', pear: 'wedge', banana: 'spark' };

function keyOf(code: number): PieceKey {
  if (code >= 1 && code <= 6) return ('t' + code) as PieceKey;
  if (code === ROCKET_H || code === ROCKET_V) return 'rocket';
  if (code === BOMB) return 'bomb';
  if (code === RAINBOW) return 'rainbow';
  if (code === ACORN) return 'acorn';
  return 'crate';
}

export class BoardView {
  mode: MotionMode = 'normal';
  busy = false;
  private l!: FieldLayout;
  private cols = 1;
  private rows = 1;
  private topRow: Int8Array = new Int8Array(0);
  private byId = new Map<number, Piece>();
  private pool: Sprite[] = [];
  private glintPool: Sprite[] = [];
  private iceLeft: Int8Array = new Int8Array(0);
  private crateLeft: Int8Array = new Int8Array(0);
  private chainLeft: Int8Array = new Int8Array(0);
  private overlays = new Map<string, Sprite>();
  private hotSprites: Sprite[] = [];
  private selectSprite: Sprite | null = null;
  private selected = -1;
  private clock = 0;
  private zoneCells: number[] | null = null;

  constructor(
    private stage: Stage,
    private fx: Fx,
    private hooks: BoardHooks,
  ) {
    stage.app.ticker.add((ticker) => this.frame(ticker.deltaMS));
  }

  private tex(key: PieceKey): Texture {
    return (this.stage.pieceAtlas as NonNullable<Stage['pieceAtlas']>).textures[key];
  }

  private gtex(key: GlowKey): Texture {
    return (this.stage.glowAtlas as NonNullable<Stage['glowAtlas']>).textures[key];
  }

  cx(cell: number): number {
    return this.l.board.x + ((cell % this.cols) + 0.5) * this.l.cell;
  }

  cy(cell: number): number {
    return this.l.board.y + (Math.floor(cell / this.cols) + 0.5) * this.l.cell;
  }

  private base(): number {
    return this.l.cell / (this.stage.pieceAtlas as NonNullable<Stage['pieceAtlas']>).slot;
  }

  /** Начальная расстановка — единственное место, где поле строится не из событий. */
  build(m: BoardModel, l: FieldLayout): void {
    this.clearAll();
    this.l = l;
    this.cols = m.w;
    this.rows = m.h;
    this.topRow = m.topRow;
    this.iceLeft = Int8Array.from(m.ice);
    this.crateLeft = Int8Array.from(m.crate);
    this.chainLeft = Int8Array.from(m.chain);
    for (let i = 0; i < m.n; i++) {
      if (m.piece[i] !== EMPTY) this.make(m.id[i], i, m.piece[i]);
      this.refreshOverlay(i);
    }
    for (const s of this.pool) s.texture = this.tex('t1');
    this.stage.dropOld();
  }

  /** Новый размер клетки: те же фишки, новые текстуры и места. */
  relayout(l: FieldLayout): void {
    this.l = l;
    for (const p of this.byId.values()) {
      p.s.texture = this.tex(keyOf(p.code));
      if (p.g) p.g.texture = this.gtex('spark');
      p.x = this.cx(p.cell);
      p.y = this.cy(p.cell);
    }
    for (let i = 0; i < this.cols * this.rows; i++) this.refreshOverlay(i);
    this.setSelected(this.selected);
    const hot = [...new Set(this.hotSprites.map((s) => Number(s.label)))];
    this.setHot(hot);
    this.showZone(this.zoneCells);
    for (const s of this.pool) s.texture = this.tex('t1');
    this.stage.dropOld();
  }

  private clearAll(): void {
    for (const p of this.byId.values()) this.free(p);
    this.byId.clear();
    for (const s of this.overlays.values()) s.destroy();
    this.overlays.clear();
    this.setHot([]);
    this.setSelected(-1);
    this.showZone(null);
    this.fx.clear();
  }

  private make(id: number, cell: number, code: number): Piece {
    const s = this.pool.pop() ?? new Sprite();
    s.texture = this.tex(keyOf(code));
    s.anchor.set(0.5);
    s.visible = true;
    this.stage.pieces.addChild(s);
    const p: Piece = { s, g: null, code, cell, x: this.cx(cell), y: this.cy(cell), sx: 1, sy: 1, rot: 0, alpha: 1, phase: Math.random() * BREATH_MS };
    s.tint = WHITE;
    if (code >= 1 && code <= 6) {
      const g = this.glintPool.pop() ?? new Sprite();
      g.texture = this.gtex('spark');
      g.anchor.set(0.5);
      g.tint = num('brass-500');
      g.visible = true;
      this.stage.glints.addChild(g);
      p.g = g;
    }
    this.byId.set(id, p);
    this.sync(p);
    return p;
  }

  private free(p: Piece): void {
    gsap.killTweensOf(p);
    p.s.visible = false;
    this.stage.pieces.removeChild(p.s);
    this.pool.push(p.s);
    this.dropGlint(p);
  }

  private dropGlint(p: Piece): void {
    if (!p.g) return;
    p.g.visible = false;
    this.stage.glints.removeChild(p.g);
    this.glintPool.push(p.g);
    p.g = null;
  }

  private take(id: number): Piece | null {
    const p = this.byId.get(id);
    if (!p) return null;
    this.byId.delete(id);
    return p;
  }

  private sync(p: Piece): void {
    const breathe = this.mode === 'normal' ? 1 + BREATH_AMP * Math.sin(((this.clock + p.phase) / BREATH_MS) * Math.PI * 2) : 1;
    const b = this.base() * breathe;
    p.s.position.set(p.x, p.y);
    p.s.scale.set(b * p.sx, b * p.sy);
    p.s.rotation = p.rot + (p.code === ROCKET_H ? Math.PI / 2 : 0);
    p.s.alpha = p.alpha;
    const g = p.g;
    if (!g) return;
    if (p.code < 1 || p.code > 6) {
      this.dropGlint(p);
      return;
    }
    const c = this.l.cell;
    const twinkle = this.mode === 'reduced' ? 0.85 : 0.7 + 0.3 * Math.sin(((this.clock + p.phase * 3) / GLINT_MS) * Math.PI * 2);
    g.blendMode = this.mode === 'light' ? 'normal' : 'add';
    g.position.set(p.x + c * GLINT_AT * p.sx, p.y - c * GLINT_AT * p.sy);
    g.scale.set((c * GLINT_SIZE * Math.min(p.sx, p.sy) * (0.85 + 0.15 * twinkle)) / 128);
    g.alpha = p.alpha * twinkle;
  }

  private frame(dtMs: number): void {
    if (!this.l) return;
    this.clock += dtMs;
    for (const p of this.byId.values()) this.sync(p);
    this.fx.update(dtMs);
    const o = this.fx.offset();
    this.stage.world.position.set(o.x, o.y);
  }

  // ——— Препятствия поверх фишек ———

  private overlay(kind: string, cell: number, key: PieceKey | null, alpha = 1, tint = WHITE): void {
    const name = kind + cell;
    let s = this.overlays.get(name);
    if (!key) {
      if (s) {
        s.destroy();
        this.overlays.delete(name);
      }
      return;
    }
    if (!s) {
      s = new Sprite();
      s.anchor.set(0.5);
      this.stage.ice.addChild(s);
      this.overlays.set(name, s);
    }
    s.texture = this.tex(key);
    s.position.set(this.cx(cell), this.cy(cell));
    s.scale.set(this.base());
    s.alpha = alpha;
    s.tint = tint;
  }

  /** Лёд и ящик: два слоя или удара — целый спрайт, один — треснувший. */
  private refreshOverlay(cell: number): void {
    const ice = this.iceLeft[cell];
    this.overlay('ice', cell, ice > 1 ? 'ice' : ice === 1 ? 'ice2' : null, 0.85);
    this.overlay('chain', cell, this.chainLeft[cell] > 0 ? 'chain' : null);
    for (const p of this.byId.values()) if (p.cell === cell && p.code === CRATE) p.s.texture = this.tex(this.crateLeft[cell] === 1 ? 'crate2' : 'crate');
  }

  // ——— Подсказки и выбор ———

  press(cell: number): void {
    const p = this.at(cell);
    if (!p) return;
    gsap.to(p, { sx: 1.1, sy: 1.1, duration: T.press / 1000, ease: 'power2.out', overwrite: 'auto' });
  }

  pull(cell: number, dx: number, dy: number): void {
    const p = this.at(cell);
    if (!p || this.busy) return;
    p.x = this.cx(cell) + dx;
    p.y = this.cy(cell) + dy;
  }

  release(cell: number): void {
    const p = this.at(cell);
    if (!p || this.busy) return;
    const k = cell === this.selected ? 1.1 : 1;
    gsap.to(p, { sx: k, sy: k, x: this.cx(cell), y: this.cy(cell), duration: T.press / 1000, ease: 'power2.out', overwrite: 'auto' });
  }

  private at(cell: number): Piece | null {
    for (const p of this.byId.values()) if (p.cell === cell) return p;
    return null;
  }

  setSelected(cell: number): void {
    const prev = this.selected;
    this.selected = cell;
    if (prev >= 0 && prev !== cell) {
      const p = this.at(prev);
      if (p && !this.busy) gsap.to(p, { sx: 1, sy: 1, duration: T.press / 1000, overwrite: 'auto' });
    }
    if (cell < 0) {
      if (this.selectSprite) this.selectSprite.visible = false;
      return;
    }
    if (!this.selectSprite) {
      this.selectSprite = new Sprite(this.gtex('ring'));
      this.selectSprite.anchor.set(0.5);
      this.stage.hot.addChild(this.selectSprite);
    }
    const s = this.selectSprite;
    s.visible = true;
    s.tint = num('cream-50');
    s.position.set(this.cx(cell), this.cy(cell));
    s.width = s.height = this.l.cell * 1.3;
    const p = this.at(cell);
    if (p) gsap.to(p, { sx: 1.1, sy: 1.1, duration: T.press / 1000, ease: 'power2.out', overwrite: 'auto' });
  }

  /** Фишки, которыми можно сделать разряд, подсвечены тёплым золотым светом с пульсом (ТЗ 6.5). */
  setHot(cells: readonly number[]): void {
    for (const s of this.hotSprites) {
      gsap.killTweensOf(s);
      gsap.killTweensOf(s.scale);
      s.destroy();
    }
    this.hotSprites = [];
    const c = this.l ? this.l.cell : 0;
    for (const cell of cells) {
      // Золотое свечение под фишкой и лаймовое кольцо вокруг неё: на фиолетовой подложке видно сразу.
      const layers: [GlowKey, number, number, number][] = [
        ['flash', num('brass-500'), 1.9, 1],
        ['ring', num('lime-400'), 1.18, 0.95],
      ];
      for (const [key, tint, size, alpha] of layers) {
        const s = new Sprite(this.gtex(key));
        s.anchor.set(0.5);
        s.label = String(cell);
        s.tint = tint;
        s.blendMode = this.mode === 'light' || key === 'ring' ? 'normal' : 'add';
        s.position.set(this.cx(cell), this.cy(cell));
        s.width = s.height = c * size;
        s.alpha = alpha;
        this.stage.hot.addChild(s);
        this.hotSprites.push(s);
        if (this.mode === 'reduced') continue;
        const k = s.scale.x;
        gsap.to(s, { alpha: alpha * 0.55, duration: 0.4, ease: 'sine.inOut', yoyo: true, repeat: -1 });
        gsap.to(s.scale, { x: k * 1.12, y: k * 1.12, duration: 0.4, ease: 'sine.inOut', yoyo: true, repeat: -1 });
      }
    }
  }

  /** Контур зоны разряда — до хода и на время замаха. */
  showZone(cells: readonly number[] | null): void {
    this.zoneCells = cells ? cells.slice() : null;
    const g = this.stage.zone;
    g.clear();
    if (!cells || !this.l) return;
    const c = this.l.cell;
    for (const cell of cells) {
      const x = this.cx(cell) - c / 2;
      const y = this.cy(cell) - c / 2;
      g.rect(x + 1, y + 1, c - 2, c - 2).fill({ color: num('violet-500'), alpha: 0.5 });
      g.rect(x + 3, y + 3, c - 6, c - 6).fill({ color: num('cream-50'), alpha: 0.28 });
    }
  }

  // ——— Очередь анимаций ———

  /** Проигрывает очередь; обещание выполняется, когда поле снова ждёт хода. */
  play(plan: Plan): Promise<void> {
    this.busy = true;
    this.setSelected(-1);
    return new Promise<void>((resolve) => {
      const tl = gsap.timeline({
        onComplete: () => {
          this.busy = false;
          resolve();
        },
      });
      for (const op of plan.ops) tl.call(() => this.run(op), [], op.at / 1000);
      tl.to({}, { duration: 0.001 }, Math.max(0.001, plan.total / 1000));
    });
  }

  private run(op: Op): void {
    switch (op.k) {
      case 'swap': {
        const a = this.byId.get(op.idA);
        const b = this.byId.get(op.idB);
        const d = op.dur / 1000;
        if (a) {
          a.cell = op.b;
          gsap.to(a, { x: this.cx(op.b), y: this.cy(op.b), sx: 1, sy: 1, duration: d, ease: 'power2.out', overwrite: 'auto' });
        }
        if (b) {
          b.cell = op.a;
          gsap.to(b, { x: this.cx(op.a), y: this.cy(op.a), sx: 1, sy: 1, duration: d, ease: 'power2.out', overwrite: 'auto' });
        }
        this.hooks.sfx('swap');
        this.hooks.haptic('light');
        break;
      }
      case 'reject': {
        const a = this.byId.get(op.idA);
        const b = this.byId.get(op.idB);
        const half = op.dur / 2000;
        if (a && b && op.a >= 0 && op.b >= 0) {
          const still = this.mode === 'reduced';
          const k = still ? 0.15 : 1;
          const ax = this.cx(op.a);
          const ay = this.cy(op.a);
          const bx = this.cx(op.b);
          const by = this.cy(op.b);
          gsap.to(a, { x: ax + (bx - ax) * k, y: ay + (by - ay) * k, sx: 1, sy: 1, duration: half, ease: 'power2.inOut', yoyo: true, repeat: 1, overwrite: 'auto' });
          gsap.to(b, { x: bx + (ax - bx) * k, y: by + (ay - by) * k, duration: half, ease: 'power2.inOut', yoyo: true, repeat: 1, overwrite: 'auto' });
          if (!still) gsap.fromTo(a, { rot: -0.06 }, { rot: 0.06, duration: 0.045, yoyo: true, repeat: 5, onComplete: () => void (a.rot = 0) });
        }
        this.hooks.sfx('reject');
        this.hooks.haptic('warning');
        break;
      }
      case 'clear':
        this.runClear(op);
        break;
      case 'obstacle': {
        const x = this.cx(op.cell);
        const y = this.cy(op.cell);
        const c = this.l.cell;
        if (op.kind === 'ice') {
          this.iceLeft[op.cell] = op.left;
          this.fx.burst('cascade', 6, { x, y, key: 'wedge', tint: num('cream-50'), speed: [c * 1.5, c * 4], gravity: c * 14, life: [260, 420], size: [c * 0.2, c * 0.36], radius: c * 0.2 });
        } else if (op.kind === 'chain') {
          this.chainLeft[op.cell] = op.left;
          this.fx.burst('cascade', 6, { x, y, key: 'spark', tint: num('cream-50'), speed: [c * 2, c * 5], life: [200, 360], size: [c * 0.2, c * 0.4] });
        } else {
          this.crateLeft[op.cell] = op.left;
          this.fx.burst('cascade', 6, { x, y, key: 'wedge', tint: num('brass-500'), speed: [c * 2, c * 5], gravity: c * 16, life: [280, 460], size: [c * 0.22, c * 0.4] });
          if (op.left === 0) {
            const p = this.take(op.id);
            if (p) gsap.to(p, { sx: 0, sy: 0, alpha: 0, duration: T.clearShrink / 1000, ease: 'back.in(2)', onComplete: () => this.free(p) });
          }
        }
        this.refreshOverlay(op.cell);
        break;
      }
      case 'birth': {
        const p = this.make(op.id, op.cell, op.code);
        const c = this.l.cell;
        const d = op.dur / 1000;
        if (this.mode === 'reduced') {
          p.alpha = 0;
          gsap.to(p, { alpha: 1, duration: d });
        } else {
          p.sx = p.sy = 0;
          gsap.to(p, { sx: 1.2, sy: 1.2, duration: d * 0.5, ease: 'power2.out' });
          gsap.to(p, { sx: 1, sy: 1, duration: d * 0.5, delay: d * 0.5, ease: 'power2.inOut' });
          this.flash(p.x, p.y, c * 2.2, num('cream-50'), 80);
          // Блик по бонусу, 200 мс.
          const shine = this.fx.glow('spark', p.x - c * 0.3, p.y - c * 0.3, c * 0.9, c * 0.9, WHITE, 0);
          gsap.to(shine, { alpha: 0.9, x: p.x + c * 0.3, y: p.y + c * 0.3, duration: 0.2, delay: d, ease: 'sine.inOut', onComplete: () => this.fx.release(shine) });
        }
        this.hooks.sfx('birth');
        this.hooks.haptic('medium');
        break;
      }
      case 'fall':
        this.runFall(op);
        break;
      case 'bonus':
        this.runBonus(op);
        break;
      case 'combo':
        this.runCombo(op);
        break;
      case 'retexture': {
        const p = this.byId.get(op.id) ?? this.make(op.id, op.cell, op.code);
        p.code = op.code;
        p.s.texture = this.tex(keyOf(op.code));
        if (op.flash && this.mode !== 'reduced') {
          this.flash(p.x, p.y, this.l.cell * 1.6, num('cream-50'), 120);
          gsap.fromTo(p, { sx: 1.25, sy: 1.25 }, { sx: 1, sy: 1, duration: 0.15, ease: 'power2.out' });
        }
        break;
      }
      case 'discharge':
        this.runDischarge(op);
        break;
      case 'acorn': {
        const p = this.take(op.id);
        if (p) gsap.to(p, { y: p.y + this.l.cell * 0.8, alpha: 0, sx: 0.6, sy: 0.6, duration: op.dur / 1000, ease: 'power2.in', onComplete: () => this.free(p) });
        this.hooks.sfx('spark');
        break;
      }
      case 'shuffle': {
        const half = op.dur / 2000;
        this.hooks.shuffle(op.free);
        for (const item of op.items) {
          const p = this.byId.get(item.id) ?? this.make(item.id, item.cell, item.code);
          if (item.fresh) p.sx = p.sy = 0;
          gsap.to(p, {
            sx: 0,
            sy: 0,
            rot: this.mode === 'reduced' ? 0 : Math.PI,
            duration: half,
            ease: 'power2.in',
            onComplete: () => {
              p.code = item.code;
              p.s.texture = this.tex(keyOf(item.code));
              p.rot = 0;
              gsap.to(p, { sx: 1, sy: 1, duration: half, ease: 'back.out(1.6)' });
            },
          });
        }
        this.hooks.sfx('swap');
        break;
      }
      case 'reset': {
        for (const p of this.byId.values()) this.free(p);
        this.byId.clear();
        this.iceLeft = Int8Array.from(op.ice);
        this.crateLeft = Int8Array.from(op.crates);
        this.chainLeft = Int8Array.from(op.chains);
        for (let i = 0; i < op.pieces.length; i++) {
          if (op.pieces[i] !== EMPTY) {
            const p = this.make(op.ids[i], i, op.pieces[i]);
            p.alpha = 0;
            gsap.to(p, { alpha: 1, duration: op.dur / 1000 });
          }
          this.refreshOverlay(i);
        }
        this.hooks.sfx('swap');
        break;
      }
      case 'cascade':
        this.hooks.note(op.step);
        this.hooks.cascade(op.step);
        break;
      case 'label':
        this.hooks.label(op.step, this.cx(op.cell), this.cy(op.cell));
        break;
      case 'shake':
        this.fx.shake(op.spec);
        break;
      case 'hitPause': {
        // Пауза удара — остановка кадра: замирают и анимации, и частицы.
        gsap.globalTimeline.pause();
        this.fx.frozen = true;
        window.setTimeout(() => {
          this.fx.frozen = false;
          gsap.globalTimeline.resume();
        }, op.dur / Math.max(0.01, gsap.globalTimeline.timeScale()));
        break;
      }
      case 'hud':
        this.hooks.hud(op.ev);
        break;
      case 'salute':
        this.runSalute(op.dur);
        break;
      case 'end':
        break;
    }
  }

  /** Местная вспышка на клетке (спрайт «вспышка» из набора частиц). */
  private flash(x: number, y: number, size: number, tint: number, ms: number): void {
    const s = this.fx.glow('flash', x, y, size * 0.4, size * 0.4, tint, 0.9);
    const k = size / 128;
    gsap.to(s.scale, { x: k, y: k, duration: ms / 1000, ease: 'power2.out' });
    gsap.to(s, { alpha: 0, duration: (ms / 1000) * 1.6, ease: 'power1.in', onComplete: () => this.fx.release(s) });
  }

  /** Луч: растянутая «вспышка» от точки до точки; растёт от начала. */
  private beam(x1: number, y1: number, x2: number, y2: number, thick: number, tint: number, growMs: number, holdMs: number, alpha = 1): void {
    const len = Math.hypot(x2 - x1, y2 - y1);
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const s = this.fx.glow('flash', x1, y1, 1, thick, tint, alpha, angle);
    const grow = growMs / 1000;
    gsap.to(s, { x: (x1 + x2) / 2, y: (y1 + y2) / 2, duration: grow, ease: 'power2.out' });
    gsap.to(s.scale, { x: (len * 1.15) / 128, duration: grow, ease: 'power2.out' });
    gsap.to(s, { alpha: 0, duration: 0.12, delay: grow + holdMs / 1000, onComplete: () => this.fx.release(s) });
  }

  private runClear(op: Extract<Op, { k: 'clear' }>): void {
    const p = this.take(op.id);
    const x = this.cx(op.cell);
    const y = this.cy(op.cell);
    const c = this.l.cell;
    const tint = tokenTint(op.piece);
    const rate = op.dur / (T.clearGrow + T.clearShrink);
    if (p) {
      if (op.fade) gsap.to(p, { alpha: 0, duration: op.dur / 1000, onComplete: () => this.free(p) });
      else if (op.to >= 0 && op.to !== op.cell) {
        // Создание бонуса: фишки ряда слетаются в одну клетку.
        gsap.to(p, { x: this.cx(op.to), y: this.cy(op.to), sx: 0.5, sy: 0.5, alpha: 0.2, duration: (T.merge / 1000) * rate, ease: 'power2.in', onComplete: () => this.free(p) });
      } else {
        gsap.to(p, { sx: 1.25, sy: 1.25, duration: (T.clearGrow / 1000) * rate, ease: 'power1.out' });
        gsap.to(p, { sx: 0, sy: 0, duration: (T.clearShrink / 1000) * rate, delay: (T.clearGrow / 1000) * rate, ease: 'back.in(2)', onComplete: () => this.free(p) });
      }
    }
    const step = Math.min(5, op.step);
    if (this.mode !== 'reduced') this.flash(x, y, c * 1.5 * (1 + 0.08 * step), this.mode === 'light' ? WHITE : tint, T.clearGrow + 60);
    this.fx.burst('cascade', chipParticles(op.step), {
      x,
      y,
      key: SHARD[tokenName(op.piece)],
      tint,
      speed: [c * 1.6, c * 4.4],
      gravity: c * 9,
      life: [300, 520],
      size: [c * 0.2, c * 0.4],
      radius: c * 0.15,
    });
  }

  private runFall(op: Extract<Op, { k: 'fall' }>): void {
    const last = op.path[op.path.length - 1];
    const c = this.l.cell;
    let p = this.byId.get(op.id);
    const spawned = op.from < 0;
    if (!p) {
      p = this.make(op.id, op.path[0], op.code);
      if (spawned) {
        p.y = this.cy(op.path[0]) + op.from * c;
        p.alpha = 0;
      }
    }
    const piece = p;
    piece.cell = last;
    const xs = op.path.map((cell) => this.cx(cell));
    const ys = op.path.map((cell) => this.cy(cell));
    const col = op.path[0] % this.cols;
    const topY = this.l.board.y + this.topRow[col] * c;
    const reduced = this.mode === 'reduced';
    gsap.to(piece, {
      keyframes: { x: [piece.x, ...xs], y: [piece.y, ...ys], easeEach: 'none' },
      duration: op.dur / 1000,
      ease: reduced ? 'power2.out' : 'power2.in',
      overwrite: 'auto',
      onUpdate: () => {
        // Фишка появляется из-за верхнего края поля: над ним она не видна.
        if (spawned) piece.alpha = Math.max(0, Math.min(1, (piece.y - (topY - c * 0.3)) / (c * 0.5)));
      },
      onComplete: () => {
        piece.alpha = 1;
        piece.x = this.cx(last);
        piece.y = this.cy(last);
        this.hooks.sfx('land');
        if (reduced) return;
        // Приземление: сплющивание 1,12 × 0,88 и пружина.
        piece.sx = 1.12;
        piece.sy = 0.88;
        gsap.to(piece, { sx: 1, sy: 1, duration: T.land / 1000, ease: 'elastic.out(1.1, 0.4)' });
      },
    });
  }

  private lineEnds(cells: readonly number[]): { x1: number; y1: number; x2: number; y2: number } {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const cell of cells) {
      minX = Math.min(minX, this.cx(cell));
      maxX = Math.max(maxX, this.cx(cell));
      minY = Math.min(minY, this.cy(cell));
      maxY = Math.max(maxY, this.cy(cell));
    }
    return { x1: minX, y1: minY, x2: maxX, y2: maxY };
  }

  /** Неподвижный кадр для режима «меньше движения»: яркий контур зоны удара. */
  private still(cells: readonly number[], ms: number): void {
    this.showZone(cells);
    gsap.delayedCall(ms / 1000, () => this.showZone(null));
  }

  private rocketFlight(p: Piece | null, x: number, y: number, horizontal: boolean, cells: readonly number[], dur: number, count: number): void {
    const c = this.l.cell;
    const e = this.lineEnds(cells.filter((cell) => (horizontal ? Math.abs(this.cy(cell) - y) < 1 : Math.abs(this.cx(cell) - x) < 1)));
    const gold = num('brass-500');
    const ends: [number, number][] = horizontal ? [[e.x1 - c * 0.5, y], [e.x2 + c * 0.5, y]] : [[x, e.y1 - c * 0.5], [x, e.y2 + c * 0.5]];
    ends.forEach(([tx, ty], i) => {
      // Прямой след из «клиньев» — у ракет следы прямые, у разряда лучи ломаные.
      this.beam(x, y, tx, ty, c * 0.55, num('cream-50'), dur, 40, 0.9);
      this.fx.burst('bonus', count / 2, { x, y, x2: tx, y2: ty, key: 'wedge', tint: gold, speed: [c * 0.4, c * 1.6], life: [220, 420], size: [c * 0.24, c * 0.44] });
      const head = this.fx.glow('wedge', x, y, c * 0.7, c * 0.7, WHITE, 1, Math.atan2(ty - y, tx - x) + Math.PI / 2);
      gsap.to(head, { x: tx, y: ty, duration: dur / 1000, ease: 'power1.in', onComplete: () => {
        this.fx.release(head);
        // Искры на концах, 120 мс.
        this.flash(tx, ty, c * 1.4, gold, 120);
      } });
      void i;
    });
    if (p) gsap.to(p, { alpha: 0, sx: 0.4, sy: 0.4, duration: 0.08, onComplete: () => this.free(p) });
  }

  private ring(x: number, y: number, size: number, dur: number, tint: number): void {
    const s = this.fx.glow('ring', x, y, size * 0.2, size * 0.2, tint, 1);
    const k = size / 128;
    gsap.to(s.scale, { x: k, y: k, duration: dur / 1000, ease: 'power2.out' });
    gsap.to(s, { alpha: 0, duration: 0.15, delay: dur / 1000, onComplete: () => this.fx.release(s) });
  }

  private runBonus(op: Extract<Op, { k: 'bonus' }>): void {
    const p = this.take(op.id);
    const x = this.cx(op.cell);
    const y = this.cy(op.cell);
    const c = this.l.cell;
    const w = op.windup / 1000;
    const gold = num('brass-500');
    if (this.mode === 'reduced') {
      this.still(op.cells, op.dur);
      if (p) gsap.to(p, { alpha: 0, duration: op.dur / 1000, onComplete: () => this.free(p) });
      this.hooks.sfx(op.bonus === 'bomb' ? 'bomb' : op.bonus === 'rainbow' ? 'rainbow' : 'rocket');
      return;
    }
    const strike = (fn: () => void): void => void gsap.delayedCall(w, fn);
    const bonus: BonusPiece = op.bonus;
    if (bonus === 'rocketH' || bonus === 'rocketV') {
      // Замах: сжатие 100 мс.
      if (p && w > 0) gsap.to(p, { sx: 1.25, sy: 0.75, duration: w, ease: 'power2.out' });
      strike(() => {
        this.hooks.sfx('rocket');
        this.hooks.haptic('medium');
        this.rocketFlight(p, x, y, bonus === 'rocketH', op.cells, op.dur, PARTICLES.rocket);
      });
    } else if (bonus === 'bomb') {
      // Замах: раздувание до 1,3 за 100 мс.
      if (p && w > 0) gsap.to(p, { sx: 1.3, sy: 1.3, duration: w, ease: 'power2.out' });
      strike(() => {
        this.hooks.sfx('bomb');
        this.hooks.haptic('heavy');
        if (p) this.free(p);
        this.ring(x, y, c * 3.2, op.dur, num('cream-50'));
        this.flash(x, y, c * 2.6, gold, 140);
        // Последействие: дым-«капли».
        this.fx.burst('bonus', PARTICLES.bomb, { x, y, key: 'drop', tint: num('cream-50'), speed: [c * 1.5, c * 5], gravity: -c * 2, life: [300, 560], size: [c * 0.24, c * 0.5], radius: c * 0.4 });
      });
    } else {
      // Радуга: подъём и вращение, затем дуги к каждой фишке цвета по очереди.
      if (p && w > 0) gsap.to(p, { y: y - c * 0.2, rot: Math.PI, sx: 1.2, sy: 1.2, duration: w, ease: 'power2.out' });
      strike(() => {
        this.hooks.sfx('rainbow');
        this.hooks.haptic('medium');
        const targets = op.cells.filter((cell) => cell !== op.cell);
        const gap = Math.min(T.arcStep, op.dur / Math.max(1, targets.length));
        const per = Math.max(1, Math.min(PARTICLES.rainbowPerChip, Math.floor(PARTICLES.rainbowMax / Math.max(1, targets.length))));
        targets.forEach((cell, i) => {
          gsap.delayedCall((gap * i) / 1000, () => {
            this.beam(x, y, this.cx(cell), this.cy(cell), c * 0.3, num('cream-50'), 40, 30, 0.9);
            this.fx.burst('bonus', per, { x: this.cx(cell), y: this.cy(cell), key: 'spark', tint: gold, speed: [c, c * 3], life: [200, 360], size: [c * 0.2, c * 0.4] });
          });
        });
        if (p) gsap.to(p, { alpha: 0, sx: 1.5, sy: 1.5, duration: (op.dur + 120) / 1000, ease: 'power1.in', onComplete: () => this.free(p) });
      });
    }
  }

  private runCombo(op: Extract<Op, { k: 'combo' }>): void {
    const a = this.take(op.idA);
    const b = this.take(op.idB);
    const x = this.cx(op.cell);
    const y = this.cy(op.cell);
    const c = this.l.cell;
    const w = op.windup / 1000;
    const gold = num('brass-500');
    // Второй бонус втягивается в клетку удара.
    if (b) gsap.to(b, { x, y, alpha: 0, duration: Math.max(0.05, w), onComplete: () => this.free(b) });
    if (this.mode === 'reduced') {
      this.still(op.cells, op.dur);
      if (a) gsap.to(a, { alpha: 0, duration: op.dur / 1000, onComplete: () => this.free(a) });
      this.hooks.sfx('bomb');
      return;
    }
    if (a) gsap.to(a, { sx: 1.5, sy: 1.5, duration: Math.max(0.05, w), ease: 'power2.out' });
    gsap.delayedCall(w, () => {
      this.hooks.haptic('heavy');
      if (op.combo === 'rocketRocket') {
        this.hooks.sfx('rocket');
        this.rocketFlight(null, x, y, true, op.cells, op.dur, PARTICLES.rocketRocket / 2);
        this.rocketFlight(null, x, y, false, op.cells, op.dur, PARTICLES.rocketRocket / 2);
      } else if (op.combo === 'rocketBomb') {
        this.hooks.sfx('rocket');
        this.hooks.sfx('bomb');
        for (const d of [-1, 0, 1]) {
          this.rocketFlight(null, x, y + d * c, true, op.cells, op.dur, PARTICLES.rocketBomb / 6);
          this.rocketFlight(null, x + d * c, y, false, op.cells, op.dur, PARTICLES.rocketBomb / 6);
        }
      } else if (op.combo === 'bombBomb') {
        this.hooks.sfx('bomb');
        this.ring(x, y, c * 5.2, op.dur, num('cream-50'));
        this.flash(x, y, c * 4, gold, 160);
        this.fx.burst('bonus', PARTICLES.bombBomb, { x, y, key: 'drop', tint: num('cream-50'), speed: [c * 2, c * 7], gravity: -c * 2, life: [320, 600], size: [c * 0.26, c * 0.54], radius: c * 0.8 });
      } else {
        this.hooks.sfx('rainbow');
        this.ring(x, y, c * 3, op.dur, gold);
        const per = Math.max(1, Math.floor(PARTICLES.rainbowBonus / Math.max(1, op.cells.length)));
        for (const cell of op.cells) {
          this.beam(x, y, this.cx(cell), this.cy(cell), c * 0.26, num('cream-50'), 80, 40, 0.8);
          this.fx.burst('bonus', per, { x: this.cx(cell), y: this.cy(cell), key: 'spark', tint: gold, speed: [c, c * 3], life: [200, 380], size: [c * 0.2, c * 0.4] });
        }
      }
      if (a) gsap.to(a, { alpha: 0, duration: 0.1, onComplete: () => this.free(a) });
    });
  }

  private runDischarge(op: Extract<Op, { k: 'discharge' }>): void {
    const x = this.cx(op.center);
    const y = this.cy(op.center);
    const c = this.l.cell;
    const w = op.windup / 1000;
    const violet = num('violet-500');
    const core = num('cream-50');
    this.hooks.discharge(op.kind);
    this.hooks.sfx('discharge');
    this.hooks.haptic('heavy');
    this.setHot([]);
    // Перед разрядом — контур зоны.
    this.showZone(op.cells);
    if (this.mode === 'reduced') {
      gsap.delayedCall(w, () => this.showZone(null));
      return;
    }
    const total = w + (op.dur + T.after) / 1000;
    // Только у разряда поле темнеет на 30%.
    gsap.to(this.stage.dim, { alpha: 0.3, duration: w, ease: 'power1.out' });
    gsap.to(this.stage.dim, { alpha: 0, duration: T.after / 1000, delay: w + op.dur / 1000 });
    gsap.delayedCall(total, () => this.showZone(null));
    if (op.kind === 'lightning') {
      // Замах: искра бежит от шкалы к фишке.
      const from = this.hooks.gauge();
      const runner = this.fx.glow('spark', from.x, from.y, c * 1.1, c * 1.1, core, 1);
      gsap.to(runner, { x, y, duration: w, ease: 'power2.in', onComplete: () => this.fx.release(runner) });
      gsap.delayedCall(w, () => {
        const e = this.lineEnds(op.cells);
        const grow = (T.lightningGrow * op.dur) / T.strike;
        const arms: [number, number][] = [[e.x1 - c * 0.5, y], [e.x2 + c * 0.5, y], [x, e.y1 - c * 0.5], [x, e.y2 + c * 0.5]];
        for (const [tx, ty] of arms) {
          // Крест из двух лучей, каждый растёт от центра за 180 мс: фиолетовый ореол и светлое ядро.
          this.beam(x, y, tx, ty, c * 0.9, violet, grow, op.dur - grow, 0.9);
          this.beam(x, y, tx, ty, c * 0.34, core, grow, op.dur - grow, 1);
        }
        // Изломы: лучи ломаные, как молния.
        op.cells.forEach((cell, i) => {
          if (cell === op.center) return;
          const px = this.cx(cell);
          const py = this.cy(cell);
          const far = Math.max(Math.abs(px - x), Math.abs(py - y)) / c;
          const along = Math.abs(px - x) > 1 ? 0 : Math.PI / 2;
          gsap.delayedCall((grow / 1000) * Math.min(1, far / Math.max(this.cols, this.rows)), () => {
            const kink = this.fx.glow('flash', px, py, c * 1.5, c * 0.3, core, 1, along + (i % 2 === 0 ? 0.42 : -0.42));
            gsap.to(kink, { alpha: 0, duration: 0.14, delay: 0.06, onComplete: () => this.fx.release(kink) });
          });
        });
        this.flash(x, y, c * 2.4, core, 160);
        // Последействие: тонкие «искры» вдоль линий.
        this.fx.burst('discharge', PARTICLES.lightning / 2, { x: e.x1, y, x2: e.x2, y2: y, key: 'spark', tint: violet, speed: [c * 0.3, c * 1.6], life: [260, 480], size: [c * 0.2, c * 0.42] });
        this.fx.burst('discharge', PARTICLES.lightning / 2, { x, y: e.y1, x2: x, y2: e.y2, key: 'spark', tint: core, speed: [c * 0.3, c * 1.6], life: [260, 480], size: [c * 0.2, c * 0.42] });
      });
    } else if (op.kind === 'flash') {
      // Замах: фишки нужного цвета подсвечиваются.
      const rings = op.cells.map((cell) => {
        const r = this.fx.glow('ring', this.cx(cell), this.cy(cell), c * 1.2, c * 1.2, violet, 0);
        gsap.to(r, { alpha: 1, duration: w });
        return r;
      });
      gsap.delayedCall(w, () => {
        const gap = Math.min(T.arcStep, op.dur / Math.max(1, op.cells.length));
        const per = Math.max(1, Math.min(PARTICLES.flashPerChip, Math.floor(PARTICLES.flashMax / Math.max(1, op.cells.length))));
        // Дуги перескакивают с фишки на фишку.
        op.cells.forEach((cell, i) => {
          gsap.delayedCall((gap * i) / 1000, () => {
            const px = i === 0 ? x : this.cx(op.cells[i - 1]);
            const py = i === 0 ? y : this.cy(op.cells[i - 1]);
            this.beam(px, py, this.cx(cell), this.cy(cell), c * 0.36, core, 30, 40, 1);
            this.fx.burst('discharge', per, { x: this.cx(cell), y: this.cy(cell), key: 'spark', tint: violet, speed: [c, c * 3], life: [200, 380], size: [c * 0.2, c * 0.4] });
          });
        });
        // Последействие: фишки гаснут одной волной.
        for (const r of rings) gsap.to(r, { alpha: 0, duration: T.after / 1000, delay: op.dur / 1000, onComplete: () => this.fx.release(r) });
      });
    } else {
      // Вихрь: закрашенный круг радиусом 2,5 клетки со спиралью в два витка; затем капли падают вниз.
      gsap.to(this.stage.dim, { alpha: 0.45, duration: w, overwrite: true });
      gsap.to(this.stage.dim, { alpha: 0, duration: T.after / 1000, delay: w + op.dur / 1000 });
      gsap.delayedCall(w, () => {
        const disc = this.fx.glow('flash', x, y, c * 2, c * 2, violet, 0.9);
        gsap.to(disc.scale, { x: (c * 6.5) / 128, y: (c * 6.5) / 128, duration: op.dur / 1000, ease: 'power2.out' });
        gsap.to(disc, { rotation: Math.PI, alpha: 0, duration: (op.dur + T.after) / 1000, ease: 'power1.in', onComplete: () => this.fx.release(disc) });
        const turns = 2;
        const n = 14;
        for (let i = 0; i < n; i++) {
          const f = (i + 1) / n;
          const a0 = f * turns * Math.PI * 2;
          const r = f * c * 2.5;
          const w0 = this.fx.glow('wedge', x + Math.cos(a0) * r, y + Math.sin(a0) * r, c * 0.5, c * 0.5, core, 1, a0);
          const spin = { a: a0 };
          gsap.to(spin, { a: a0 + Math.PI, duration: op.dur / 1000, ease: 'power1.out', onUpdate: () => {
            w0.position.set(x + Math.cos(spin.a) * r, y + Math.sin(spin.a) * r);
            w0.rotation = spin.a + Math.PI / 2;
          }, onComplete: () => this.fx.release(w0) });
        }
        this.fx.burst('discharge', PARTICLES.vortex, { x, y, key: 'drop', tint: violet, speed: [c * 0.4, c * 1.6], angle: [Math.PI * 0.3, Math.PI * 0.7], gravity: c * 12, life: [320, 560], size: [c * 0.22, c * 0.44], radius: c * 2.5 });
      });
    }
  }

  /** Салют победы: 120 частиц несколькими залпами над полем. */
  private runSalute(dur: number): void {
    const b = this.l.board;
    const c = this.l.cell;
    const tints = [num('lime-400'), num('cream-50'), num('brass-500'), num('violet-500')];
    const bursts = 4;
    this.hooks.sfx('win');
    this.hooks.haptic('success');
    for (let i = 0; i < bursts; i++) {
      gsap.delayedCall((dur / 1000 / (bursts + 1)) * i, () => {
        const x = b.x + b.w * (0.2 + 0.6 * ((i * 0.37 + 0.15) % 1));
        const y = b.y + b.h * (0.2 + 0.4 * ((i * 0.61 + 0.3) % 1));
        if (this.mode !== 'reduced') this.flash(x, y, c * 3, tints[i % tints.length], 160);
        this.fx.burst('discharge', PARTICLES.salute / bursts, { x, y, key: i % 2 === 0 ? 'spark' : 'wedge', tint: tints[i % tints.length], speed: [c * 2, c * 6], gravity: c * 7, life: [500, 900], size: [c * 0.24, c * 0.5] });
      });
    }
  }
}
