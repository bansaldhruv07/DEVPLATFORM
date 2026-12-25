/** Nearest-rank percentile; null when there is no data. */
export const percentile = (values: number[], p: number): number | null => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)];
};

export const average = (values: number[]): number | null =>
  values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;

export const countBy = <T, K extends string>(
  items: T[],
  keys: readonly K[],
  keyOf: (item: T) => string
) => keys.map((key) => ({ key, count: items.filter((item) => keyOf(item) === key).length }));

interface Point {
  at: Date;
  value: number;
}

/** Sum values per UTC day for the last `days` days, including days with nothing. */
export const dailySeries = <K extends string>(
  days: number,
  series: Record<K, Point[]>,
  now = new Date()
) =>
  Array.from({ length: days }, (_, i) => {
    const date = new Date(now.getTime() - (days - 1 - i) * 86_400_000).toISOString().slice(0, 10);
    const totals = {} as Record<K, number>;
    for (const key of Object.keys(series) as K[]) {
      const points: Point[] = series[key];
      totals[key] = points
        .filter((point) => point.at.toISOString().startsWith(date))
        .reduce<number>((sum, point) => sum + point.value, 0);
    }
    return { date, ...totals };
  });
