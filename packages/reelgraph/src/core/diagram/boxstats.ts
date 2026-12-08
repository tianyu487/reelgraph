/**
 * The numbers of a box plot. Quartiles by linear interpolation between order statistics
 * (Hyndman & Fan 1996, definition 7: numpy.percentile's and R's default): for sorted values
 * v₀ … v₍ₙ₋₁₎, q(p) = v⌊h⌋ + (h − ⌊h⌋)(v⌊h⌋₊₁ − v⌊h⌋) with h = (n − 1)p.
 * Whiskers (Tukey): the furthest data still within k·IQR of the box (k = 1.5 by default), or the
 * extremes with 'range'; as matplotlib (cbook.boxplot_stats), a whisker whose furthest such value lies
 * inside the box (possible with interpolated quartiles and few values) ends at the box edge instead of
 * running back into it. Values beyond the whiskers are outliers.
 */
export interface BoxStats {
  n: number;
  q1: number;
  median: number;
  q3: number;
  /** Whisker ends: data values, or the box edge when no value lies between the box and the fence. */
  low: number;
  high: number;
  /** Indices (into the input) of the values beyond the whiskers. */
  outliers: number[];
}

export function quantile7(sorted: readonly number[], p: number): number {
  const h = (sorted.length - 1) * p;
  const i = Math.floor(h);
  return i + 1 < sorted.length ? sorted[i] + (h - i) * (sorted[i + 1] - sorted[i]) : sorted[i];
}

export function boxStats(values: readonly number[], whisker: number | 'range' = 1.5): BoxStats {
  if (!values.length) throw new Error('箱线图的一组里没有数据');
  const sorted = [...values].sort((a, b) => a - b);
  const q1 = quantile7(sorted, 0.25);
  const median = quantile7(sorted, 0.5);
  const q3 = quantile7(sorted, 0.75);
  if (whisker === 'range') return { n: values.length, q1, median, q3, low: sorted[0], high: sorted[sorted.length - 1], outliers: [] };
  const iqr = q3 - q1;
  const lo = q1 - whisker * iqr;
  const hi = q3 + whisker * iqr;
  const inside = sorted.filter((v) => v >= lo && v <= hi);
  const low = inside.length && inside[0] < q1 ? inside[0] : q1;
  const high = inside.length && inside[inside.length - 1] > q3 ? inside[inside.length - 1] : q3;
  const outliers = values.flatMap((v, i) => (v < low || v > high ? [i] : []));
  return { n: values.length, q1, median, q3, low, high, outliers };
}
