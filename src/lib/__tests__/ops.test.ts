import { describe, expect, it } from "vitest";
import { applyOps, blocksOf, invertOps, opSchema, positionAt, positionAtEnd, setDatesOps, sortedSections, type Op } from "@/lib/trip/ops";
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
