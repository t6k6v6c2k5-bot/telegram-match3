// Громыч не болтает (ТЗ 0.1): каждая реплика — не чаще раза за уровень; «Ещё чуть-чуть» и
// «Заряжено!» словами только на первых трёх уровнях; реплики выключаются в настройках.

export const WORDY_LEVELS = 3;
const EARLY_ONLY = new Set(['voice.charge_almost', 'voice.charge_full']);

export class Voice {
  constructor(
    private levelId: number,
    /** Что уже сказано на этом уровне (сохраняется вместе с уровнем). */
    readonly said: string[],
    private enabled: () => boolean,
  ) {}

  /** Можно ли сказать реплику сейчас; если да — она отмечается сказанной. */
  say(key: string): boolean {
    if (!this.enabled()) return false;
    if (EARLY_ONLY.has(key) && this.levelId > WORDY_LEVELS) return false;
    if (this.said.includes(key)) return false;
    this.said.push(key);
    return true;
  }
}
