import "server-only";
import { generateKeyBetween } from "fractional-indexing";
import { nanoid } from "nanoid";
import type { ImportPlan } from "@/lib/import/plan";
import { eachDay } from "@/lib/trip/ops";
import { EXPENSE_CATEGORIES, SECTION_COLORS, type Block, type Expense, type ExpenseCategory, type FlightData, type LodgingData, type RentalCarData, type Section, type TransitData } from "@/lib/trip/types";
import { airportByIata } from "./airports";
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
        let data: LodgingData | TransitData | FlightData | RentalCarData;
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
        } else if (item.kind === "flight") {
          const flight: FlightData = {};
          const from = item.fromCode ? airportByIata(item.fromCode) : null;
          const to = item.toCode ? airportByIata(item.toCode) : null;
          // An airport we don't know can't go on the map, so it is kept in the notes instead of being dropped.
          const unknown = (label: string, found: unknown, code?: string, city?: string) =>
            !found && (code || city) ? `${label}: ${[city, code].filter(Boolean).join(", ")}` : undefined;
          const notes = [unknown("From", from, item.fromCode, item.from), unknown("To", to, item.toCode, item.to), item.notes].filter(Boolean).join("\n");
          if (item.carrier) flight.airline = item.carrier;
          if (item.number) flight.flightNumber = item.number;
          if (from) flight.from = from;
          if (to) flight.to = to;
          if (item.departAt) flight.departAt = item.departAt;
          if (item.arriveAt) flight.arriveAt = item.arriveAt;
          if (item.confirmation) flight.confirmation = item.confirmation;
          if (notes) flight.notes = notes.slice(0, 5000);
          data = flight;
        } else if (item.kind === "rentalCar") {
          const car: RentalCarData = {};
          if (item.carrier) car.company = item.carrier;
          if (item.from) car.pickUpLocation = item.from;
          if (item.to) car.dropOffLocation = item.to;
          if (item.departAt) car.pickUpAt = item.departAt;
          if (item.arriveAt) car.dropOffAt = item.arriveAt;
          if (item.confirmation) car.confirmation = item.confirmation;
          if (item.notes) car.notes = item.notes;
          data = car;
        } else {
          const transit: TransitData = {};
          if (item.carrier) transit.carrier = item.carrier;
          if (item.number) transit.number = item.number;
          if (item.from) transit.from = item.from;
          if (item.to) transit.to = item.to;
          // A stop the source knew as a place keeps its spot on the map, like one picked from the search.
          for (const [key, name, stop] of [["fromPlaceId", item.from, item.fromPlace], ["toPlaceId", item.to, item.toPlace]] as const) {
            if (!name || !stop) continue;
            transit[key] = stop.placeId;
            await savePlace({ id: stop.placeId, name: stop.name, address: stop.address ?? null, lat: stop.lat ?? null, lng: stop.lng ?? null, details: null }, { fetched: false });
          }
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
