// Сохранение (ТЗ 8.1): запись { схема, версия движка, номер, время, контрольная сумма, данные }
// в два слота по очереди, чтобы обрыв не оставил половину.

export interface KV {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  del(key: string): Promise<void>;
}

export interface SaveRecord {
  schema: number;
  engine: string;
  seq: number;
  time: number;
  sum: number;
  /** Данные строкой JSON: сумма считается по ней. */
  data: string;
}

/** FNV-1a по кодам знаков; беззнаковое 32-битное. */
export function checksum(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function sumOf(r: Omit<SaveRecord, 'sum'>): number {
  return checksum(r.schema + '|' + r.engine + '|' + r.seq + '|' + r.time + '|' + r.data);
}

export function encodeRecord(schema: number, engine: string, seq: number, time: number, data: unknown): string {
  const base = { schema, engine, seq, time, data: JSON.stringify(data) };
  const record: SaveRecord = { ...base, sum: sumOf(base) };
  return JSON.stringify(record);
}

/** Разбирает запись; null — пусто, не разбирается или не сошлась контрольная сумма. */
export function decodeRecord(text: string | null): SaveRecord | null {
  if (!text) return null;
  try {
    const r = JSON.parse(text) as SaveRecord;
    if (typeof r !== 'object' || r === null) return null;
    if (typeof r.schema !== 'number' || typeof r.seq !== 'number' || typeof r.time !== 'number') return null;
    if (typeof r.engine !== 'string' || typeof r.data !== 'string' || typeof r.sum !== 'number') return null;
    if (sumOf(r) !== r.sum) return null;
    JSON.parse(r.data);
    return r;
  } catch {
    return null;
  }
}

/** Переход «версия N → N+1»: ключ — N. */
export type Migrations = Record<number, (data: unknown) => unknown>;

export interface SlotOptions {
  schema: number;
  engine: string;
  /** Запись от другой версии движка не годится (уровень доигрывается на своём движке). */
  strictEngine: boolean;
  migrations?: Migrations;
}

export interface Loaded<T> {
  data: T;
  seq: number;
  time: number;
  /** Какой слот дал запись: 0 или 1. */
  slot: number;
  /** Сколько слотов оказалось испорчено. */
  broken: number;
}

export class SlotStore<T> {
  private seq = 0;
  /** Сохранение из более новой версии не трогается: писать нельзя. */
  private locked = false;

  constructor(
    private kv: KV,
    private name: string,
    private options: SlotOptions,
  ) {}

  private key(slot: number): string {
    return this.name + (slot === 0 ? '.a' : '.b');
  }

  async load(): Promise<Loaded<T> | null> {
    let best: { r: SaveRecord; slot: number } | null = null;
    let broken = 0;
    for (let slot = 0; slot < 2; slot++) {
      let text: string | null = null;
      try {
        text = await this.kv.get(this.key(slot));
      } catch {
        text = null;
      }
      if (text === null) continue;
      const r = decodeRecord(text);
      if (!r) {
        broken++;
        continue;
      }
      if (r.schema > this.options.schema) {
        this.locked = true;
        continue;
      }
      this.seq = Math.max(this.seq, r.seq);
      if (this.options.strictEngine && r.engine !== this.options.engine) continue;
      if (!best || r.seq > best.r.seq) best = { r, slot };
    }
    if (!best) return null;
    let data: unknown = JSON.parse(best.r.data);
    for (let v = best.r.schema; v < this.options.schema; v++) {
      const step = this.options.migrations?.[v];
      if (!step) return null;
      data = step(data);
    }
    return { data: data as T, seq: best.r.seq, time: best.r.time, slot: best.slot, broken };
  }

  /** Пишет в слот, который старше; второй остаётся целым, если запись оборвётся. */
  async save(data: T, time: number): Promise<void> {
    if (this.locked) return;
    const seq = ++this.seq;
    await this.kv.set(this.key(seq % 2), encodeRecord(this.options.schema, this.options.engine, seq, time, data));
  }

  async clear(): Promise<void> {
    if (this.locked) return;
    await this.kv.del(this.key(0));
    await this.kv.del(this.key(1));
  }
}

export class MemoryKV implements KV {
  map = new Map<string, string>();
  get(key: string): Promise<string | null> {
    return Promise.resolve(this.map.get(key) ?? null);
  }
  set(key: string, value: string): Promise<void> {
    this.map.set(key, value);
    return Promise.resolve();
  }
  del(key: string): Promise<void> {
    this.map.delete(key);
    return Promise.resolve();
  }
}

/**
 * Слои хранилища: основной → запасной → память. Отказ записи переводит на следующий слой;
 * когда остаётся только память, один раз за сессию вызывается onBroken (ТЗ 8.1).
 */
export class LayeredKV implements KV {
  private level = 0;
  private warned = false;
  private memory = new MemoryKV();

  constructor(
    private layers: KV[],
    private onBroken: () => void,
  ) {}

  async get(key: string): Promise<string | null> {
    const own = await this.memory.get(key);
    if (own !== null) return own;
    for (let i = this.level; i < this.layers.length; i++) {
      try {
        const v = await this.layers[i].get(key);
        if (v !== null) return v;
      } catch {
        /* следующий слой */
      }
    }
    return null;
  }

  async set(key: string, value: string): Promise<void> {
    while (this.level < this.layers.length) {
      try {
        await this.layers[this.level].set(key, value);
        return;
      } catch {
        this.level++;
      }
    }
    await this.memory.set(key, value);
    if (!this.warned) {
      this.warned = true;
      this.onBroken();
    }
  }

  async del(key: string): Promise<void> {
    await this.memory.del(key);
    for (const layer of this.layers) {
      try {
        await layer.del(key);
      } catch {
        /* слой недоступен */
      }
    }
  }
}
