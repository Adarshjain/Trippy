import { describe, expect, it } from "vitest";
import { barPercent, categoryTotals, dayTotals } from "@/lib/trip/budget";

const items = [
  { date: "2026-12-25", category: "food" as const, amount: 10 },
  { date: null, category: "other" as const, amount: 5 },
  { date: "2026-12-24", category: "food" as const, amount: 20 },
  { date: "2026-12-25", category: "lodging" as const, amount: 100 },
];

describe("budget totals", () => {
  it("groups by day ascending with undated last", () => {
    expect(dayTotals(items)).toEqual([
      { key: "2026-12-24", total: 20 },
      { key: "2026-12-25", total: 110 },
      { key: "", total: 5 },
    ]);
  });
  it("groups by category, biggest first", () => {
    expect(categoryTotals(items)).toEqual([
      { key: "lodging", total: 100 },
      { key: "food", total: 30 },
      { key: "other", total: 5 },
    ]);
  });
  it("scales bars with a minimum width", () => {
    expect(barPercent(50, 100)).toBe(50);
    expect(barPercent(0.1, 100)).toBe(2);
    expect(barPercent(0, 100)).toBe(0);
    expect(barPercent(5, 0)).toBe(0);
  });
});
