/** Интервал Уилсона 95% для доли, в процентах. */
export function wilson(wins: number, n: number): [number, number] {
  if (n === 0) return [0, 100];
  const z = 1.959964;
  const p = wins / n;
  const d = 1 + (z * z) / n;
  const c = p + (z * z) / (2 * n);
  const h = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return [Math.max(0, ((c - h) / d) * 100), Math.min(100, ((c + h) / d) * 100)];
}

export function pct(v: number): string {
  return v.toFixed(1);
}
