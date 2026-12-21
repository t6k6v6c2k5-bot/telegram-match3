import { describe, expect, it } from 'vitest';
import { createLevel, deserializeState, ENGINE_VERSION, hashState, legalMoves, serializeState, step } from '@storm/engine';
import { LEVELS } from '@storm/shared';
import { checksum, decodeRecord, encodeRecord, LayeredKV, MemoryKV, SlotStore, type KV } from '../src/core/save';
import {
  applyWin,
  defaultProgress,
  livesAt,
  LIFE_MS,
  loseOffer,
  normalizeProgress,
  spendLife,
  totalSparks,
  undoPrice,
  countLoss,
  lossesInRow,
} from '../src/core/progress';
import { Voice } from '../src/core/voice';

const opts = { schema: 1, engine: ENGINE_VERSION, strictEngine: true };

describe('сохранение со слотами (ТЗ 8.1)', () => {
  it('запись и чтение; слоты чередуются', async () => {
    const kv = new MemoryKV();
    const store = new SlotStore<{ n: number }>(kv, 'level', opts);
    expect(await store.load()).toBeNull();
    await store.save({ n: 1 }, 100);
    await store.save({ n: 2 }, 200);
    await store.save({ n: 3 }, 300);
    expect(kv.map.size).toBe(2);
    const fresh = new SlotStore<{ n: number }>(kv, 'level', opts);
    const got = await fresh.load();
    expect(got?.data).toEqual({ n: 3 });
    expect(got?.seq).toBe(3);
    expect(got?.time).toBe(300);
  });

  it('порча последнего слота: берётся второй', async () => {
    const kv = new MemoryKV();
    const store = new SlotStore<{ n: number }>(kv, 'level', opts);
    await store.save({ n: 1 }, 1);
    await store.save({ n: 2 }, 2);
    const key = 'level.a';
    const text = kv.map.get(key) as string;
    expect(JSON.parse(text).seq).toBe(2);
    kv.map.set(key, text.replace('\\"n\\":2', '\\"n\\":9'));
    const got = await new SlotStore<{ n: number }>(kv, 'level', opts).load();
    expect(got?.data).toEqual({ n: 1 });
    expect(got?.broken).toBe(1);
    kv.map.set(key, text.slice(0, text.length >> 1));
    expect((await new SlotStore<{ n: number }>(kv, 'level', opts).load())?.data).toEqual({ n: 1 });
  });

  it('оба слота испорчены — сохранения нет; после этого запись снова работает', async () => {
    const kv = new MemoryKV();
    kv.map.set('level.a', '{oops');
    kv.map.set('level.b', 'null');
    const store = new SlotStore<{ n: number }>(kv, 'level', opts);
    expect(await store.load()).toBeNull();
    await store.save({ n: 5 }, 5);
    expect((await store.load())?.data).toEqual({ n: 5 });
  });

  it('контрольная сумма ловит любую подмену полей записи', () => {
    const text = encodeRecord(1, ENGINE_VERSION, 4, 1000, { a: [1, 2, 3] });
    expect(decodeRecord(text)?.seq).toBe(4);
    const r = JSON.parse(text);
    expect(decodeRecord(JSON.stringify({ ...r, seq: 5 }))).toBeNull();
    expect(decodeRecord(JSON.stringify({ ...r, time: 1 }))).toBeNull();
    expect(decodeRecord(JSON.stringify({ ...r, data: '{"a":[1,2,4]}' }))).toBeNull();
    expect(decodeRecord('')).toBeNull();
    expect(decodeRecord(null)).toBeNull();
    expect(checksum('abc')).toBe(checksum('abc'));
    expect(checksum('abc')).not.toBe(checksum('abd'));
  });

  it('запись от другой версии движка для уровня не годится', async () => {
    const kv = new MemoryKV();
    await new SlotStore<{ n: number }>(kv, 'level', { ...opts, engine: 'old-engine' }).save({ n: 1 }, 1);
    expect(await new SlotStore<{ n: number }>(kv, 'level', opts).load()).toBeNull();
    expect((await new SlotStore<{ n: number }>(kv, 'level', { ...opts, strictEngine: false }).load())?.data).toEqual({ n: 1 });
  });

  it('цепочка переходов «версия N → N+1»: старый файл читается как новый', async () => {
    const kv = new MemoryKV();
    await new SlotStore<{ gold: number }>(kv, 'progress', { ...opts, schema: 1 }).save({ gold: 7 }, 1);
    const store = new SlotStore<{ coins: number; lives: number }>(kv, 'progress', {
      ...opts,
      schema: 3,
      migrations: {
        1: (d) => ({ coins: (d as { gold: number }).gold }),
        2: (d) => ({ ...(d as { coins: number }), lives: 5 }),
      },
    });
    expect((await store.load())?.data).toEqual({ coins: 7, lives: 5 });
  });

  it('сохранение из более новой версии не трогается', async () => {
    const kv = new MemoryKV();
    await new SlotStore<{ n: number }>(kv, 'progress', { ...opts, schema: 9 }).save({ n: 1 }, 1);
    const before = new Map(kv.map);
    const old = new SlotStore<{ n: number }>(kv, 'progress', opts);
    expect(await old.load()).toBeNull();
    await old.save({ n: 2 }, 2);
    await old.clear();
    expect(kv.map).toEqual(before);
  });

  it('уровень продолжается с того же хода: состояние движка переживает запись и чтение', async () => {
    const kv = new MemoryKV();
    const store = new SlotStore<{ state: string; turn: number }>(kv, 'level', opts);
    let s = createLevel(LEVELS[1], 2024);
    for (let turn = 1; turn <= 4; turn++) {
      const mv = legalMoves(s).filter((m) => m.match)[0];
      const full = s.charge >= s.level.threshold;
      s = step(s, { t: full ? 'discharge' : 'swap', a: mv.a, b: mv.b }).state;
      await store.save({ state: serializeState(s), turn }, turn);
    }
    const got = await new SlotStore<{ state: string; turn: number }>(kv, 'level', opts).load();
    expect(got?.data.turn).toBe(4);
    const restored = deserializeState(got?.data.state ?? '');
    expect(hashState(restored)).toBe(hashState(s));
    expect(restored.movesLeft).toBe(s.movesLeft);
  });

  it('хранилище отказало: игра продолжается в памяти, предупреждение одно за сессию', async () => {
    const failing: KV = {
      get: () => Promise.reject(new Error('no idb')),
      set: () => Promise.reject(new Error('quota')),
      del: () => Promise.reject(new Error('no idb')),
    };
    let warnings = 0;
    const kv = new LayeredKV([failing, failing], () => warnings++);
    const store = new SlotStore<{ n: number }>(kv, 'level', opts);
    for (let i = 1; i <= 5; i++) await store.save({ n: i }, i);
    expect(warnings).toBe(1);
    expect((await store.load())?.data).toEqual({ n: 5 });
    await store.clear();
    expect(await store.load()).toBeNull();
  });

  it('основной слой отказал — пишется запасной, без предупреждения', async () => {
    const failing: KV = { get: () => Promise.reject(new Error('x')), set: () => Promise.reject(new Error('x')), del: () => Promise.resolve() };
    const backup = new MemoryKV();
    let warnings = 0;
    const kv = new LayeredKV([failing, backup], () => warnings++);
    await kv.set('k', 'v');
    expect(backup.map.get('k')).toBe('v');
    expect(await kv.get('k')).toBe('v');
    expect(warnings).toBe(0);
  });
});

describe('прогресс: жизни, монеты, окно проигрыша', () => {
  it('жизни: 5, одна за 15 минут', () => {
    let p = defaultProgress(0);
    p = spendLife(p, 1000);
    expect(p.lives).toBe(4);
    expect(livesAt(p, 1000 + LIFE_MS - 1).lives).toBe(4);
    expect(livesAt(p, 1000 + LIFE_MS - 1).nextIn).toBe(1);
    expect(livesAt(p, 1000 + LIFE_MS).lives).toBe(5);
    expect(livesAt(p, 1000 + LIFE_MS).nextIn).toBe(0);
    for (let i = 0; i < 9; i++) p = spendLife(p, 2000);
    expect(p.lives).toBe(0);
    expect(livesAt(p, 1000 + LIFE_MS * 2 + 5).lives).toBe(2);
    expect(livesAt(p, 1000 + LIFE_MS * 2 + 5).nextIn).toBe(LIFE_MS - 5);
    expect(livesAt(p, 1000 + LIFE_MS * 99).lives).toBe(5);
    expect(livesAt(p, -5000).lives).toBe(0);
  });

  it('монеты: 20 за победу + 5 за каждую искру сверх первой, только за первое прохождение', () => {
    const p = defaultProgress(0);
    const one = applyWin(p, 1, 1);
    expect(one.coins).toBe(20);
    const three = applyWin(p, 1, 3);
    expect(three.coins).toBe(30);
    expect(three.progress.level).toBe(2);
    const again = applyWin(one.progress, 1, 3);
    expect(again.coins).toBe(0);
    expect(again.first).toBe(false);
    expect(again.progress.stars['1']).toBe(3);
    expect(applyWin(again.progress, 1, 1).progress.stars['1']).toBe(3);
    expect(totalSparks(applyWin(again.progress, 2, 2).progress)).toBe(5);
  });

  it('«+5 ходов» по таблице ТЗ 5.5: уровни 1–6 — два бесплатных, платных нет', () => {
    for (const level of [1, 4, 6]) {
      expect(loseOffer(level, 0, 0, true)).toEqual({ kind: 'free' });
      expect(loseOffer(level, 1, 0, true)).toEqual({ kind: 'free' });
      expect(loseOffer(level, 2, 1000, true)).toEqual({ kind: 'none' });
    }
  });

  it('уровни 7–10 — одно бесплатное, платных нет', () => {
    for (const level of [7, 10]) {
      expect(loseOffer(level, 0, 0, true)).toEqual({ kind: 'free' });
      expect(loseOffer(level, 1, 1000, true)).toEqual({ kind: 'none' });
    }
  });

  it('с уровня 11 — одно бесплатное и до трёх платных по 100; платное только если монет хватает', () => {
    expect(loseOffer(11, 0, 0, true)).toEqual({ kind: 'free' });
    expect(loseOffer(11, 1, 99, true)).toEqual({ kind: 'none' });
    expect(loseOffer(11, 1, 100, true)).toEqual({ kind: 'paid', price: 100 });
    expect(loseOffer(15, 3, 500, true)).toEqual({ kind: 'paid', price: 100 });
    expect(loseOffer(15, 4, 500, true)).toEqual({ kind: 'none' });
    expect(loseOffer(15, 0, 500, false)).toEqual({ kind: 'none' });
  });

  it('«Страховка»: 150 монет, с уровня 7, только если ход можно вернуть и монет хватает', () => {
    expect(undoPrice(7, 150, true)).toBe(150);
    expect(undoPrice(6, 500, true)).toBeNull();
    expect(undoPrice(9, 149, true)).toBeNull();
    expect(undoPrice(9, 500, false)).toBeNull();
  });

  it('проигрыши подряд считаются по уровню и сбрасываются победой', () => {
    let p = countLoss(countLoss(defaultProgress(0), 5), 5);
    expect(lossesInRow(p, 5)).toBe(2);
    expect(lossesInRow(p, 6)).toBe(0);
    p = countLoss(p, 6);
    expect(lossesInRow(p, 6)).toBe(1);
    expect(lossesInRow(applyWin(p, 6, 1).progress, 6)).toBe(0);
  });

  it('испорченный прогресс приводится к полной форме', () => {
    const p = normalizeProgress({ level: 'x', coins: -5, lives: 99, stars: { 1: 7, 2: 'a' }, settings: { lang: 'de', sound: false } }, 10);
    expect(p.level).toBe(1);
    expect(p.coins).toBe(0);
    expect(p.lives).toBe(5);
    expect(p.stars).toEqual({ 1: 3 });
    expect(p.settings.lang).toBeNull();
    expect(p.settings.sound).toBe(false);
    expect(normalizeProgress(null, 10)).toEqual(defaultProgress(10));
  });
});

describe('голос Громыча: правило частоты (ТЗ 0.1)', () => {
  it('каждая реплика — не чаще раза за уровень', () => {
    const v = new Voice(1, [], () => true);
    expect(v.say('voice.cascade3')).toBe(true);
    expect(v.say('voice.cascade3')).toBe(false);
    expect(v.say('voice.cascade5')).toBe(true);
  });

  it('«Ещё чуть-чуть» и «Заряжено!» словами только на первых трёх уровнях', () => {
    expect(new Voice(3, [], () => true).say('voice.charge_full')).toBe(true);
    expect(new Voice(4, [], () => true).say('voice.charge_full')).toBe(false);
    expect(new Voice(4, [], () => true).say('voice.charge_almost')).toBe(false);
    expect(new Voice(4, [], () => true).say('voice.discharge')).toBe(true);
  });

  it('выключаются в настройках; сказанное переживает перезагрузку', () => {
    expect(new Voice(1, [], () => false).say('voice.discharge')).toBe(false);
    const said: string[] = [];
    new Voice(1, said, () => true).say('voice.discharge');
    expect(new Voice(1, said, () => true).say('voice.discharge')).toBe(false);
  });
});
