// Telegram Mini App (ТЗ 8.7): перед каждым вызовом проверяются версия и наличие метода;
// вне Telegram все вызовы молча ничего не делают, игра работает в обычном браузере.

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

export type Haptic = 'light' | 'medium' | 'heavy' | 'success' | 'warning' | 'error' | 'select';

export interface TgViewport {
  height: number;
  safeTop: number;
  safeBottom: number;
}

export class Telegram {
  private app: Any | null;
  private backHandler: (() => void) | null = null;
  private backBound = false;

  constructor() {
    const w = window as Any;
    this.app = w.Telegram && w.Telegram.WebApp ? w.Telegram.WebApp : null;
  }

  /** Игра открыта внутри Telegram (а не просто загружен скрипт). */
  get inside(): boolean {
    return !!this.app && typeof this.app.initData === 'string' && this.app.initData.length > 0;
  }

  private can(version: string, owner: Any, method: string): boolean {
    if (!this.app || !owner || typeof owner[method] !== 'function') return false;
    if (typeof this.app.isVersionAtLeast === 'function' && !this.app.isVersionAtLeast(version)) return false;
    return true;
  }

  private call(version: string, owner: Any, method: string, ...args: unknown[]): boolean {
    if (!this.can(version, owner, method)) return false;
    try {
      owner[method](...args);
      return true;
    } catch {
      return false;
    }
  }

  ready(): void {
    this.call('6.0', this.app, 'ready');
  }

  expand(): void {
    this.call('6.0', this.app, 'expand');
  }

  /** false — вызова нет: остаётся плашка «Поверни телефон». */
  lockOrientation(): boolean {
    return this.call('8.0', this.app, 'lockOrientation');
  }

  /** false — вызова нет: остаются touch-action и overscroll-behavior в стилях. */
  disableVerticalSwipes(): boolean {
    return this.call('7.7', this.app, 'disableVerticalSwipes');
  }

  closingConfirmation(on: boolean): void {
    this.call('6.2', this.app, on ? 'enableClosingConfirmation' : 'disableClosingConfirmation');
  }

  /** Кнопка «Назад»: показана везде, кроме главной. */
  back(visible: boolean, handler: (() => void) | null): void {
    this.backHandler = handler;
    const button = this.app ? this.app.BackButton : null;
    if (!this.can('6.1', button, 'show')) return;
    if (!this.backBound && this.call('6.1', button, 'onClick', () => this.backHandler?.())) this.backBound = true;
    this.call('6.1', button, visible ? 'show' : 'hide');
  }

  haptic(kind: Haptic): void {
    const h = this.app ? this.app.HapticFeedback : null;
    if (kind === 'select') this.call('6.1', h, 'selectionChanged');
    else if (kind === 'success' || kind === 'warning' || kind === 'error') this.call('6.1', h, 'notificationOccurred', kind);
    else this.call('6.1', h, 'impactOccurred', kind);
  }

  languageCode(): string | null {
    const user = this.app && this.app.initDataUnsafe ? this.app.initDataUnsafe.user : null;
    return user && typeof user.language_code === 'string' ? user.language_code : null;
  }

  viewport(): TgViewport {
    const a = this.app;
    const stable = a && typeof a.viewportStableHeight === 'number' && a.viewportStableHeight > 0 ? a.viewportStableHeight : 0;
    const inset = (o: Any, side: string): number => (o && typeof o[side] === 'number' ? o[side] : 0);
    const sys = a ? a.safeAreaInset : null;
    const content = a ? a.contentSafeAreaInset : null;
    return {
      height: this.inside && stable > 0 ? stable : window.innerHeight,
      safeTop: inset(sys, 'top') + inset(content, 'top'),
      safeBottom: inset(sys, 'bottom') + inset(content, 'bottom'),
    };
  }

  /** Подписки, после которых вёрстка пересчитывается. */
  onViewport(handler: () => void): void {
    for (const name of ['viewportChanged', 'safeAreaChanged', 'contentSafeAreaChanged', 'fullscreenChanged']) {
      this.call('6.0', this.app, 'onEvent', name, handler);
    }
  }

  /** Страница ушла в фон или вернулась (события Telegram 8.0; visibilitychange слушается отдельно). */
  onActive(handler: (active: boolean) => void): void {
    this.call('8.0', this.app, 'onEvent', 'activated', () => handler(true));
    this.call('8.0', this.app, 'onEvent', 'deactivated', () => handler(false));
  }
}
