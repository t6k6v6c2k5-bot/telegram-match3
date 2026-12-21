import {
  ACORN,
  CRATE,
  EMPTY,
  RAINBOW,
  ROCKET_H,
  type GameEvent,
  type GameState,
  type LevelDef,
} from '../src/index';

/** Уровень для тестов: все бонусы и сочетания введены, 6 видов фишек. */
export function lvl(layout: string[], over: Partial<LevelDef> = {}): LevelDef {
  return {
    id: 99,
    version: 1,
    width: layout[0].length,
    height: layout.length,
    colors: 6,
    moves: 10,
    chargeThreshold: 20,
    goals: [{ type: 'collect', color: 1, count: 99 }],
    layout,
    enabledBonuses: ['rocket', 'bomb', 'rainbow'],
    enabledCombos: ['rocketRocket', 'rocketBomb', 'bombBomb', 'rainbowBonus'],
    dischargeKinds: ['lightning', 'flash', 'vortex'],
    allowDeadStart: true,
    ...over,
  };
}

export const at = (def: LevelDef, x: number, y: number): number => y * def.width + x;

export function ofType<T extends GameEvent['t']>(events: GameEvent[], t: T): Extract<GameEvent, { t: T }>[] {
  return events.filter((e) => e.t === t) as Extract<GameEvent, { t: T }>[];
}

export function tweak(s: GameState, over: Partial<GameState>): GameState {
  return { ...s, ...over };
}

/** Поле без рядов и без единиц и шестёрок: заготовка, в которую тесты вписывают свою фигуру. */
export const FILLER = ['23232', '45454', '32323', '54545', '23232'];

export function board(rows: Record<number, string>, base: string[] = FILLER): string[] {
  return base.map((row, y) => rows[y] ?? row);
}

/**
 * «Теневое поле»: повторяет состояние, читая только события. Если события неполны,
 * отрисовка разойдётся с движком — тест это ловит.
 */
export class Shadow {
  piece: number[];
  ice: number[];
  crate: number[];
  chain: number[];
  constructor(s: GameState) {
    this.piece = Array.from(s.piece);
    this.ice = Array.from(s.ice);
    this.crate = Array.from(s.crate);
    this.chain = Array.from(s.chain);
  }
  private swap(a: number, b: number): void {
    const t = this.piece[a];
    this.piece[a] = this.piece[b];
    this.piece[b] = t;
  }
  apply(events: GameEvent[]): void {
    for (const e of events) {
      switch (e.t) {
        case 'swap':
          this.swap(e.a, e.b);
          break;
        case 'booster':
          if (e.kind === 'glove') this.swap(e.a as number, e.b as number);
          break;
        case 'bonus':
          this.piece[e.cell] = EMPTY;
          break;
        case 'combo':
          this.piece[e.cell] = EMPTY;
          this.piece[e.other] = EMPTY;
          break;
        case 'cleared':
          e.cells.forEach((c, i) => {
            if (this.piece[c] !== e.pieces[i]) throw new Error('cleared: в клетке ' + c + ' не та фишка');
            this.piece[c] = EMPTY;
          });
          break;
        case 'obstacle':
          if (e.kind === 'ice') this.ice[e.cell] = e.left;
          else if (e.kind === 'chain') this.chain[e.cell] = e.left;
          else {
            this.crate[e.cell] = e.left;
            if (e.left === 0) this.piece[e.cell] = EMPTY;
          }
          break;
        case 'bonusCreated':
          if (this.piece[e.cell] !== EMPTY) throw new Error('bonusCreated: клетка занята');
          this.piece[e.cell] = bonusCode(e.bonus);
          break;
        case 'endBonus':
          this.piece[e.cell] = bonusCode(e.bonus);
          break;
        case 'fell':
          for (let i = 0; i < e.moves.length; i += 2) {
            if (this.piece[e.moves[i + 1]] !== EMPTY) throw new Error('fell: клетка занята');
            this.piece[e.moves[i + 1]] = this.piece[e.moves[i]];
            this.piece[e.moves[i]] = EMPTY;
          }
          break;
        case 'spawned':
          e.cells.forEach((c, i) => {
            if (this.piece[c] !== EMPTY) throw new Error('spawned: клетка занята');
            this.piece[c] = e.pieces[i];
          });
          break;
        case 'acorn':
          if (this.piece[e.cell] !== ACORN) throw new Error('acorn: в клетке нет жёлудя');
          this.piece[e.cell] = EMPTY;
          break;
        case 'undone':
          this.piece = e.pieces.slice();
          this.ice = e.ice.slice();
          this.crate = e.crates.slice();
          this.chain = e.chains.slice();
          break;
        case 'shuffle':
          e.cells.forEach((c, i) => (this.piece[c] = e.pieces[i]));
          break;
        default:
          break;
      }
    }
  }
  matches(s: GameState): boolean {
    const same = (a: number[], b: ArrayLike<number>): boolean => a.every((v, i) => v === b[i]);
    return same(this.piece, s.piece) && same(this.ice, s.ice) && same(this.crate, s.crate) && same(this.chain, s.chain);
  }
}

function bonusCode(name: string): number {
  return ROCKET_H + ['rocketH', 'rocketV', 'bomb', 'rainbow'].indexOf(name);
}

/** Проверка устройства состояния; возвращает текст первой ошибки или ''. */
export function invariantError(s: GameState): string {
  const L = s.level;
  for (let i = 0; i < L.n; i++) {
    const p = s.piece[i];
    if (L.mask[i] === 0) {
      if (p !== EMPTY || s.ice[i] !== 0 || s.crate[i] !== 0 || s.chain[i] !== 0) return 'что-то лежит вне поля: клетка ' + i;
      continue;
    }
    if (p < 0 || p > CRATE) return 'неизвестный код ' + p;
    if (p >= 1 && p <= 6 && p > L.def.colors) return 'фишка вида, которого нет на уровне';
    if ((p === CRATE) !== s.crate[i] > 0) return 'ящик и его прочность расходятся';
    if (s.chain[i] === 1 && !(p >= 1 && p <= 6)) return 'цепь без фишки';
    if (s.ice[i] < 0 || s.ice[i] > 2) return 'лёд вне 0..2';
    if (p === EMPTY) {
      // Пустая клетка допустима только под преградой (ящик или цепь выше в столбце).
      let blocked = false;
      for (let j = i - L.w; j >= 0; j -= L.w) if (s.piece[j] === CRATE || s.chain[j] === 1) blocked = true;
      if (!blocked) return 'пустая клетка ' + i + ' без преграды сверху';
    }
    if (p === RAINBOW && s.chain[i] === 1) return 'радуга в цепи';
  }
  for (let i = 0; i < s.goalsLeft.length; i++) if (s.goalsLeft[i] < 0) return 'цель ушла в минус';
  if (s.charge < 0 || s.charge > L.threshold) return 'заряд вне шкалы';
  if (s.movesLeft < 0) return 'ходов меньше нуля';
  return '';
}
