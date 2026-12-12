import { describe, expect, it } from "vitest";
import { applyOps, blocksOf, deleteDayOps, insertDayOps, invertOps, opSchema, positionAt, positionAtEnd, setDatesOps, sortedSections, type Op } from "@/lib/trip/ops";
import { travelRuns } from "@/lib/trip/travel";
import type { Block, Section, TripDoc } from "@/lib/trip/types";

const section = (id: string, over: Partial<Section> = {}): Section => ({
  id, kind: "list", title: id, date: null, position: "a0", note: null, color: "#000000", travelMode: "drive", ...over,
});
const block = (id: string, sectionId: string, position: string, data: Record<string, unknown> = {}): Block => ({
  id, sectionId, type: "place", position, data, createdBy: null,
});
const doc = (): TripDoc => ({
  trip: { id: "t", title: "Trip", startDate: null, endDate: null, currency: "USD", budgetAmount: null },
  sections: [section("s1"), section("s2", { position: "a1" })],
  blocks: [block("b1", "s1", "a0", { note: "x", startTime: "09:00" }), block("b2", "s1", "a1"), block("b3", "s2", "a0")],
  expenses: [{ id: "e1", description: "Lunch", amount: 20, currency: "USD", category: "food", date: null, paidBy: null }],
});

describe("ops", () => {
  const cases: Record<string, Op[]> = {
    "trip update": [{ t: "trip.update", patch: { title: "New", budgetAmount: 500 } }],
    "section create+update": [
      { t: "section.create", section: section("s3", { position: "a2" }) },
      { t: "section.update", id: "s3", patch: { title: "Renamed", color: "#ffffff" } },
    ],
    "section delete takes its blocks": [{ t: "section.delete", id: "s1" }],
    "block move": [{ t: "block.update", id: "b1", patch: { sectionId: "s2", position: "a1" } }],
    "block data merge and key removal": [{ t: "block.update", id: "b1", patch: { data: { note: null, endTime: "10:00" } } }],
    "block delete": [{ t: "block.delete", id: "b2" }],
    "expense ops": [
      { t: "expense.update", id: "e1", patch: { amount: 25 } },
      { t: "expense.delete", id: "e1" },
    ],
  };
  for (const [name, ops] of Object.entries(cases)) {
    it(`undo restores the document: ${name}`, () => {
      const before = doc();
      const inverse = invertOps(before, ops);
      const after = applyOps(before, ops);
      expect(after).not.toEqual(before);
      const restored = applyOps(after, inverse);
      const norm = (d: TripDoc) => ({
        ...d,
        sections: [...d.sections].sort((a, b) => a.id.localeCompare(b.id)),
        blocks: [...d.blocks].sort((a, b) => a.id.localeCompare(b.id)),
      });
      expect(norm(restored)).toEqual(norm(before));
      for (const op of [...ops, ...inverse]) expect(opSchema.safeParse(op).success).toBe(true);
    });
  }

  it("merges block data key by key and removes nulls", () => {
    const after = applyOps(doc(), [{ t: "block.update", id: "b1", patch: { data: { note: null, endTime: "10:00" } } }]);
    expect(after.blocks.find((b) => b.id === "b1")!.data).toEqual({ startTime: "09:00", endTime: "10:00" });
  });

  it("ignores blocks for sections that don't exist", () => {
    const after = applyOps(doc(), [{ t: "block.create", block: block("bx", "nope", "a0") }]);
    expect(after.blocks).toHaveLength(3);
  });

  it("computes positions that sort where asked", () => {
    const d = doc();
    const list = blocksOf(d.blocks, "s1");
    const first = positionAt(list, 0);
    const mid = positionAt(list, 1);
    const end = positionAtEnd(list);
    expect(first < list[0].position).toBe(true);
    expect(mid > list[0].position && mid < list[1].position).toBe(true);
    expect(end > list[1].position).toBe(true);
  });

  it("still places items next to a sort key it did not make", () => {
    const odd = [{ position: "a0" }, { position: "z4" }];
    const end = positionAtEnd(odd);
    expect(end > "z4").toBe(true);
    expect(positionAtEnd([...odd, { position: end }]) > end).toBe(true);
    expect(positionAt(odd, 2) > "z4").toBe(true);
    expect(positionAt([{ position: "z4" }], 0) < "z4").toBe(true);
  });

  it("splits a day into stretches travelled the same way", () => {
    const p = (n: number) => ({ lat: n, lng: n });
    const runs = travelRuns([p(0), p(1), p(2), p(3)], ["drive", "drive", "walk"]);
    expect(runs.map((r) => [r.mode, r.points.length])).toEqual([["drive", 3], ["walk", 2]]);
    expect(runs[1].points).toEqual([p(2), p(3)]);
    expect(travelRuns([p(0), p(1)], ["walk"])[0].key).toBe(travelRuns([p(0), p(1)], ["walk"])[0].key);
    expect(travelRuns([p(0)], [])).toEqual([]);
  });

  it("keeps day sections in step with trip dates", () => {
    let n = 0;
    const d = doc();
    const ops = setDatesOps(d, "2027-03-10", "2027-03-12", () => `d${n++}`);
    const after = applyOps(d, ops);
    const days = sortedSections(after.sections).filter((s) => s.kind === "day");
    expect(days.map((s) => s.date)).toEqual(["2027-03-10", "2027-03-11", "2027-03-12"]);
    // Shorten: the day with a place is kept, empty ones go.
    const withPlace = applyOps(after, [{ t: "block.create", block: block("b9", days[2].id, "a0") }]);
    const shorter = applyOps(withPlace, setDatesOps(withPlace, "2027-03-10", "2027-03-10", () => `d${n++}`));
    expect(shorter.sections.filter((s) => s.kind === "day").map((s) => s.date).sort()).toEqual(["2027-03-10", "2027-03-12"]);
    expect(sortedSections(after.sections)[0].kind).toBe("list");
  });
});

describe("inserting and deleting days", () => {
  const trip = (): TripDoc => ({
    trip: { id: "t", title: "Trip", startDate: "2026-12-24", endDate: "2026-12-26", currency: "INR", budgetAmount: null },
    sections: [
      section("list", { kind: "list" }),
      section("d1", { kind: "day", date: "2026-12-24", position: "a1" }),
      section("d2", { kind: "day", date: "2026-12-25", position: "a2" }),
      section("d3", { kind: "day", date: "2026-12-26", position: "a3" }),
    ],
    blocks: [block("b1", "d1", "a0"), block("b2", "d2", "a0"), block("b3", "d3", "a0")],
    expenses: [],
  });
  const dates = (d: TripDoc) => Object.fromEntries(d.sections.filter((s) => s.kind === "day").map((s) => [s.id, s.date]));

  it("inserts an empty day and moves the later ones on", () => {
    const before = trip();
    const ops = insertDayOps(before, "2026-12-24", () => "new");
    for (const op of ops) expect(opSchema.safeParse(op).success).toBe(true);
    const after = applyOps(before, ops);
    expect(dates(after)).toEqual({ d1: "2026-12-24", new: "2026-12-25", d2: "2026-12-26", d3: "2026-12-27" });
    expect(after.trip.endDate).toBe("2026-12-27");
    expect(blocksOf(after.blocks, "d2").map((b) => b.id)).toEqual(["b2"]);
    expect(blocksOf(after.blocks, "new")).toEqual([]);
    expect(applyOps(after, invertOps(before, ops))).toEqual(before);
  });

  it("deletes a day with its contents and closes the gap", () => {
    const before = trip();
    const ops = deleteDayOps(before, "d2");
    const after = applyOps(before, ops);
    expect(dates(after)).toEqual({ d1: "2026-12-24", d3: "2026-12-25" });
    expect(after.trip.endDate).toBe("2026-12-25");
    expect(after.blocks.map((b) => b.id)).toEqual(["b1", "b3"]);
    const undone = applyOps(after, invertOps(before, ops));
    expect(dates(undone)).toEqual(dates(before));
    expect(undone.blocks.map((b) => b.id).sort()).toEqual(["b1", "b2", "b3"]);
    expect(undone.trip).toEqual(before.trip);
  });

  it("leaves a one-day trip and unknown days alone", () => {
    const one = trip();
    one.sections = one.sections.filter((s) => s.id === "d1");
    expect(deleteDayOps(one, "d1")).toEqual([]);
    expect(insertDayOps(trip(), "2027-01-01", () => "x")).toEqual([]);
    expect(deleteDayOps(trip(), "list")).toEqual([]);
  });
});
