/** Shared trip model. Imported by both the browser and the server. */

export type Role = "owner" | "edit" | "suggest" | "view";
export const ROLE_LABEL: Record<Role, string> = {
  owner: "Owner",
  edit: "Can edit",
  suggest: "Can suggest",
  view: "Can view",
};
export const canEdit = (role: Role | null | undefined) => role === "owner" || role === "edit";
export const canContribute = (role: Role | null | undefined) => canEdit(role) || role === "suggest";

/** Rich text is stored as TipTap/ProseMirror JSON, never as HTML. */
export type RichDoc = { type: "doc"; content?: RichNode[] };
export type RichNode = {
  type: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
  content?: RichNode[];
};

export type SectionKind = "list" | "day";
export type TravelMode = "drive" | "walk" | "bicycle" | "transit";
export const isTravelMode = (v: unknown): v is TravelMode => v === "drive" || v === "walk" || v === "bicycle" || v === "transit";
export const TRAVEL_MODES: { value: TravelMode; label: string }[] = [
  { value: "drive", label: "Driving" },
  { value: "walk", label: "Walking" },
  { value: "bicycle", label: "Cycling" },
  { value: "transit", label: "Transit" },
];

export interface Trip {
  id: string;
  title: string;
  startDate: string | null; // YYYY-MM-DD
  endDate: string | null;
  currency: string;
  budgetAmount: number | null;
}

export interface Section {
  id: string;
  kind: SectionKind;
  title: string;
  date: string | null;
  position: string;
  note: RichDoc | null;
  color: string;
  travelMode: TravelMode;
}

export const RESERVATION_TYPES = ["flight", "lodging", "train", "restaurant", "rentalCar", "bus", "ferry", "cruise"] as const;
export type ReservationType = (typeof RESERVATION_TYPES)[number];
export const BLOCK_TYPES = ["place", "note", "checklist", "heading", ...RESERVATION_TYPES] as const;
export type BlockType = (typeof BLOCK_TYPES)[number];

export interface Block {
  id: string;
  sectionId: string;
  type: BlockType;
  position: string;
  data: Record<string, unknown>;
  createdBy: string | null;
}

/** A place the user typed in themselves, with no provider id behind it. */
export interface CustomPlace {
  name: string;
  address?: string;
  lat?: number;
  lng?: number;
}
/** What something on the plan costs. Counted in the budget alongside the expenses. */
export interface Cost {
  amount: number;
  currency: string;
}
export interface PlaceData {
  placeId?: string | null;
  custom?: CustomPlace | null;
  note?: RichDoc | null;
  startTime?: string | null; // HH:mm
  endTime?: string | null;
  suggested?: boolean;
  visited?: boolean;
  cost?: Cost | null;
  /** How you get here from the stop before, when that differs from the day's usual way of getting around. */
  arriveBy?: TravelMode | null;
}
export interface NoteData {
  doc?: RichDoc | null;
}
/** A subheading inside a day or list: "Morning", "Old town". */
export interface HeadingData {
  text?: string;
}
export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
}
export interface ChecklistData {
  title?: string;
  items?: ChecklistItem[];
}
export interface Airport {
  iata: string;
  name: string;
  city: string;
  country: string;
  lat: number;
  lng: number;
}
export interface FlightData {
  airline?: string;
  flightNumber?: string;
  from?: Airport | null;
  to?: Airport | null;
  departAt?: string | null; // local "YYYY-MM-DDTHH:mm"
  arriveAt?: string | null;
  confirmation?: string;
  notes?: string;
  cost?: Cost | null;
}
export interface LodgingData {
  name?: string;
  /** Set when the hotel was picked from the place search; gives it a spot on the map and in the day's route. */
  placeId?: string | null;
  address?: string;
  checkIn?: string | null; // YYYY-MM-DD
  checkOut?: string | null;
  confirmation?: string;
  notes?: string;
  cost?: Cost | null;
}
export interface RestaurantData {
  name?: string;
  placeId?: string | null;
  address?: string;
  at?: string | null; // local "YYYY-MM-DDTHH:mm"
  partySize?: string;
  confirmation?: string;
  notes?: string;
  cost?: Cost | null;
}
export interface RentalCarData {
  company?: string;
  pickUpLocation?: string;
  pickUpAt?: string | null;
  dropOffLocation?: string;
  dropOffAt?: string | null;
  confirmation?: string;
  notes?: string;
  cost?: Cost | null;
}
/** train, bus, ferry and cruise share one shape. */
export interface TransitData {
  carrier?: string;
  number?: string;
  from?: string;
  to?: string;
  /** Set when the stop was picked from the place search; gives it a spot on the map and a time zone. */
  fromPlaceId?: string | null;
  toPlaceId?: string | null;
  departAt?: string | null;
  arriveAt?: string | null;
  confirmation?: string;
  notes?: string;
  cost?: Cost | null;
}

export const EXPENSE_CATEGORIES = [
  "flights",
  "lodging",
  "carRental",
  "transit",
  "food",
  "drinks",
  "sightseeing",
  "activities",
  "shopping",
  "fuel",
  "groceries",
  "other",
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];
export const EXPENSE_CATEGORY_LABEL: Record<ExpenseCategory, string> = {
  flights: "Flights",
  lodging: "Lodging",
  carRental: "Car rental",
  transit: "Transit",
  food: "Food",
  drinks: "Drinks",
  sightseeing: "Sightseeing",
  activities: "Activities",
  shopping: "Shopping",
  fuel: "Fuel",
  groceries: "Groceries",
  other: "Other",
};

export interface Expense {
  id: string;
  description: string;
  amount: number;
  currency: string;
  category: ExpenseCategory;
  date: string | null;
  paidBy: string | null;
}

/** The part of a trip that edits (operations) act on. */
export interface TripDoc {
  trip: Trip;
  sections: Section[];
  blocks: Block[];
  expenses: Expense[];
}

export interface Member {
  userId: string;
  name: string;
  email: string;
  image: string | null;
  role: Role;
}

export interface OpeningPeriod {
  open: { day: number; hour: number; minute: number };
  close?: { day: number; hour: number; minute: number };
}
export interface PlaceDetails {
  rating?: number;
  ratingCount?: number;
  website?: string;
  phone?: string;
  mapsUrl?: string;
  types?: string[];
  /** Weekly hours. Absent means unknown; an empty array means no opening periods are listed. */
  periods?: OpeningPeriod[];
  weekdayText?: string[];
  photos?: { ref: string; attribution?: string }[];
  summary?: string;
  /** True while only the basics are known: hours, rating, phone and website have not been asked for yet. */
  partial?: boolean;
  /** When the hours, rating, phone and website were last fetched (ISO time). */
  fullAt?: string;
}
export interface PlaceInfo {
  id: string;
  name: string;
  address: string | null;
  lat: number | null;
  lng: number | null;
  details: PlaceDetails | null;
}

export interface AttachmentInfo {
  id: string;
  blockId: string | null;
  name: string;
  mime: string;
  size: number;
}

/** Everything the editor needs, as returned by GET /api/trips/:id. */
export interface TripSnapshot extends TripDoc {
  version: number;
  /** null = nothing chosen yet (a flat scene is drawn and a photo is looked up once). */
  cover: TripCover | null;
  role: Role;
  members: Member[];
  places: Record<string, PlaceInfo>;
  attachments: AttachmentInfo[];
  deleted: boolean;
}

/** Day and list colours. All dark enough for white numbers on top. */
export const SECTION_COLORS = ["#0a7c8c", "#c9452c", "#a16207", "#2a7d63", "#3b6fd4", "#7c5cd6", "#c2377a", "#44567a"];

/** A cover photo from Unsplash or Wikimedia Commons. Shown hotlinked, with the author credited. */
export interface CoverPhoto {
  kind: "photo";
  /** Where it came from. Absent means Unsplash (photos saved before Wikimedia was added). */
  source?: "unsplash" | "wikimedia";
  /** Unsplash photo id, or "wm:" + the Commons file name. */
  id: string;
  /** Unsplash "raw" image address (size parameters are added when shown), or a ready-sized Wikimedia thumbnail. */
  url: string;
  /** Dominant colour, shown while the photo loads. */
  color: string | null;
  author: string;
  authorUrl: string;
  pageUrl: string;
  /** Licence short name for Wikimedia photos, e.g. "CC BY-SA 4.0". */
  license?: string;
}
/** "none" = the photo was removed on purpose; keep the drawn scene and don't look one up again. */
export type TripCover = CoverPhoto | { kind: "none" };
