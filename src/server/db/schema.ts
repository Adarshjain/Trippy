import {
  pgTable,
  text,
  timestamp,
  integer,
  doublePrecision,
  jsonb,
  date,
  primaryKey,
  index,
} from "drizzle-orm/pg-core";
import type { TripCover } from "@/lib/trip/types";

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const users = pgTable("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  image: text("image"),
  googleSub: text("google_sub").unique(),
  createdAt: createdAt(),
});

/** id is the SHA-256 of the session token; the raw token only lives in the cookie. */
export const sessions = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

export const trips = pgTable(
  "trips",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    startDate: date("start_date", { mode: "string" }),
    endDate: date("end_date", { mode: "string" }),
    currency: text("currency").notNull().default("USD"),
    budgetAmount: doublePrecision("budget_amount"),
    /** Cover photo (see TripCover). null = not chosen yet. */
    cover: jsonb("cover").$type<TripCover>(),
    /** Bumped on every accepted change; clients poll it to detect tripmates' edits. */
    version: integer("version").notNull().default(1),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [index("trips_owner_idx").on(t.ownerId)],
);

export const tripMembers = pgTable(
  "trip_members",
  {
    tripId: text("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role").notNull(), // owner | edit | suggest | view
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.tripId, t.userId] }), index("trip_members_user_idx").on(t.userId)],
);

export const shareLinks = pgTable(
  "share_links",
  {
    token: text("token").primaryKey(),
    tripId: text("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(), // invite (login required, joins trip) | public (read-only, no login)
    role: text("role").notNull(), // edit | suggest | view
    createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [index("share_links_trip_idx").on(t.tripId)],
);

export const sections = pgTable(
  "sections",
  {
    id: text("id").primaryKey(),
    tripId: text("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(), // list | day
    title: text("title").notNull().default(""),
    date: date("date", { mode: "string" }),
    position: text("position").notNull(),
    note: jsonb("note"),
    color: text("color").notNull().default("#0a7c8c"),
    travelMode: text("travel_mode").notNull().default("drive"),
    createdAt: createdAt(),
  },
  (t) => [index("sections_trip_idx").on(t.tripId)],
);

export const blocks = pgTable(
  "blocks",
  {
    id: text("id").primaryKey(),
    tripId: text("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    sectionId: text("section_id")
      .notNull()
      .references(() => sections.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    position: text("position").notNull(),
    data: jsonb("data").notNull().$type<Record<string, unknown>>(),
    createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("blocks_trip_idx").on(t.tripId), index("blocks_section_idx").on(t.sectionId)],
);

export const expenses = pgTable(
  "expenses",
  {
    id: text("id").primaryKey(),
    tripId: text("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    description: text("description").notNull().default(""),
    amount: doublePrecision("amount").notNull(),
    currency: text("currency").notNull(),
    category: text("category").notNull().default("other"),
    date: date("date", { mode: "string" }),
    paidBy: text("paid_by").references(() => users.id, { onDelete: "set null" }),
    createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("expenses_trip_idx").on(t.tripId)],
);

export const attachments = pgTable(
  "attachments",
  {
    id: text("id").primaryKey(),
    tripId: text("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    blockId: text("block_id"),
    name: text("name").notNull(),
    mime: text("mime").notNull(),
    size: integer("size").notNull(),
    storageKey: text("storage_key").notNull(),
    uploadedBy: text("uploaded_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("attachments_trip_idx").on(t.tripId)],
);

/**
 * Place cache. The id is the provider's place id, which may be kept indefinitely;
 * everything else is refreshed when `fetchedAt` is older than the provider's allowed window.
 */
export const places = pgTable("places", {
  id: text("id").primaryKey(),
  provider: text("provider").notNull(),
  name: text("name").notNull(),
  address: text("address"),
  lat: doublePrecision("lat"),
  lng: doublePrecision("lng"),
  details: jsonb("details").$type<Record<string, unknown>>(),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }),
});

export const fxRates = pgTable(
  "fx_rates",
  {
    day: date("day", { mode: "string" }).notNull(),
    base: text("base").notNull(),
    rates: jsonb("rates").notNull().$type<Record<string, number>>(),
  },
  (t) => [primaryKey({ columns: [t.day, t.base] })],
);

export const routeCache = pgTable("route_cache", {
  key: text("key").primaryKey(),
  data: jsonb("data").notNull(),
  createdAt: createdAt(),
});
