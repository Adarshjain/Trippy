import { z } from "zod";
import { generateKeyBetween } from "fractional-indexing";
import { addDays, format, parseISO, differenceInCalendarDays } from "date-fns";
import {
  BLOCK_TYPES,
  EXPENSE_CATEGORIES,
  SECTION_COLORS,
  type Block,
  type Expense,
  type Section,
  type TripDoc,
} from "./types";

/**
 * Every edit to a trip is one of these operations. The browser applies them optimistically
 * and keeps their inverses for undo; the server validates and applies the same operations.
 * They are last-write-wins per field, so two people editing different things never collide.
 */

const id = z.string().min(1).max(64);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const position = z.string().min(1).max(256);
const json = z.record(z.string(), z.unknown());

const sectionSchema = z.object({
  id,
  kind: z.enum(["list", "day"]),
  title: z.string().max(300),
  date: day.nullable(),
  position,
  note: z.unknown().nullable(),
  color: z.string().max(32),
  travelMode: z.enum(["drive", "walk", "bicycle", "transit"]),
});
const blockSchema = z.object({
  id,
  sectionId: id,
  type: z.enum(BLOCK_TYPES),
  position,
  data: json,
  createdBy: z.string().nullable(),
});
const expenseSchema = z.object({
  id,
  description: z.string().max(500),
  amount: z.number().finite(),
  currency: z.string().length(3),
  category: z.enum(EXPENSE_CATEGORIES),
  date: day.nullable(),
  paidBy: z.string().nullable(),
});

export const opSchema = z.discriminatedUnion("t", [
  z.object({
    t: z.literal("trip.update"),
    patch: z
      .object({
        title: z.string().min(1).max(200),
        startDate: day.nullable(),
        endDate: day.nullable(),
        currency: z.string().length(3),
        budgetAmount: z.number().finite().nullable(),
      })
      .partial(),
  }),
  z.object({ t: z.literal("section.create"), section: sectionSchema }),
  z.object({
    t: z.literal("section.update"),
    id,
    patch: sectionSchema.omit({ id: true, kind: true }).partial(),
  }),
  z.object({ t: z.literal("section.delete"), id }),
  z.object({ t: z.literal("block.create"), block: blockSchema }),
  z.object({
    t: z.literal("block.update"),
    id,
    /** `data` is merged key by key; a null value removes that key. */
    patch: z.object({ sectionId: id, position, data: json }).partial(),
  }),
  z.object({ t: z.literal("block.delete"), id }),
  z.object({ t: z.literal("expense.create"), expense: expenseSchema }),
  z.object({ t: z.literal("expense.update"), id, patch: expenseSchema.omit({ id: true }).partial() }),
  z.object({ t: z.literal("expense.delete"), id }),
]);

export type Op =
  | { t: "trip.update"; patch: Partial<Pick<TripDoc["trip"], "title" | "startDate" | "endDate" | "currency" | "budgetAmount">> }
  | { t: "section.create"; section: Section }
  | { t: "section.update"; id: string; patch: Partial<Omit<Section, "id" | "kind">> }
  | { t: "section.delete"; id: string }
  | { t: "block.create"; block: Block }
  | { t: "block.update"; id: string; patch: { sectionId?: string; position?: string; data?: Record<string, unknown> } }
  | { t: "block.delete"; id: string }
  | { t: "expense.create"; expense: Expense }
  | { t: "expense.update"; id: string; patch: Partial<Omit<Expense, "id">> }
  | { t: "expense.delete"; id: string };

export function mergeData(base: Record<string, unknown>, patch: Record<string, unknown>) {
  const next = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (v === null || v === undefined) delete next[k];
    else next[k] = v;
  }
  return next;
}

/** Pure reducer: returns a new document with the operation applied. Unknown ids are ignored. */
export function applyOp(doc: TripDoc, op: Op): TripDoc {
  switch (op.t) {
    case "trip.update":
      return { ...doc, trip: { ...doc.trip, ...op.patch } };
    case "section.create":
      if (doc.sections.some((s) => s.id === op.section.id)) return doc;
      return { ...doc, sections: [...doc.sections, op.section] };
    case "section.update":
      return { ...doc, sections: doc.sections.map((s) => (s.id === op.id ? { ...s, ...op.patch } : s)) };
    case "section.delete":
      return {
        ...doc,
        sections: doc.sections.filter((s) => s.id !== op.id),
        blocks: doc.blocks.filter((b) => b.sectionId !== op.id),
      };
    case "block.create":
      if (doc.blocks.some((b) => b.id === op.block.id)) return doc;
      if (!doc.sections.some((s) => s.id === op.block.sectionId)) return doc;
      return { ...doc, blocks: [...doc.blocks, op.block] };
    case "block.update":
      return {
        ...doc,
        blocks: doc.blocks.map((b) => {
          if (b.id !== op.id) return b;
          const { data, sectionId, position } = op.patch;
          if (sectionId && !doc.sections.some((s) => s.id === sectionId)) return b;
          return {
            ...b,
            ...(sectionId ? { sectionId } : null),
            ...(position ? { position } : null),
            ...(data ? { data: mergeData(b.data, data) } : null),
          };
        }),
      };
    case "block.delete":
      return { ...doc, blocks: doc.blocks.filter((b) => b.id !== op.id) };
    case "expense.create":
      if (doc.expenses.some((e) => e.id === op.expense.id)) return doc;
      return { ...doc, expenses: [...doc.expenses, op.expense] };
    case "expense.update":
      return { ...doc, expenses: doc.expenses.map((e) => (e.id === op.id ? { ...e, ...op.patch } : e)) };
    case "expense.delete":
      return { ...doc, expenses: doc.expenses.filter((e) => e.id !== op.id) };
  }
}

export const applyOps = (doc: TripDoc, ops: Op[]) => ops.reduce(applyOp, doc);

function pick<T extends object>(obj: T, keys: string[]) {
  const out: Record<string, unknown> = {};
  for (const k of keys) out[k] = (obj as Record<string, unknown>)[k] ?? null;
  return out;
}

/** The operations that undo `op`, computed against the document as it is before `op` runs. */
export function invertOp(doc: TripDoc, op: Op): Op[] {
  switch (op.t) {
    case "trip.update":
      return [{ t: "trip.update", patch: pick(doc.trip, Object.keys(op.patch)) }];
    case "section.create":
      return [{ t: "section.delete", id: op.section.id }];
    case "section.update": {
      const s = doc.sections.find((x) => x.id === op.id);
      return s ? [{ t: "section.update", id: op.id, patch: pick(s, Object.keys(op.patch)) }] : [];
    }
    case "section.delete": {
      const s = doc.sections.find((x) => x.id === op.id);
      if (!s) return [];
      return [
        { t: "section.create", section: s },
        ...doc.blocks.filter((b) => b.sectionId === op.id).map((block): Op => ({ t: "block.create", block })),
      ];
    }
    case "block.create":
      return [{ t: "block.delete", id: op.block.id }];
    case "block.update": {
      const b = doc.blocks.find((x) => x.id === op.id);
      if (!b) return [];
      const patch: { sectionId?: string; position?: string; data?: Record<string, unknown> } = {};
      if (op.patch.sectionId) patch.sectionId = b.sectionId;
      if (op.patch.position) patch.position = b.position;
      if (op.patch.data) patch.data = pick(b.data, Object.keys(op.patch.data));
      return [{ t: "block.update", id: op.id, patch }];
    }
    case "block.delete": {
      const b = doc.blocks.find((x) => x.id === op.id);
      return b ? [{ t: "block.create", block: b }] : [];
    }
    case "expense.create":
      return [{ t: "expense.delete", id: op.expense.id }];
    case "expense.update": {
      const e = doc.expenses.find((x) => x.id === op.id);
      return e ? [{ t: "expense.update", id: op.id, patch: pick(e, Object.keys(op.patch)) }] : [];
    }
    case "expense.delete": {
      const e = doc.expenses.find((x) => x.id === op.id);
      return e ? [{ t: "expense.create", expense: e }] : [];
    }
  }
}

/** Inverse of a batch: each op inverted against the state it ran on, then reversed. */
export function invertOps(doc: TripDoc, ops: Op[]): Op[] {
  const inverse: Op[][] = [];
  let cur = doc;
  for (const op of ops) {
    inverse.push(invertOp(cur, op));
    cur = applyOp(cur, op);
  }
  return inverse.reverse().flat();
}

// ---------------------------------------------------------------- ordering

/** Fractional-index keys compare by code unit, not by locale. */
export const byPosition = <T extends { position: string; id: string }>(a: T, b: T) =>
  a.position < b.position ? -1 : a.position > b.position ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

/** Lists first (in their own order), then days by date. */
export function sortedSections(sections: Section[]): Section[] {
  const lists = sections.filter((s) => s.kind === "list").sort(byPosition);
  const days = sections
    .filter((s) => s.kind === "day")
    .sort((a, b) => (a.date ?? "") < (b.date ?? "") ? -1 : (a.date ?? "") > (b.date ?? "") ? 1 : byPosition(a, b));
  return [...lists, ...days];
}

export const blocksOf = (blocks: Block[], sectionId: string) =>
  blocks.filter((b) => b.sectionId === sectionId).sort(byPosition);

/**
 * A sort key between two others. Keys that were not made here (older data, hand edits) can be ones the
 * key generator refuses to read; those still sort as plain text, so fall back to a key that does too.
 */
function keyBetween(before: string | null, after: string | null): string {
  try {
    return generateKeyBetween(before, after);
  } catch {
    return before === null ? generateKeyBetween(null, null) : `${before}V`;
  }
}

export function positionAtEnd(items: { position: string }[]): string {
  let last: string | null = null;
  for (const i of items) if (last === null || i.position > last) last = i.position;
  return keyBetween(last, null);
}

/** Position for inserting at `index` of an already-sorted list (the moved item itself excluded). */
export function positionAt(sorted: { position: string }[], index: number): string {
  const before = index > 0 ? sorted[index - 1].position : null;
  const after = index < sorted.length ? sorted[index].position : null;
  if (before !== null && after !== null && before >= after) return keyBetween(before, null);
  return keyBetween(before, after);
}

// ---------------------------------------------------------------- dates

export function eachDay(start: string, end: string): string[] {
  const s = parseISO(start);
  const n = differenceInCalendarDays(parseISO(end), s);
  if (!Number.isFinite(n) || n < 0) return [];
  return Array.from({ length: Math.min(n, 365) + 1 }, (_, i) => format(addDays(s, i), "yyyy-MM-dd"));
}

/**
 * Operations that change the trip dates and keep the day sections in step:
 * missing days are created, days that fall outside the range are removed only if empty.
 */
export function setDatesOps(
  doc: TripDoc,
  startDate: string | null,
  endDate: string | null,
  newId: () => string,
): Op[] {
  const ops: Op[] = [{ t: "trip.update", patch: { startDate, endDate } }];
  const wanted = new Set(startDate && endDate ? eachDay(startDate, endDate) : []);
  const days = doc.sections.filter((s) => s.kind === "day");
  for (const s of days) {
    if (s.date && wanted.has(s.date)) wanted.delete(s.date);
    else if (!doc.blocks.some((b) => b.sectionId === s.id) && !s.note) ops.push({ t: "section.delete", id: s.id });
  }
  let pos = positionAtEnd(doc.sections);
  let i = days.length;
  for (const date of [...wanted].sort()) {
    ops.push({
      t: "section.create",
      section: {
        id: newId(),
        kind: "day",
        title: "",
        date,
        position: pos,
        note: null,
        color: SECTION_COLORS[i++ % SECTION_COLORS.length],
        travelMode: "drive",
      },
    });
    pos = generateKeyBetween(pos, null);
  }
  return ops;
}

const shiftDate = (date: string, days: number) => format(addDays(parseISO(date), days), "yyyy-MM-dd");

/**
 * Adds an empty day right after `afterDate`. Later days keep what is planned on them and move one day on,
 * and the trip ends a day later. Bookings keep their own dates.
 */
export function insertDayOps(doc: TripDoc, afterDate: string, newId: () => string): Op[] {
  const days = doc.sections.filter((s): s is Section & { date: string } => s.kind === "day" && Boolean(s.date));
  if (!days.some((s) => s.date === afterDate)) return [];
  // The last day moves first, so no two days ever share a date along the way.
  const later = days.filter((s) => s.date > afterDate).sort((a, b) => (a.date < b.date ? 1 : -1));
  const ops: Op[] = later.map((s) => ({ t: "section.update", id: s.id, patch: { date: shiftDate(s.date, 1) } }));
  ops.push({
    t: "section.create",
    section: {
      id: newId(),
      kind: "day",
      title: "",
      date: shiftDate(afterDate, 1),
      position: positionAtEnd(doc.sections),
      note: null,
      color: SECTION_COLORS[days.length % SECTION_COLORS.length],
      travelMode: "drive",
    },
  });
  if (doc.trip.endDate) ops.push({ t: "trip.update", patch: { endDate: shiftDate(doc.trip.endDate, 1) } });
  return ops;
}

/**
 * Removes a day and everything planned on it. Later days move one day back and the trip ends a day earlier.
 * The only day of a trip can't be removed this way.
 */
export function deleteDayOps(doc: TripDoc, sectionId: string): Op[] {
  const days = doc.sections.filter((s): s is Section & { date: string } => s.kind === "day" && Boolean(s.date));
  const target = days.find((s) => s.id === sectionId);
  if (!target || days.length < 2) return [];
  const later = days.filter((s) => s.date > target.date).sort((a, b) => (a.date < b.date ? -1 : 1));
  const ops: Op[] = [{ t: "section.delete", id: target.id }];
  for (const s of later) ops.push({ t: "section.update", id: s.id, patch: { date: shiftDate(s.date, -1) } });
  if (doc.trip.endDate) ops.push({ t: "trip.update", patch: { endDate: shiftDate(doc.trip.endDate, -1) } });
  return ops;
}
