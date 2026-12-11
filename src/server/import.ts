import "server-only";
import { generateKeyBetween } from "fractional-indexing";
import { nanoid } from "nanoid";
import type { ImportPlan } from "@/lib/import/plan";
import { eachDay } from "@/lib/trip/ops";
import { EXPENSE_CATEGORIES, SECTION_COLORS, type Block, type Expense, type ExpenseCategory, type LodgingData, type Section, type TransitData } from "@/lib/trip/types";
import type { CurrentUser } from "./auth";
import { savePlace } from "./places";
import { createTrip } from "./trips";

const HEX = /^#[0-9a-fA-F]{6}$/;

/** Turns an import plan (from the AI-chat or Wanderlog importer) into a real trip. */
export async function createTripFromPlan(user: CurrentUser, plan: ImportPlan): Promise<string> {
  const sections: Section[] = [];
  const blocks: Omit<Block, "createdBy">[] = [];
  let sectionPos = generateKeyBetween(null, null);
  const nextSectionPos = () => {
    const p = sectionPos;
    sectionPos = generateKeyBetween(sectionPos, null);
    return p;
  };

  const planned = [...plan.sections];
  // Make sure every day in the trip's date range has a section, even if the plan left some out.
  const startDate = plan.startDate;
  const endDate = plan.endDate ?? plan.startDate;
  if (startDate && endDate && endDate >= startDate) {
    const have = new Set(planned.filter((s) => s.kind === "day").map((s) => s.date));
    for (const date of eachDay(startDate, endDate)) {
      if (!have.has(date)) planned.push({ kind: "day", title: "", date, items: [] });
    }
  }
  if (!planned.some((s) => s.kind === "list")) planned.unshift({ kind: "list", title: "Places to visit", date: null, items: [] });

  const seenDates = new Set<string>();
  let colorIndex = 0;
  for (const s of planned) {
    let kind = s.kind;
    if (kind === "day" && (!s.date || seenDates.has(s.date))) kind = "list";
    if (kind === "day") seenDates.add(s.date!);
    const sectionId = nanoid(12);
    sections.push({
      id: sectionId,
      kind,
      title: s.title || (kind === "list" ? "Places" : ""),
      date: kind === "day" ? s.date : null,
      position: nextSectionPos(),
      note: s.note ?? null,
      color: s.color && HEX.test(s.color) ? s.color : SECTION_COLORS[colorIndex % SECTION_COLORS.length],
      travelMode: "drive",
    });
    colorIndex++;
    let pos: string | null = null;
    for (const item of s.items) {
      pos = generateKeyBetween(pos, null);
      const base = { id: nanoid(12), sectionId, position: pos };
      if (item.type === "place") {
        const data: Record<string, unknown> = {};
        if (item.placeId) {
          data.placeId = item.placeId;
          await savePlace(
            { id: item.placeId, name: item.name, address: item.address ?? null, lat: item.lat ?? null, lng: item.lng ?? null, details: null },
            { fetched: false },
          );
        } else {
          data.custom = {
            name: item.name,
            ...(item.address ? { address: item.address } : null),
            ...(typeof item.lat === "number" && typeof item.lng === "number" ? { lat: item.lat, lng: item.lng } : null),
          };
        }
        if (item.note) data.note = item.note;
        if (item.startTime) data.startTime = item.startTime;
        if (item.endTime) data.endTime = item.endTime;
        blocks.push({ ...base, type: "place", data });
      } else if (item.type === "reservation") {
        let data: LodgingData | TransitData;
        if (item.kind === "lodging") {
          const lodging: LodgingData = {};
          if (item.name) lodging.name = item.name;
          if (item.placeId) {
            lodging.placeId = item.placeId;
            await savePlace(
              { id: item.placeId, name: item.name || "Lodging", address: item.address || null, lat: item.lat ?? null, lng: item.lng ?? null, details: null },
              { fetched: false },
            );
          }
          if (item.address) lodging.address = item.address;
          if (item.checkIn) lodging.checkIn = item.checkIn;
          if (item.checkOut) lodging.checkOut = item.checkOut;
          if (item.confirmation) lodging.confirmation = item.confirmation;
          if (item.notes) lodging.notes = item.notes;
          data = lodging;
        } else {
          const transit: TransitData = {};
          if (item.carrier) transit.carrier = item.carrier;
          if (item.from) transit.from = item.from;
          if (item.to) transit.to = item.to;
          if (item.departAt) transit.departAt = item.departAt;
          if (item.arriveAt) transit.arriveAt = item.arriveAt;
          if (item.confirmation) transit.confirmation = item.confirmation;
          if (item.notes) transit.notes = item.notes;
          data = transit;
        }
        blocks.push({ ...base, type: item.kind, data: { ...data } });
      } else if (item.type === "note") {
        if (item.doc) blocks.push({ ...base, type: "note", data: { doc: item.doc } });
      } else {
        blocks.push({
          ...base,
          type: "checklist",
          data: {
            title: item.title ?? "",
            items: item.items.map((i) => ({ id: nanoid(8), text: i.text, done: Boolean(i.done) })),
          },
        });
      }
    }
  }

  const dayDates = [...seenDates].sort();
  const expenses: Expense[] = (plan.expenses ?? []).map((e) => ({
    id: nanoid(12),
    description: e.description,
    amount: e.amount,
    currency: e.currency.toUpperCase(),
    category: (EXPENSE_CATEGORIES as readonly string[]).includes(e.category ?? "") ? (e.category as ExpenseCategory) : "other",
    date: e.date ?? null,
    paidBy: user.id,
  }));

  return createTrip(user, {
    title: plan.title,
    startDate: startDate ?? dayDates[0] ?? null,
    endDate: endDate ?? dayDates.at(-1) ?? null,
    currency: plan.currency?.toUpperCase(),
    budgetAmount: plan.budgetAmount ?? null,
    sections,
    blocks,
    expenses,
  });
}
