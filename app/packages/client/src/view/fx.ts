// Частицы, световые спрайты и тряска. Все спрайты — из заранее созданного запаса (ТЗ 8.6).
import { gsap } from 'gsap';
import { Container, Sprite, type Texture } from 'pixi.js';
import { budgetFor, grantParticles, PARTICLE_CAP, type LiveCounts, type ParticleClass } from '../core/budget';
import { strongestOffset, type ActiveShake, type MotionMode, type ShakeSpec } from '../core/shake';
import { GLOW_SIZE, type GlowKey } from './atlas';

/** Непрозрачность слоя эффектов не выше 0,7 (ТЗ 7.6). */
export const FX_LAYER_ALPHA = 0.7;
const GLOW_POOL = 72;

interface Particle {
  s: Sprite;
  cls: ParticleClass;
  x: number;
  y: number;
  vx: number;
  vy: number;
  g: number;
  life: number;
  max: number;
  size: number;
  spin: number;
  live: boolean;
}

export interface Burst {
  x: number;
  y: number;
  key: GlowKey;
  tint: number;
  /** Скорость, px/с. */
  speed: [number, number];
  /** Сектор разлёта, радианы. */
  angle?: [number, number];
  gravity?: number;
  /** Время жизни, мс. */
  life: [number, number];
  /** Размер, px. */
  size: [number, number];
  /** Разброс точки появления, px. */
  radius?: number;
  /** Разброс вдоль отрезка до (x2, y2). */
  x2?: number;
  y2?: number;
}

export class Fx {
  mode: MotionMode = 'normal';
  frozen = false;
  private parts: Particle[] = [];
  private live: LiveCounts = { discharge: 0, bonus: 0, cascade: 0 };
  private glows: Sprite[] = [];
  private shakes: ActiveShake[] = [];
  private seed = 987654321;

  constructor(
    private glowLayer: Container,
    private partLayer: Container,
    private tex: Record<GlowKey, Texture>,
  ) {
    for (let i = 0; i < PARTICLE_CAP; i++) {
      const s = new Sprite(tex.spark);
      s.anchor.set(0.5);
      s.visible = false;
      partLayer.addChild(s);
      this.parts.push({ s, cls: 'cascade', x: 0, y: 0, vx: 0, vy: 0, g: 0, life: 0, max: 1, size: 8, spin: 0, live: false });
    }
    for (let i = 0; i < GLOW_POOL; i++) {
      const s = new Sprite(tex.flash);
      s.anchor.set(0.5);
      s.visible = false;
      glowLayer.addChild(s);
      this.glows.push(s);
    }
    this.setMode('normal');
  }

  /** Лёгкая графика — без сложения света: белые спрайты обычным наложением (ТЗ 7.7). */
  setMode(mode: MotionMode): void {
    this.mode = mode;
    const blend = mode === 'light' ? 'normal' : 'add';
    for (const p of this.parts) p.s.blendMode = blend;
    for (const g of this.glowLayer.children) (g as Sprite).blendMode = blend;
    this.glowLayer.alpha = FX_LAYER_ALPHA;
    this.partLayer.alpha = FX_LAYER_ALPHA;
  }

  private rnd(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  private between(r: [number, number]): number {
    return r[0] + (r[1] - r[0]) * this.rnd();
  }

  liveCount(): number {
    return this.live.discharge + this.live.bonus + this.live.cascade;
  }

  /** Выпускает частицы в пределах бюджета; возвращает, сколько выдано. */
  burst(cls: ParticleClass, want: number, b: Burst): number {
    const n = grantParticles(cls, want, this.live, budgetFor(this.mode));
    const still = this.mode === 'reduced';
    let made = 0;
    for (const p of this.parts) {
      if (made >= n) break;
      if (p.live) continue;
      const a = b.angle ? this.between(b.angle) : this.rnd() * Math.PI * 2;
      const v = still ? 0 : this.between(b.speed);
      const along = b.x2 !== undefined && b.y2 !== undefined ? this.rnd() : 0;
      const r = (b.radius ?? 0) * Math.sqrt(this.rnd());
      const ra = this.rnd() * Math.PI * 2;
      p.x = b.x + (b.x2 !== undefined ? (b.x2 - b.x) * along : 0) + Math.cos(ra) * r;
      p.y = b.y + (b.y2 !== undefined ? (b.y2 - b.y) * along : 0) + Math.sin(ra) * r;
      p.vx = Math.cos(a) * v;
      p.vy = Math.sin(a) * v;
      p.g = still ? 0 : (b.gravity ?? 0);
      p.max = p.life = this.between(b.life);
      p.size = this.between(b.size);
      p.spin = still ? 0 : (this.rnd() - 0.5) * 8;
      p.cls = cls;
      p.live = true;
      p.s.texture = this.tex[b.key];
      p.s.tint = b.tint;
      p.s.rotation = a;
      p.s.visible = true;
      this.live[cls]++;
      made++;
    }
    return made;
  }

  /** Световой спрайт из запаса; вернуть через release. Запас пуст — отдаётся самый старый. */
  glow(key: GlowKey, x: number, y: number, w: number, h: number, tint: number, alpha = 1, rotation = 0): Sprite {
    const s = this.glows.shift() as Sprite;
    this.glows.push(s);
    gsap.killTweensOf(s);
    gsap.killTweensOf(s.scale);
    s.texture = this.tex[key];
    s.position.set(x, y);
    s.scale.set(w / GLOW_SIZE, h / GLOW_SIZE);
    s.tint = tint;
    s.alpha = alpha;
    s.rotation = rotation;
    s.visible = true;
    return s;
  }

  release(s: Sprite): void {
    s.visible = false;
  }

  shake(spec: ShakeSpec): void {
    this.shakes.push({ spec, start: performance.now() });
  }

  offset(): { x: number; y: number } {
    const now = performance.now();
    this.shakes = this.shakes.filter((s) => now - s.start < s.spec.dur);
    return strongestOffset(this.shakes, now);
  }

  update(dtMs: number): void {
    if (this.frozen) return;
    const dt = dtMs / 1000;
    for (const p of this.parts) {
      if (!p.live) continue;
      p.life -= dtMs;
      if (p.life <= 0) {
        p.live = false;
        p.s.visible = false;
        this.live[p.cls]--;
        continue;
      }
      p.vy += p.g * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const k = p.life / p.max;
      p.s.position.set(p.x, p.y);
      p.s.rotation += p.spin * dt;
      p.s.scale.set((p.size * (0.4 + 0.6 * k)) / GLOW_SIZE);
      p.s.alpha = Math.min(1, k * 2);
    }
  }

  clear(): void {
    for (const p of this.parts) {
      p.live = false;
      p.s.visible = false;
    }
    this.live = { discharge: 0, bonus: 0, cascade: 0 };
    for (const g of this.glows) g.visible = false;
    this.shakes = [];
  }
}
