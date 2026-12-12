import type { ExpenseCategory } from "./types";

export interface SpendItem {
  date: string | null;
  category: ExpenseCategory;
  /** Amount in the trip currency. */
  amount: number;
}
export interface SpendBucket<K extends string> {
  key: K;
  total: number;
}

/** Totals per day in date order; undated spending is one last bucket with key "". */
export function dayTotals(items: SpendItem[]): SpendBucket<string>[] {
  const map = new Map<string, number>();
  for (const i of items) map.set(i.date ?? "", (map.get(i.date ?? "") ?? 0) + i.amount);
  return [...map]
    .map(([key, total]) => ({ key, total }))
    .sort((a, b) => (a.key || "￿") < (b.key || "￿") ? -1 : (a.key || "￿") > (b.key || "￿") ? 1 : 0);
}

/** Totals per category, biggest first; categories without spend are left out. */
export function categoryTotals(items: SpendItem[]): SpendBucket<ExpenseCategory>[] {
  const map = new Map<ExpenseCategory, number>();
  for (const i of items) map.set(i.category, (map.get(i.category) ?? 0) + i.amount);
  return [...map].map(([key, total]) => ({ key, total })).sort((a, b) => b.total - a.total);
}

/** Bar width as a percentage of the largest bucket, never invisibly thin for a non-zero amount. */
export function barPercent(total: number, max: number): number {
  if (!(total > 0) || !(max > 0)) return 0;
  return Math.min(100, Math.max(2, (total / max) * 100));
}
