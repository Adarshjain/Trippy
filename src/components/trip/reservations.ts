import { BedDouble, Bus, Car, Plane, Sailboat, Ship, TrainFront, Utensils, type LucideIcon } from "lucide-react";
import { fmtDay, fmtMoney, fmtShort } from "@/lib/format";
import { fmtRangeAt, fmtTimeAt, NO_ZONES, type TimeCtx, type Where } from "@/lib/trip/zones";
import {
  RESERVATION_TYPES,
  type Block,
  type Cost,
  type ExpenseCategory,
  type FlightData,
  type LodgingData,
  type PlaceData,
  type PlaceInfo,
  type RentalCarData,
  type ReservationType,
  type RestaurantData,
  type Section,
  type TransitData,
} from "@/lib/trip/types";

export const RESERVATION_META: Record<ReservationType, { label: string; icon: LucideIcon }> = {
  flight: { label: "Flight", icon: Plane },
  lodging: { label: "Lodging", icon: BedDouble },
  train: { label: "Train", icon: TrainFront },
  restaurant: { label: "Restaurant", icon: Utensils },
  rentalCar: { label: "Rental car", icon: Car },
  bus: { label: "Bus", icon: Bus },
  ferry: { label: "Ferry", icon: Ship },
  cruise: { label: "Cruise", icon: Sailboat },
};

export const isReservation = (type: string): type is ReservationType => (RESERVATION_TYPES as readonly string[]).includes(type);

/** A cost stored on a place or booking, if it is a usable one. */
export function costOf(block: Block): Cost | null {
  const c = block.data.cost as Cost | null | undefined;
  return c && typeof c.amount === "number" && Number.isFinite(c.amount) && typeof c.currency === "string" ? c : null;
}

interface Summary {
  title: string;
  lines: string[];
  confirmation?: string;
  notes?: string;
}

/** What the time-zone-aware labels need: the viewer's and the trip's zones, and the places the bookings point at. */
export interface TimeEnv {
  ctx: TimeCtx;
  places: Record<string, PlaceInfo>;
}
const PLAIN: TimeEnv = { ctx: NO_ZONES, places: {} };

const spot = (p: { lat: number | null; lng: number | null } | null | undefined): Where | null =>
  p && typeof p.lat === "number" && typeof p.lng === "number" ? { lat: p.lat, lng: p.lng } : null;
const spotOf = (placeId: string | null | undefined, env: TimeEnv) => (placeId ? spot(env.places[placeId]) : null);

/** "Wed, Mar 10 · 2:30pm", with the viewer's own time added when it differs from the time there. */
function dateTimeAt(v: string | null | undefined, where: Where | null, env: TimeEnv) {
  if (!v) return "";
  const [d, t] = v.split("T");
  return t ? `${fmtDay(d)} · ${fmtTimeAt(v, where, env.ctx)}` : fmtDay(d);
}

/** Title and detail lines for a reservation card. */
export function summarize(block: Block, env: TimeEnv = PLAIN): Summary {
  const s = summarizeBase(block, env);
  const cost = costOf(block);
  return cost ? { ...s, lines: [...s.lines, `Cost ${fmtMoney(cost.amount, cost.currency)}`] } : s;
}

function summarizeBase(block: Block, env: TimeEnv = PLAIN): Summary {
  const type = block.type as ReservationType;
  const label = RESERVATION_META[type].label;
  if (type === "restaurant") {
    const d = block.data as RestaurantData;
    return {
      title: d.name || label,
      lines: [[d.at ? dateTimeAt(d.at, spotOf(d.placeId, env), env) : "", d.partySize ? `Table for ${d.partySize}` : ""].filter(Boolean).join(" · "), d.address ?? ""].filter(Boolean),
      confirmation: d.confirmation,
      notes: d.notes,
    };
  }
  if (type === "flight") {
    const d = block.data as FlightData;
    const route = d.from && d.to ? `${d.from.iata} → ${d.to.iata}` : d.from ? `From ${d.from.iata}` : d.to ? `To ${d.to.iata}` : "";
    const name = [d.airline, d.flightNumber].filter(Boolean).join(" ");
    return {
      title: [name || label, route].filter(Boolean).join(" · "),
      lines: [
        d.departAt ? `Departs ${dateTimeAt(d.departAt, spot(d.from), env)}${d.from ? ` · ${d.from.city || d.from.name}` : ""}` : "",
        d.arriveAt ? `Arrives ${dateTimeAt(d.arriveAt, spot(d.to), env)}${d.to ? ` · ${d.to.city || d.to.name}` : ""}` : "",
      ].filter(Boolean),
      confirmation: d.confirmation,
      notes: d.notes,
    };
  }
  if (type === "lodging") {
    const d = block.data as LodgingData;
    const stay = d.checkIn && d.checkOut ? `${fmtShort(d.checkIn)} – ${fmtShort(d.checkOut)}` : d.checkIn ? `Check-in ${fmtShort(d.checkIn)}` : "";
    return { title: d.name || label, lines: [stay, d.address ?? ""].filter(Boolean), confirmation: d.confirmation, notes: d.notes };
  }
  if (type === "rentalCar") {
    const d = block.data as RentalCarData;
    return {
      title: d.company || label,
      lines: [
        d.pickUpAt || d.pickUpLocation ? `Pick-up ${[dateTimeAt(d.pickUpAt, null, env), d.pickUpLocation].filter(Boolean).join(" · ")}` : "",
        d.dropOffAt || d.dropOffLocation ? `Drop-off ${[dateTimeAt(d.dropOffAt, null, env), d.dropOffLocation].filter(Boolean).join(" · ")}` : "",
      ].filter(Boolean),
      confirmation: d.confirmation,
      notes: d.notes,
    };
  }
  const d = block.data as TransitData;
  const route = d.from && d.to ? `${d.from} → ${d.to}` : (d.from ?? d.to ?? "");
  const name = [d.carrier, d.number].filter(Boolean).join(" ");
  return {
    title: [name || label, route].filter(Boolean).join(" · "),
    lines: [
      d.departAt ? `Departs ${dateTimeAt(d.departAt, spotOf(d.fromPlaceId, env), env)}` : "",
      d.arriveAt ? `Arrives ${dateTimeAt(d.arriveAt, spotOf(d.toPlaceId, env), env)}` : "",
    ].filter(Boolean),
    confirmation: d.confirmation,
    notes: d.notes,
  };
}

/** A booking as it shows up on one day of the itinerary: "MAA → SIN · 12:05am", "Hotel · Check in". */
export interface DayBooking {
  /** Unique within a day: a flight can both leave and land on it. */
  key: string;
  block: Block;
  title: string;
  /** What happens that day: a time, "Check in", "Staying". */
  tag: string;
  /** Orders the day's bookings; untimed ones (a hotel stay) come first. */
  sort: string;
}

const dayOf = (v: string | null | undefined) => (v ? v.slice(0, 10) : null);
const timeOf = (v: string | null | undefined) => (v && v.length > 10 ? v.slice(11, 16) : "");

/**
 * Which bookings belong on which day, by day section id. Bookings usually live in a list ("Flights", "Hotels");
 * this is what puts each one on the days it happens as well. A booking kept inside a day isn't repeated on that day.
 */
export function bookingsByDay(sections: Section[], blocks: Block[], env: TimeEnv = PLAIN): Record<string, DayBooking[]> {
  const dayId = new Map<string, string>();
  for (const s of sections) if (s.kind === "day" && s.date) dayId.set(s.date, s.id);
  const out: Record<string, DayBooking[]> = {};
  if (!dayId.size) return out;

  const add = (block: Block, date: string | null, what: string, title: string, tag: string, time = "") => {
    const id = date ? dayId.get(date) : undefined;
    if (!id || id === block.sectionId) return;
    (out[id] ??= []).push({ key: `${block.id}:${what}`, block, title, tag, sort: `${time || "00:00"}|${block.position}` });
  };
  /** A leg with a start and an end: on its departure day, and on its arrival day too when that is a later one. */
  const at = (v: string | null | undefined, where: Where | null) => (v ? fmtTimeAt(v, where, env.ctx) : "");
  const leg = (block: Block, title: string, departAt: string | null | undefined, arriveAt: string | null | undefined, fromSpot: Where | null, toSpot: Where | null) => {
    const from = dayOf(departAt);
    const to = dayOf(arriveAt);
    const depart = timeOf(departAt);
    const arrive = timeOf(arriveAt);
    if (from && departAt) {
      const range = depart ? (arrive && arriveAt && to === from ? fmtRangeAt(departAt, fromSpot, arriveAt, toSpot, env.ctx) : `Departs ${at(departAt, fromSpot)}`) : "Departs";
      add(block, from, "depart", title, range, depart);
    }
    if (to && to !== from) add(block, to, "arrive", title, arrive ? `Arrives ${at(arriveAt, toSpot)}` : "Arrives", arrive);
  };

  for (const block of blocks) {
    if (!isReservation(block.type)) continue;
    const label = RESERVATION_META[block.type].label;
    if (block.type === "flight") {
      const d = block.data as FlightData;
      const route = d.from && d.to ? `${d.from.iata} → ${d.to.iata}` : [d.airline, d.flightNumber].filter(Boolean).join(" ");
      leg(block, route || label, d.departAt, d.arriveAt, spot(d.from), spot(d.to));
    } else if (block.type === "lodging") {
      const d = block.data as LodgingData;
      const title = d.name || label;
      if (!d.checkIn) continue;
      const last = d.checkOut && d.checkOut >= d.checkIn ? d.checkOut : d.checkIn;
      for (const date of dayId.keys()) {
        if (date < d.checkIn || date > last) continue;
        // The day you leave one hotel is usually the day you arrive at the next: checking out sorts first.
        if (date === d.checkIn) add(block, date, "in", title, "Check in", "00:02");
        else if (date === d.checkOut) add(block, date, "out", title, "Check out", "00:01");
        else add(block, date, "stay", title, "Staying", "00:03");
      }
    } else if (block.type === "restaurant") {
      const d = block.data as RestaurantData;
      const time = timeOf(d.at);
      add(block, dayOf(d.at), "at", d.name || label, time ? at(d.at, spotOf(d.placeId, env)) : "Table booked", time);
    } else if (block.type === "rentalCar") {
      const d = block.data as RentalCarData;
      const title = d.company || label;
      const pick = timeOf(d.pickUpAt);
      const drop = timeOf(d.dropOffAt);
      add(block, dayOf(d.pickUpAt), "pick", title, pick ? `Pick-up ${at(d.pickUpAt, null)}` : "Pick-up", pick);
      add(block, dayOf(d.dropOffAt), "drop", title, drop ? `Drop-off ${at(d.dropOffAt, null)}` : "Drop-off", drop);
    } else {
      const d = block.data as TransitData;
      const route = d.from && d.to ? `${d.from} → ${d.to}` : [d.carrier, d.number].filter(Boolean).join(" ");
      leg(block, route || label, d.departAt, d.arriveAt, spotOf(d.fromPlaceId, env), spotOf(d.toPlaceId, env));
    }
  }
  for (const list of Object.values(out)) list.sort((a, b) => (a.sort < b.sort ? -1 : a.sort > b.sort ? 1 : 0));
  return out;
}

// ---------------------------------------------------------------- costs

const COST_CATEGORY: Record<ReservationType, ExpenseCategory> = {
  flight: "flights",
  lodging: "lodging",
  train: "transit",
  restaurant: "food",
  rentalCar: "carRental",
  bus: "transit",
  ferry: "transit",
  cruise: "transit",
};

/** A cost entered on the plan (a booking or a place), shaped like an expense so the budget can list it. */
export interface PlanCost {
  /** The block the cost lives on. */
  blockId: string;
  description: string;
  amount: number;
  currency: string;
  category: ExpenseCategory;
  date: string | null;
}

/** Every cost entered on bookings and places, with the day it falls on. */
export function planCosts(sections: Section[], blocks: Block[], places: Record<string, PlaceInfo>): PlanCost[] {
  const dateOfSection = new Map(sections.map((s) => [s.id, s.kind === "day" ? s.date : null]));
  const out: PlanCost[] = [];
  for (const block of blocks) {
    const cost = costOf(block);
    if (!cost) continue;
    const sectionDate = dateOfSection.get(block.sectionId) ?? null;
    if (block.type === "place") {
      const d = block.data as PlaceData;
      const name = (d.placeId ? places[d.placeId]?.name : null) ?? d.custom?.name ?? "Place";
      out.push({ blockId: block.id, description: name, ...cost, category: "sightseeing", date: sectionDate });
    } else if (isReservation(block.type)) {
      const d = block.data as FlightData & LodgingData & RentalCarData & RestaurantData;
      const date = dayOf(d.departAt) ?? d.checkIn ?? dayOf(d.pickUpAt) ?? dayOf(d.at) ?? sectionDate;
      out.push({ blockId: block.id, description: summarizeBase(block).title, ...cost, category: COST_CATEGORY[block.type], date });
    }
  }
  return out;
}
