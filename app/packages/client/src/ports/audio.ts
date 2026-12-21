// Звук: эффекты собственным синтезом Web Audio, без файлов и без музыки. Запуск — по первому касанию.
import { cascadeNote } from '../core/notes';

export type SfxName =
  | 'tap'
  | 'swap'
  | 'reject'
  | 'land'
  | 'birth'
  | 'rocket'
  | 'bomb'
  | 'rainbow'
  | 'discharge'
  | 'win'
  | 'lose'
  | 'button'
  | 'spark'
  | 'coin'
  | 'full';

type Wave = OscillatorType;

export class Sfx {
  enabled = true;
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private lastLand = 0;

  /** Вызывается из обработчика первого касания: до него браузер звук не даёт. */
  unlock(): void {
    try {
      if (!this.ctx) {
        const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctor) return;
        this.ctx = new Ctor();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.5;
        this.master.connect(this.ctx.destination);
        const len = Math.floor(this.ctx.sampleRate * 0.6);
        this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const data = this.noiseBuffer.getChannelData(0);
        let seed = 22222;
        for (let i = 0; i < len; i++) {
          seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
          data[i] = (seed / 2147483648 - 1) * 0.9;
        }
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume();
    } catch {
      this.ctx = null;
    }
  }

  /** Страница ушла в фон — звук останавливается. */
  suspend(on: boolean): void {
    if (!this.ctx) return;
    try {
      if (on) void this.ctx.suspend();
      else void this.ctx.resume();
    } catch {
      /* контекст закрыт */
    }
  }

  private tone(freq: number, dur: number, wave: Wave, gain: number, delay = 0, slideTo = 0): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo > 0) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  private noise(dur: number, gain: number, type: BiquadFilterType, from: number, to: number, delay = 0): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.noiseBuffer) return;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(from, t);
    filter.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter).connect(g).connect(this.master);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  /** Исчезновение: нота лестницы пентатоники по ступени каскада. */
  clear(step: number): void {
    if (!this.enabled || !this.ctx) return;
    const f = cascadeNote(step);
    this.tone(f, 0.22, 'triangle', 0.5);
    this.tone(f * 2, 0.12, 'sine', 0.18, 0.01);
  }

  play(name: SfxName): void {
    if (!this.enabled || !this.ctx) return;
    switch (name) {
      case 'tap':
        this.tone(660, 0.05, 'sine', 0.25);
        break;
      case 'button':
        this.tone(520, 0.06, 'triangle', 0.3, 0, 390);
        break;
      case 'swap':
        this.tone(420, 0.09, 'triangle', 0.3, 0, 640);
        break;
      case 'reject':
        this.tone(190, 0.1, 'square', 0.16, 0, 150);
        this.tone(170, 0.12, 'square', 0.16, 0.14, 120);
        break;
      case 'land': {
        const now = this.ctx.currentTime;
        if (now - this.lastLand < 0.06) return;
        this.lastLand = now;
        this.tone(130, 0.07, 'sine', 0.3, 0, 70);
        break;
      }
      case 'birth':
        [523.25, 659.25, 783.99].forEach((f, i) => this.tone(f, 0.12, 'triangle', 0.3, i * 0.05));
        break;
      case 'rocket':
        this.noise(0.28, 0.35, 'bandpass', 500, 4000);
        this.tone(220, 0.26, 'sawtooth', 0.12, 0, 880);
        break;
      case 'bomb':
        this.noise(0.4, 0.6, 'lowpass', 1400, 120);
        this.tone(90, 0.35, 'sine', 0.6, 0, 40);
        break;
      case 'rainbow':
        [523.25, 587.33, 659.25, 783.99, 880, 1046.5].forEach((f, i) => this.tone(f, 0.1, 'sine', 0.28, i * 0.04));
        break;
      case 'discharge':
        // Пик звука — на 200 мс от начала события (замах 120 + пауза 80).
        this.tone(300, 0.2, 'sawtooth', 0.08, 0, 1400);
        this.noise(0.3, 0.7, 'highpass', 5000, 600, 0.2);
        this.tone(1400, 0.32, 'sawtooth', 0.3, 0.2, 70);
        this.tone(70, 0.4, 'sine', 0.5, 0.2, 40);
        break;
      case 'full':
        this.tone(659.25, 0.12, 'triangle', 0.3);
        this.tone(987.77, 0.2, 'triangle', 0.3, 0.1);
        break;
      case 'win':
        [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this.tone(f, 0.3, 'triangle', 0.35, i * 0.11));
        break;
      case 'lose':
        this.tone(392, 0.3, 'triangle', 0.3, 0, 370);
        this.tone(311.13, 0.45, 'triangle', 0.3, 0.26, 277);
        break;
      case 'spark':
        this.tone(1318.5, 0.25, 'sine', 0.35);
        this.tone(1975.5, 0.3, 'sine', 0.15, 0.02);
        break;
      case 'coin':
        this.tone(1568, 0.07, 'square', 0.1);
        break;
    }
  }
}
