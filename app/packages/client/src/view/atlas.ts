// Атласы (ТЗ 8.6): фишки, бонусы и препятствия — в одном; световые эффекты — во втором.
// Собираются на устройстве под точный размер клетки, поэтому промежуточные уровни текстур не нужны.
import { Rectangle, Texture } from 'pixi.js';
import { decode, assetInfo, type AssetName } from './assets';
import { FONT_DISPLAY, hex, rgba, tokenName, TOK } from '../core/tokens';

export type PieceKey =
  | 't1' | 't2' | 't3' | 't4' | 't5' | 't6'
  | 'rocket' | 'bomb' | 'rainbow' | 'acorn' | 'crate' | 'ice' | 'chain' | 'n1' | 'n2';

export type GlowKey = 'spark' | 'wedge' | 'drop' | 'ring' | 'flash';

export interface Atlas<K extends string> {
  textures: Record<K, Texture>;
  /** Сторона ячейки атласа в пикселях. */
  slot: number;
  base: Texture;
  destroy(): void;
}

const GRID = 4;
const PAD = 2;

function fit(ctx: CanvasRenderingContext2D, bmp: ImageBitmap, name: AssetName, x: number, y: number, size: number, share: number): void {
  const [l, t, r, b] = assetInfo(name).box;
  const sw = r - l;
  const sh = b - t;
  const k = (size * share) / Math.max(sw, sh);
  const dw = sw * k;
  const dh = sh * k;
  ctx.drawImage(bmp, l, t, sw, sh, x + (size - dw) / 2, y + (size - dh) / 2, dw, dh);
}

function finish<K extends string>(canvas: HTMLCanvasElement, keys: readonly K[], slot: number, cols: number): Atlas<K> {
  const base = Texture.from(canvas);
  base.source.autoGenerateMipmaps = false;
  base.source.scaleMode = 'linear';
  const textures = {} as Record<K, Texture>;
  keys.forEach((key, i) => {
    const frame = new Rectangle((i % cols) * (slot + PAD) + 1, Math.floor(i / cols) * (slot + PAD) + 1, slot, slot);
    textures[key] = new Texture({ source: base.source, frame });
  });
  return {
    textures,
    slot,
    base,
    destroy: () => {
      for (const key of keys) textures[key].destroy(false);
      base.destroy(true);
    },
  };
}

const PIECE_KEYS: readonly PieceKey[] = ['t1', 't2', 't3', 't4', 't5', 't6', 'rocket', 'bomb', 'rainbow', 'acorn', 'crate', 'ice', 'chain', 'n1', 'n2'];

/** Атлас поля: ячейка = клетка × плотность. Бонусы рисуются на латунной подложке. */
export async function buildPieceAtlas(slot: number): Promise<Atlas<PieceKey>> {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = GRID * (slot + PAD);
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const at = (i: number): [number, number] => [(i % GRID) * (slot + PAD) + 1, Math.floor(i / GRID) * (slot + PAD) + 1];
  const draw = async (i: number, name: AssetName, share: number): Promise<void> => {
    const bmp = await decode(name);
    const [x, y] = at(i);
    fit(ctx, bmp, name, x, y, slot, share);
    bmp.close();
  };
  for (let k = 1; k <= 6; k++) await draw(k - 1, ('token_' + tokenName(k)) as AssetName, 0.88);
  const plate = await decode('ui_plate');
  const bonuses: [number, AssetName, number][] = [
    [6, 'bonus_rocket', 0.74],
    [7, 'bonus_bomb', 0.7],
    [8, 'bonus_rainbow', 0.7],
  ];
  for (const [i, name, share] of bonuses) {
    const [x, y] = at(i);
    fit(ctx, plate, 'ui_plate', x, y, slot, 0.94);
    await draw(i, name, share);
  }
  plate.close();
  await draw(9, 'acorn', 0.84);
  await draw(10, 'crate', 0.94);
  await draw(11, 'ice', 0.98);
  await draw(12, 'chain', 0.96);
  // Число слоёв на льду и ящике — текстом настоящим шрифтом.
  ctx.font = TOK.font.display.weight + ' ' + Math.round(slot * 0.44) + 'px "' + FONT_DISPLAY + '", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  for (const [i, text] of [[13, '1'], [14, '2']] as [number, string][]) {
    const [x, y] = at(i);
    ctx.lineWidth = Math.max(2, slot * 0.1);
    ctx.strokeStyle = rgba('ink-900', 0.8);
    ctx.strokeText(text, x + slot * 0.74, y + slot * 0.74);
    ctx.fillStyle = hex('cream-50');
    ctx.fillText(text, x + slot * 0.74, y + slot * 0.74);
  }
  return finish(canvas, PIECE_KEYS, slot, GRID);
}

const GLOW_KEYS: readonly GlowKey[] = ['spark', 'wedge', 'drop', 'ring', 'flash'];
export const GLOW_SIZE = 128;

/**
 * Атлас света: спрайты сняты на чёрном фоне. Яркость переводится в прозрачность, цвет — в белый:
 * так один и тот же спрайт годится и для сложения света, и для обычного наложения (лёгкая графика).
 */
export async function buildGlowAtlas(): Promise<Atlas<GlowKey>> {
  const slot = GLOW_SIZE;
  const canvas = document.createElement('canvas');
  canvas.width = GLOW_KEYS.length * (slot + PAD);
  canvas.height = slot + PAD;
  const ctx = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
  for (let i = 0; i < GLOW_KEYS.length; i++) {
    const bmp = await decode(('p_' + GLOW_KEYS[i]) as AssetName);
    ctx.drawImage(bmp, 0, 0, bmp.width, bmp.height, i * (slot + PAD) + 1, 1, slot, slot);
    bmp.close();
  }
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = img.data;
  for (let p = 0; p < d.length; p += 4) {
    const light = Math.max(d[p], d[p + 1], d[p + 2]);
    d[p] = d[p + 1] = d[p + 2] = 255;
    d[p + 3] = light < 6 ? 0 : light;
  }
  ctx.putImageData(img, 0, 0);
  return finish(canvas, GLOW_KEYS, slot, GLOW_KEYS.length);
}
