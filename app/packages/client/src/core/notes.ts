// Лестница пентатоники для каскада (ТЗ 7.7): до, ре, ми, соль, ля и выше — до октавы.
const LADDER_HZ = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];

export function cascadeNote(step: number): number {
  return LADDER_HZ[Math.min(LADDER_HZ.length, Math.max(1, step)) - 1];
}
