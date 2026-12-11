import { deltaToDoc, docToText } from "../rich";
import { extractJsonObject, ImportError } from "./ai";
import type { ImportItem, ImportPlan, ImportResult, ImportSection } from "./plan";

/**
 * Wanderlog import. A Wanderlog trip page (a share link, or a page you saved from your browser
 * while signed in) carries the whole trip as JSON in `window.__MOBX_STATE__`. We read that data;
 * nothing of Wanderlog's code is used.
 *
 * Checked against real trip pages. Places, notes, checklists, section text, dates, the budget,
 * hotels (as lodging) and train, bus and ferry legs are imported. Flights, rental cars, cruises and
 * other reservations are not (their format hasn't been verified) and are reported as skipped.
 */

type Any = Record<string, unknown>;
const isObj = (v: unknown): v is Any => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

export function extractWanderlogTrip(html: string): Any {
  const marker = html.search(/__MOBX_STATE__\s*=/);
  if (marker === -1) {
    throw new ImportError("This doesn't look like a Wanderlog trip page. Open the trip in your browser, save the page, and upload that file.");
  }
  const raw = extractJsonObject(html.slice(marker));
  let state: unknown;
  try {
    state = raw ? JSON.parse(raw) : null;
  } catch {
    state = null;
  }
  if (!isObj(state)) throw new ImportError("Couldn't read the trip data in that page.");
  const direct = ((state.tripPlanStore as Any)?.data as Any)?.tripPlan;
  if (isObj(direct) && isObj(direct.itinerary)) return direct;
  // Fall back to looking for anything trip-shaped.
  const seen = new Set<unknown>();
  const find = (v: unknown, depth: number): Any | null => {
    if (!isObj(v) || depth > 6 || seen.has(v)) return null;
    seen.add(v);
    if (isObj(v.itinerary) && Array.isArray((v.itinerary as Any).sections)) return v;
    for (const child of Object.values(v)) {
      const hit = find(child, depth + 1);
      if (hit) return hit;
    }
    return null;
  };
  const found = find(state, 0);
  if (!found) throw new ImportError("That page has no trip in it. Make sure it's the trip itself, not your trip list.");
  return found;
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d/;
const DAY = /^\d{4}-\d{2}-\d{2}/;
const timeOf = (v: unknown) => (typeof v === "string" && TIME.test(v) ? v.slice(0, 5) : null);
const dayOf = (v: unknown) => (typeof v === "string" && DAY.test(v) ? v.slice(0, 10) : null);

/** Wanderlog expense categories whose names differ from ours; the rest match or fall back to "other". */
const CATEGORY: Record<string, string> = { publicTransit: "transit", gas: "fuel" };

/** Quill delta to plain text, or undefined when there is nothing in it. */
function deltaText(v: unknown): string | undefined {
  let d = v;
  if (typeof v === "string") {
    try {
      d = JSON.parse(v);
    } catch {
      return v.trim() || undefined;
    }
  }
  const ops = isObj(d) && Array.isArray(d.ops) ? (d.ops as unknown[]) : [];
  const text = ops.map((op) => (isObj(op) && typeof op.insert === "string" ? op.insert : "")).join("").trim();
  return text || undefined;
}

const joinNotes = (...parts: (string | undefined)[]) => parts.filter(Boolean).join("\n") || undefined;

function hotelItem(b: Any): ImportItem | null {
  const p = isObj(b.place) ? b.place : null;
  const hotel = isObj(b.hotel) ? b.hotel : {};
  const loc = p && isObj(p.geometry) && isObj(p.geometry.location) ? p.geometry.location : null;
  const name = p ? str(p.name) : "";
  if (!name) return null;
  const names = Array.isArray(hotel.travelerNames) ? (hotel.travelerNames as unknown[]).map(str).filter(Boolean) : [];
  return {
    type: "reservation",
    kind: "lodging",
    name,
    placeId: p ? str(p.place_id) || null : null,
    address: (p && (str(p.formatted_address) || str(p.vicinity))) || undefined,
    lat: loc ? num(loc.lat) : null,
    lng: loc ? num(loc.lng) : null,
    checkIn: dayOf(hotel.checkIn),
    checkOut: dayOf(hotel.checkOut),
    confirmation: str(hotel.confirmationNumber).trim() || undefined,
    notes: joinNotes(names.length ? `Traveler names: ${names.join(", ")}` : undefined, deltaText(b.text)),
  };
}

function transitItem(b: Any, kind: "train" | "bus" | "ferry"): ImportItem {
  const end = (v: unknown) => {
    const e = isObj(v) ? v : {};
    return { place: isObj(e.place) ? str(e.place.name) : "", date: dayOf(e.date), time: timeOf(e.time) };
  };
  const dep = end(b.depart);
  const arr = end(b.arrive);
  // A time without a date can't be placed on the calendar; a date without a time would need a made-up
  // time. Either way the date goes into the notes instead, so nothing is lost and no time is invented.
  const stamp = (e: { date: string | null; time: string | null }) => (e.date && e.time ? `${e.date}T${e.time}` : null);
  const lost = (label: string, e: { date: string | null; time: string | null }) =>
    e.date && !e.time ? `${label} on ${e.date} (time not set)` : !e.date && e.time ? `${label} at ${e.time} (date not set)` : undefined;
  return {
    type: "reservation",
    kind,
    carrier: str(b.carrier).trim() || undefined,
    from: dep.place || undefined,
    to: arr.place || undefined,
    departAt: stamp(dep),
    arriveAt: stamp(arr),
    confirmation: str(b.confirmationNumber).trim() || undefined,
    notes: joinNotes(lost("Departs", dep), lost("Arrives", arr), deltaText(b.text)),
  };
}

export function wanderlogToPlan(trip: Any): ImportResult {
  const itinerary = trip.itinerary as Any;
  const rawSections = Array.isArray(itinerary.sections) ? (itinerary.sections as Any[]) : [];
  const skipped = new Map<string, number>();
  const skip = (what: string) => skipped.set(what, (skipped.get(what) ?? 0) + 1);
  const usedDates = new Set<string>();
  const sections: ImportSection[] = [];

  for (const sec of rawSections) {
    if (!isObj(sec)) continue;
    const type = str(sec.type) || "normal";
    const blocks = Array.isArray(sec.blocks) ? (sec.blocks as Any[]) : [];
    if (type === "hotels" || type === "transit") {
      const items: ImportItem[] = [];
      for (const b of blocks) {
        if (!isObj(b)) continue;
        if (type === "hotels" && b.type === "place") {
          const item = hotelItem(b);
          if (item) items.push(item);
        } else if (type === "transit" && (b.type === "train" || b.type === "bus" || b.type === "ferry")) {
          items.push(transitItem(b, b.type));
        } else {
          skip(`${str(b.type) || "unknown"} item`);
        }
      }
      if (items.length) {
        sections.push({ kind: "list", title: str(sec.heading) || (type === "hotels" ? "Hotels and lodging" : "Transit"), date: null, items });
      }
      continue;
    }
    if (type !== "normal" && type !== "textOnly") {
      if (blocks.length) skip(`${type} section`);
      continue;
    }
    const items: ImportItem[] = [];
    for (const b of blocks) {
      if (!isObj(b)) continue;
      if (b.type === "place" && isObj(b.place)) {
        const p = b.place;
        const loc = isObj(p.geometry) && isObj(p.geometry.location) ? p.geometry.location : null;
        const name = str(p.name);
        if (!name) continue;
        items.push({
          type: "place",
          placeId: str(p.place_id) || null,
          name,
          address: str(p.formatted_address) || str(p.vicinity) || null,
          lat: loc ? num(loc.lat) : null,
          lng: loc ? num(loc.lng) : null,
          note: deltaToDoc(b.text),
          startTime: timeOf(b.startTime),
          endTime: timeOf(b.endTime),
        });
      } else if (b.type === "note") {
        const doc = deltaToDoc(b.text);
        if (doc) items.push({ type: "note", doc });
      } else if (b.type === "checklist" && Array.isArray(b.items)) {
        const list = (b.items as unknown[]).flatMap((it) => {
          if (!isObj(it)) return [];
          const text = typeof it.text === "string" ? it.text : docToText(deltaToDoc(it.text));
          return text.trim() ? [{ text: text.trim(), done: Boolean(it.checked ?? it.done) }] : [];
        });
        if (list.length) items.push({ type: "checklist", title: str(b.title) || undefined, items: list });
      } else {
        skip(`${str(b.type) || "unknown"} item`);
      }
    }
    const note = deltaToDoc(sec.text);
    const heading = str(sec.heading);
    const date = sec.mode === "dayPlan" ? dayOf(sec.date) : null;
    if (date && !usedDates.has(date)) {
      usedDates.add(date);
      sections.push({ kind: "day", title: heading, date, note, color: str(sec.placeMarkerColor) || undefined, items });
    } else {
      if (!items.length && !note && !heading) continue;
      const dayNo = sec.mode === "guideDayPlan" && typeof sec.day === "number" ? `Day ${sec.day}` : "";
      const title = [dayNo, heading].filter(Boolean).join(": ") || "Places";
      sections.push({ kind: "list", title, date: null, note, color: str(sec.placeMarkerColor) || undefined, items });
    }
  }

  const dates = [...usedDates].sort();
  const startDate = dayOf(trip.startDate) ?? dates[0] ?? null;
  const endDate = dayOf(trip.endDate) ?? dates[dates.length - 1] ?? startDate;

  const budget = isObj(itinerary.budget) ? itinerary.budget : null;
  const budgetAmount = budget && isObj(budget.amount) ? num(budget.amount.amount) : null;
  const currency = budget && isObj(budget.amount) ? str(budget.amount.currencyCode) : "";
  const expenses: NonNullable<ImportPlan["expenses"]> = [];
  for (const e of budget && Array.isArray(budget.expenses) ? (budget.expenses as unknown[]) : []) {
    if (!isObj(e) || !isObj(e.amount)) continue;
    const amount = num(e.amount.amount);
    const code = str(e.amount.currencyCode);
    if (amount === null || code.length !== 3) continue;
    expenses.push({
      description: str(e.description) || str(e.category) || "Expense",
      amount,
      currency: code.toUpperCase(),
      category: CATEGORY[str(e.category)] ?? (str(e.category) || undefined),
      date: dayOf(e.date),
    });
  }

  const warnings = [...skipped].map(([what, n]) => `Skipped ${n} ${what}${n > 1 ? "s" : ""} (not supported by the importer yet).`);
  if (!sections.length) throw new ImportError("That trip is empty, so there's nothing to import.");
  return {
    plan: {
      title: str(trip.title).trim() || "Imported trip",
      startDate,
      endDate,
      currency: currency.length === 3 ? currency.toUpperCase() : undefined,
      budgetAmount: budgetAmount || null,
      sections,
      expenses,
    },
    warnings,
  };
}

export const parseWanderlogPage = (html: string) => wanderlogToPlan(extractWanderlogTrip(html));
