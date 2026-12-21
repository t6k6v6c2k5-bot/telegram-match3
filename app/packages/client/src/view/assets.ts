// Картинки игры: адреса с отпечатком содержимого и загрузка с раскодированием вне главного потока.
import meta from '../assetMeta.json';

const urls = import.meta.glob('../../public/assets/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;

export type AssetName = keyof typeof meta;

export interface AssetInfo {
  w: number;
  h: number;
  /** Рамка непрозрачной части: [слева, сверху, справа, снизу]. */
  box: number[];
  kind: string;
}

export function assetInfo(name: AssetName): AssetInfo {
  return meta[name];
}

export function assetUrl(name: AssetName): string {
  const url = urls['../../public/assets/' + name + '.webp'];
  if (!url) throw new Error('no asset ' + name);
  return url;
}

const blobs = new Map<string, Promise<Blob>>();

function blob(name: AssetName): Promise<Blob> {
  let p = blobs.get(name);
  if (!p) {
    p = fetch(assetUrl(name)).then((r) => {
      if (!r.ok) throw new Error('asset ' + name + ': ' + r.status);
      return r.blob();
    });
    blobs.set(name, p);
  }
  return p;
}

/** Заранее скачивает файлы (сжатые; раскодируются они при сборке атласа). */
export function preload(names: readonly AssetName[]): Promise<unknown> {
  return Promise.all(names.map(blob));
}

/** Раскодированная картинка; тот, кто взял, обязан вызвать close() сразу после отрисовки в атлас. */
export async function decode(name: AssetName): Promise<ImageBitmap> {
  return createImageBitmap(await blob(name));
}
