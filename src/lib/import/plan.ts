import { z } from "zod";
import type { RichDoc } from "../trip/types";

/**
 * The common shape both importers (AI chat and Wanderlog) produce.
 * The browser builds a plan, shows it as a preview, and posts it to /api/import/commit.
 */
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const doc = z.object({ type: z.literal("doc"), content: z.array(z.unknown()).optional() }).nullable();

const placeItem = z.object({
  type: z.literal("place"),
  /** What we searched for; kept only for the preview. */
  query: z.string().max(300).optional(),
  placeId: z.string().max(300).nullable().optional(),
  name: z.string().min(1).max(300),
  address: z.string().max(500).nullable().optional(),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  note: doc.optional(),
  startTime: time.nullable().optional(),
  endTime: time.nullable().optional(),
});
const noteItem = z.object({ type: z.literal("note"), doc: doc });
const checklistItem = z.object({
  type: z.literal("checklist"),
  title: z.string().max(200).optional(),
  items: z.array(z.object({ text: z.string().max(500), done: z.boolean().optional() })).max(200),
});

/** A station, stop or port the source already knew as a place on the map. */
const stopPlace = z.object({
  placeId: z.string().min(1).max(300),
  name: z.string().min(1).max(300),
  address: z.string().max(500).nullable().optional(),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
});
export type ImportStop = z.infer<typeof stopPlace>;

export const RESERVATION_KINDS = ["lodging", "train", "bus", "ferry", "flight", "rentalCar", "cruise"] as const;
const localDateTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/);
/**
 * A booking. Lodging uses name/placeId/address/lat/lng/checkIn/checkOut. Everything else is a journey
 * with carrier/number/from/to/departAt/arriveAt: for a flight the carrier is the airline and
 * fromCode/toCode are airport codes; for a rental car the carrier is the company and from/to are the
 * pick-up and drop-off. A train, bus or ferry can also say where its two stops are on the map
 * (fromPlace/toPlace). All use confirmation and notes (plain text).
 */
const reservationItem = z.object({
  type: z.literal("reservation"),
  kind: z.enum(RESERVATION_KINDS),
  name: z.string().max(300).optional(),
  placeId: z.string().max(300).nullable().optional(),
  address: z.string().max(500).optional(),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  checkIn: day.nullable().optional(),
  checkOut: day.nullable().optional(),
  carrier: z.string().max(200).optional(),
  number: z.string().max(40).optional(),
  fromCode: z.string().regex(/^[A-Z]{3}$/).optional(),
  toCode: z.string().regex(/^[A-Z]{3}$/).optional(),
  from: z.string().max(300).optional(),
  to: z.string().max(300).optional(),
  fromPlace: stopPlace.nullable().optional(),
  toPlace: stopPlace.nullable().optional(),
  departAt: localDateTime.nullable().optional(),
  arriveAt: localDateTime.nullable().optional(),
  confirmation: z.string().max(200).optional(),
  notes: z.string().max(5000).optional(),
});

export const importPlanSchema = z.object({
  title: z.string().min(1).max(200),
  startDate: day.nullable(),
  endDate: day.nullable(),
  currency: z.string().length(3).optional(),
  budgetAmount: z.number().finite().nullable().optional(),
  sections: z
    .array(
      z.object({
        kind: z.enum(["list", "day"]),
        title: z.string().max(300),
        date: day.nullable(),
        note: doc.optional(),
        color: z.string().max(32).optional(),
        items: z.array(z.discriminatedUnion("type", [placeItem, noteItem, checklistItem, reservationItem])).max(500),
      }),
    )
    .max(400),
  expenses: z
    .array(
      z.object({
        description: z.string().max(500),
        amount: z.number().finite(),
        currency: z.string().length(3),
        category: z.string().max(40).optional(),
        date: day.nullable().optional(),
      }),
    )
    .max(2000)
    .optional(),
});

export type ImportPlan = Omit<z.infer<typeof importPlanSchema>, "sections"> & { sections: ImportSection[] };
export interface ImportSection {
  kind: "list" | "day";
  title: string;
  date: string | null;
  note?: RichDoc | null;
  color?: string;
  items: ImportItem[];
}
export type ImportItem =
  | {
      type: "place";
      query?: string;
      placeId?: string | null;
      name: string;
      address?: string | null;
      lat?: number | null;
      lng?: number | null;
      note?: RichDoc | null;
      startTime?: string | null;
      endTime?: string | null;
    }
  | { type: "note"; doc: RichDoc | null }
  | { type: "checklist"; title?: string; items: { text: string; done?: boolean }[] }
  | {
      type: "reservation";
      kind: (typeof RESERVATION_KINDS)[number];
      // lodging
      name?: string;
      placeId?: string | null;
      address?: string;
      lat?: number | null;
      lng?: number | null;
      checkIn?: string | null; // YYYY-MM-DD
      checkOut?: string | null;
      // journeys: train, bus, ferry, cruise, flight, rental car
      carrier?: string;
      number?: string;
      /** Airport codes, for flights. */
      fromCode?: string;
      toCode?: string;
      from?: string;
      to?: string;
      /** Where a train, bus or ferry stop is on the map, when the source knew. */
      fromPlace?: ImportStop | null;
      toPlace?: ImportStop | null;
      departAt?: string | null; // local "YYYY-MM-DDTHH:mm"
      arriveAt?: string | null;
      // both
      confirmation?: string;
      notes?: string;
    };

export interface ImportResult {
  plan: ImportPlan;
  /** Things the importer could not bring over, in plain words. */
  warnings: string[];
}

export const countPlaces = (plan: ImportPlan) =>
  plan.sections.reduce((n, s) => n + s.items.filter((i) => i.type === "place").length, 0);
