// Стендовые уровни для эталонных журналов и тестов: все препятствия, бонусы и сочетания,
// которых нет в первых 20 уровнях. В игру не попадают.
import type { LevelDef } from '@storm/engine';

const ALL = {
  enabledBonuses: ['rocket', 'bomb', 'rainbow'],
  enabledCombos: ['rocketRocket', 'rocketBomb', 'bombBomb', 'rainbowBonus'],
  dischargeKinds: ['lightning', 'flash', 'vortex'],
} satisfies Partial<LevelDef>;

export const LAB_LEVELS: LevelDef[] = [
  {
    id: 901, version: 1, width: 7, height: 7, colors: 4, moves: 18, chargeThreshold: 20,
    goals: [{ type: 'crates' }],
    layout: ['.......', '..C.C..', '.D...D.', '...C...', '.D...D.', '..C.C..', '.......'],
    ...ALL,
  },
  {
    id: 902, version: 1, width: 8, height: 8, colors: 5, moves: 30, chargeThreshold: 30,
    goals: [{ type: 'ice' }],
    layout: ['........', '........', '........', '........', '........', '........', '........', '........'],
    ice: ['00000000', '01100110', '01200210', '00022000', '00022000', '01200210', '01100110', '00000000'],
    chains: ['00000000', '00100100', '00000000', '01000010', '00000000', '00100100', '00000000', '10000001'],
    ...ALL,
  },
  {
    id: 903, version: 1, width: 6, height: 7, colors: 4, moves: 25, chargeThreshold: 20,
    goals: [{ type: 'acorns' }],
    layout: ['A..A..', '......', '..C...', '......', '.A....', '....D.', '......'],
    ...ALL,
  },
  {
    id: 904, version: 1, width: 8, height: 8, colors: 4, moves: 16, chargeThreshold: 30,
    goals: [{ type: 'collect', color: 1, count: 40 }, { type: 'collect', color: 2, count: 40 }],
    layout: ['##....##', '#......#', '........', '...##...', '...##...', '........', '#......#', '##....##'],
    ...ALL,
  },
  {
    id: 905, version: 1, width: 6, height: 6, colors: 3, moves: 10, chargeThreshold: 15,
    goals: [{ type: 'collect', color: 3, count: 60 }],
    layout: ['......', '......', '......', '......', '......', '......'],
    ...ALL,
  },
  {
    id: 906, version: 1, width: 7, height: 7, colors: 4, moves: 12, chargeThreshold: 25,
    goals: [{ type: 'collect', color: 2, count: 80 }],
    layout: ['HV...BB', '.......', '..RH...', '.......', 'RB...RR', '.......', 'VB...HB'],
    ...ALL,
  },
  {
    id: 907, version: 1, width: 8, height: 7, colors: 5, moves: 28, chargeThreshold: 20,
    goals: [{ type: 'acorns' }, { type: 'crates' }, { type: 'ice', count: 6 }, { type: 'collect', color: 4, count: 15 }],
    layout: ['A......A', '..#..#..', '.C....D.', '........', '..H..B..', '.D....C.', '...##...'],
    ice: ['00000000', '00000000', '00111100', '00122100', '00111100', '00000000', '00000000'],
    chains: ['00000000', '00000000', '00000000', '10000001', '00000000', '00011000', '00000000'],
    ...ALL,
  },
  {
    id: 908, version: 1, width: 5, height: 5, colors: 3, moves: 8, chargeThreshold: 15,
    goals: [{ type: 'collect', color: 1, count: 30 }, { type: 'ice' }],
    layout: ['.....', '.....', '..C..', '.....', '.....'],
    ice: ['20002', '00000', '00000', '00000', '20002'],
    enabledBonuses: ['rocket', 'bomb', 'rainbow'],
    enabledCombos: [],
    dischargeKinds: ['vortex', 'lightning'],
  },
];
