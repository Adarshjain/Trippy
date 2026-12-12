import "server-only";
import { randomBytes } from "node:crypto";
import { and, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { generateKeyBetween } from "fractional-indexing";
import { eachDay, mergeData, type Op } from "@/lib/trip/ops";
import {
  SECTION_COLORS,
  canEdit,
  type Block,
  type BlockType,
  type Expense,
  type ExpenseCategory,
  type Member,
  type RichDoc,
  type Role,
  type Section,
  type TravelMode,
  type TripCover,
  type TripSnapshot,
} from "@/lib/trip/types";
import type { CurrentUser } from "./auth";
import { assignCover } from "./covers";
import { getDb, schema, type DB } from "./db";
import { getCachedPlaces } from "./places";

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

const { trips, tripMembers, sections, blocks, expenses, attachments, shareLinks, users } = schema;
type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];

export async function getRole(tripId: string, userId: string): Promise<Role | null> {
  const db = await getDb();
  const row = (
    await db
      .select({ role: tripMembers.role })
      .from(tripMembers)
      .where(and(eq(tripMembers.tripId, tripId), eq(tripMembers.userId, userId)))
      .limit(1)
  )[0];
  return (row?.role as Role | undefined) ?? null;
}

export async function requireRole(tripId: string, user: CurrentUser | null, need: "view" | "contribute" | "edit" | "owner") {
  if (!user) throw new HttpError(401, "Sign in to continue");
  const role = await getRole(tripId, user.id);
  if (!role) throw new HttpError(404, "Trip not found");
  const ok =
    need === "view" ||
    (need === "contribute" && role !== "view") ||
    (need === "edit" && canEdit(role)) ||
    (need === "owner" && role === "owner");
  if (!ok) throw new HttpError(403, "You don't have permission to do that");
  return role;
}

// ---------------------------------------------------------------- reading

export function placeIdsOf(blockRows: { type: string; data: Record<string, unknown> }[]) {
  const ids: string[] = [];
  for (const b of blockRows) {
    const id = b.data?.placeId;
    if ((b.type === "place" || b.type === "lodging" || b.type === "restaurant") && typeof id === "string" && id) ids.push(id);
    // Bus, train and boat stops picked from the place search.
    for (const key of ["fromPlaceId", "toPlaceId"] as const) {
      const stop = b.data?.[key];
      if (typeof stop === "string" && stop) ids.push(stop);
    }
  }
  return ids;
}

export async function loadSnapshot(tripId: string, role: Role): Promise<TripSnapshot | null> {
  const db = await getDb();
  const trip = (await db.select().from(trips).where(eq(trips.id, tripId)).limit(1))[0];
  if (!trip) return null;
  const [sectionRows, blockRows, expenseRows, attachmentRows, memberRows] = await Promise.all([
    db.select().from(sections).where(eq(sections.tripId, tripId)),
    db.select().from(blocks).where(eq(blocks.tripId, tripId)),
    db.select().from(expenses).where(eq(expenses.tripId, tripId)),
    db.select().from(attachments).where(eq(attachments.tripId, tripId)),
    db
      .select({ userId: users.id, name: users.name, email: users.email, image: users.image, role: tripMembers.role })
      .from(tripMembers)
      .innerJoin(users, eq(users.id, tripMembers.userId))
      .where(eq(tripMembers.tripId, tripId)),
  ]);
  const publicView = role === "view";
  return {
    version: trip.version,
    role,
    cover: trip.cover ?? null,
    deleted: trip.deletedAt !== null,
    trip: {
      id: trip.id,
      title: trip.title,
      startDate: trip.startDate,
      endDate: trip.endDate,
      currency: trip.currency,
      budgetAmount: trip.budgetAmount,
    },
    sections: sectionRows.map(
      (s): Section => ({
        id: s.id,
        kind: s.kind as Section["kind"],
        title: s.title,
        date: s.date,
        position: s.position,
        note: (s.note as RichDoc | null) ?? null,
        color: s.color,
        travelMode: s.travelMode as TravelMode,
      }),
    ),
    blocks: blockRows.map(
      (b): Block => ({
        id: b.id,
        sectionId: b.sectionId,
        type: b.type as BlockType,
        position: b.position,
        data: b.data ?? {},
        createdBy: b.createdBy,
      }),
    ),
    expenses: expenseRows.map(
      (e): Expense => ({
        id: e.id,
        description: e.description,
        amount: e.amount,
        currency: e.currency,
        category: e.category as ExpenseCategory,
        date: e.date,
        paidBy: e.paidBy,
      }),
    ),
    attachments: attachmentRows.map((a) => ({ id: a.id, blockId: a.blockId, name: a.name, mime: a.mime, size: a.size })),
    members: memberRows.map(
      (m): Member => ({
        userId: m.userId,
        name: m.name,
        // Viewers (including anyone with a public link) don't get tripmates' email addresses.
        email: publicView ? "" : m.email,
        image: m.image,
        role: m.role as Role,
      }),
    ),
    places: await getCachedPlaces(placeIdsOf(blockRows)),
  };
}

export interface TripCard {
  id: string;
  title: string;
  startDate: string | null;
  endDate: string | null;
  updatedAt: string;
  deletedAt: string | null;
  role: Role;
  placeCount: number;
  memberCount: number;
  cover: TripCover | null;
  /** The first few people on the trip, owner first, for the avatars on the card. */
  people: { name: string; image: string | null }[];
}

export async function listTrips(userId: string, opts: { trashed: boolean }): Promise<TripCard[]> {
  const db = await getDb();
  const rows = await db
    .select({ trip: trips, role: tripMembers.role })
    .from(tripMembers)
    .innerJoin(trips, eq(trips.id, tripMembers.tripId))
    .where(and(eq(tripMembers.userId, userId), opts.trashed ? isNotNull(trips.deletedAt) : isNull(trips.deletedAt)))
    .orderBy(desc(trips.updatedAt));
  // Only the owner sees a trip in their trash.
  const visible = rows.filter((r) => !opts.trashed || r.role === "owner");
  const ids = visible.map((r) => r.trip.id);
  if (!ids.length) return [];
  const [placeCounts, memberCounts, memberRows] = await Promise.all([
    db
      .select({ tripId: blocks.tripId, n: sql<number>`count(*)::int` })
      .from(blocks)
      .where(and(inArray(blocks.tripId, ids), eq(blocks.type, "place")))
      .groupBy(blocks.tripId),
    db
      .select({ tripId: tripMembers.tripId, n: sql<number>`count(*)::int` })
      .from(tripMembers)
      .where(inArray(tripMembers.tripId, ids))
      .groupBy(tripMembers.tripId),
    db
      .select({ tripId: tripMembers.tripId, role: tripMembers.role, name: users.name, image: users.image })
      .from(tripMembers)
      .innerJoin(users, eq(users.id, tripMembers.userId))
      .where(inArray(tripMembers.tripId, ids))
      .orderBy(tripMembers.createdAt),
  ]);
  const pc = new Map(placeCounts.map((r) => [r.tripId, r.n]));
  const mc = new Map(memberCounts.map((r) => [r.tripId, r.n]));
  const people = new Map<string, TripCard["people"]>();
  for (const m of memberRows.sort((a, b) => Number(b.role === "owner") - Number(a.role === "owner"))) {
    const list = people.get(m.tripId) ?? [];
    if (list.length < 4) list.push({ name: m.name, image: m.image });
    people.set(m.tripId, list);
  }
  return visible.map(({ trip, role }) => ({
    id: trip.id,
    title: trip.title,
    startDate: trip.startDate,
    endDate: trip.endDate,
    updatedAt: trip.updatedAt.toISOString(),
    deletedAt: trip.deletedAt?.toISOString() ?? null,
    role: role as Role,
    placeCount: pc.get(trip.id) ?? 0,
    memberCount: mc.get(trip.id) ?? 1,
    cover: trip.cover ?? null,
    people: people.get(trip.id) ?? [],
  }));
}

// ---------------------------------------------------------------- creating

export interface NewTripInput {
  title: string;
  startDate?: string | null;
  endDate?: string | null;
  currency?: string;
  /** Pre-built content (used by the importers). When absent, a default list and one section per day are created. */
  sections?: Section[];
  blocks?: Omit<Block, "createdBy">[];
  expenses?: Expense[];
  budgetAmount?: number | null;
}

export async function createTrip(user: CurrentUser, input: NewTripInput): Promise<string> {
  const db = await getDb();
  const tripId = nanoid(12);
  const startDate = input.startDate || null;
  const endDate = input.endDate || startDate;
  let sectionRows = input.sections;
  if (!sectionRows) {
    let pos = generateKeyBetween(null, null);
    sectionRows = [
      { id: nanoid(12), kind: "list", title: "Places to visit", date: null, position: pos, note: null, color: SECTION_COLORS[5], travelMode: "drive" },
    ];
    const days = startDate && endDate ? eachDay(startDate, endDate) : [];
    days.forEach((date, i) => {
      pos = generateKeyBetween(pos, null);
      sectionRows!.push({
        id: nanoid(12),
        kind: "day",
        title: "",
        date,
        position: pos,
        note: null,
        color: SECTION_COLORS[i % SECTION_COLORS.length],
        travelMode: "drive",
      });
    });
  }
  await db.transaction(async (tx) => {
    await tx.insert(trips).values({
      id: tripId,
      ownerId: user.id,
      title: input.title.trim().slice(0, 200) || "Untitled trip",
      startDate,
      endDate,
      currency: input.currency ?? "INR",
      budgetAmount: input.budgetAmount ?? null,
    });
    await tx.insert(tripMembers).values({ tripId, userId: user.id, role: "owner" });
    if (sectionRows!.length) await tx.insert(sections).values(sectionRows!.map((s) => ({ ...s, tripId })));
    const blockRows = input.blocks ?? [];
    for (let i = 0; i < blockRows.length; i += 200) {
      await tx.insert(blocks).values(blockRows.slice(i, i + 200).map((b) => ({ ...b, tripId, createdBy: user.id })));
    }
    if (input.expenses?.length) {
      await tx.insert(expenses).values(input.expenses.map((e) => ({ ...e, tripId, createdBy: user.id })));
    }
  });
  // A photo for the card, looked up from the trip's name. Quick, and never in the way of creating the trip.
  await assignCover(tripId, input.title);
  return tripId;
}

// ---------------------------------------------------------------- editing

async function inTrip(tx: Tx, table: typeof sections | typeof blocks | typeof expenses, tripId: string, id: string) {
  const row = (await tx.select({ id: table.id }).from(table).where(and(eq(table.id, id), eq(table.tripId, tripId))).limit(1))[0];
  return Boolean(row);
}

/** Is someone with the "suggest" role allowed to run this operation? Returns the (possibly adjusted) op, or null. */
async function suggesterOp(tx: Tx, tripId: string, user: CurrentUser, op: Op): Promise<Op | null> {
  if (op.t === "block.create") {
    if (op.block.type !== "place" && op.block.type !== "note") return null;
    return { ...op, block: { ...op.block, data: { ...op.block.data, suggested: true } } };
  }
  if (op.t === "block.update" || op.t === "block.delete") {
    const row = (await tx.select().from(blocks).where(and(eq(blocks.id, op.id), eq(blocks.tripId, tripId))).limit(1))[0];
    if (!row || row.createdBy !== user.id || row.data?.suggested !== true) return null;
    if (op.t === "block.update" && op.patch.data && "suggested" in op.patch.data) return null;
    return op;
  }
  return null;
}

async function runOp(tx: Tx, tripId: string, user: CurrentUser, op: Op) {
  switch (op.t) {
    case "trip.update": {
      if (Object.keys(op.patch).length) await tx.update(trips).set(op.patch).where(eq(trips.id, tripId));
      return;
    }
    case "section.create": {
      await tx
        .insert(sections)
        .values({ ...op.section, tripId })
        .onConflictDoNothing();
      return;
    }
    case "section.update": {
      if (Object.keys(op.patch).length)
        await tx.update(sections).set(op.patch).where(and(eq(sections.id, op.id), eq(sections.tripId, tripId)));
      return;
    }
    case "section.delete": {
      await tx.delete(sections).where(and(eq(sections.id, op.id), eq(sections.tripId, tripId)));
      return;
    }
    case "block.create": {
      if (!(await inTrip(tx, sections, tripId, op.block.sectionId))) return;
      await tx
        .insert(blocks)
        .values({ ...op.block, tripId, createdBy: user.id })
        .onConflictDoNothing();
      return;
    }
    case "block.update": {
      const row = (await tx.select().from(blocks).where(and(eq(blocks.id, op.id), eq(blocks.tripId, tripId))).limit(1))[0];
      if (!row) return;
      const set: Partial<typeof blocks.$inferInsert> = {};
      if (op.patch.sectionId && (await inTrip(tx, sections, tripId, op.patch.sectionId))) set.sectionId = op.patch.sectionId;
      if (op.patch.position) set.position = op.patch.position;
      if (op.patch.data) set.data = mergeData(row.data ?? {}, op.patch.data);
      if (Object.keys(set).length) await tx.update(blocks).set(set).where(eq(blocks.id, op.id));
      return;
    }
    case "block.delete": {
      await tx.delete(blocks).where(and(eq(blocks.id, op.id), eq(blocks.tripId, tripId)));
      return;
    }
    case "expense.create": {
      await tx
        .insert(expenses)
        .values({ ...op.expense, tripId, createdBy: user.id })
        .onConflictDoNothing();
      return;
    }
    case "expense.update": {
      if (Object.keys(op.patch).length)
        await tx.update(expenses).set(op.patch).where(and(eq(expenses.id, op.id), eq(expenses.tripId, tripId)));
      return;
    }
    case "expense.delete": {
      await tx.delete(expenses).where(and(eq(expenses.id, op.id), eq(expenses.tripId, tripId)));
      return;
    }
  }
}

/** Applies a batch of operations atomically and returns the trip's new version. */
export async function applyTripOps(tripId: string, user: CurrentUser, role: Role, ops: Op[]): Promise<number> {
  if (role === "view") throw new HttpError(403, "This trip is view-only for you");
  const db = await getDb();
  return db.transaction(async (tx) => {
    for (const raw of ops) {
      let op: Op | null = raw;
      if (role === "suggest") op = await suggesterOp(tx, tripId, user, raw);
      if (!op) throw new HttpError(403, "You can only add and change your own suggestions");
      await runOp(tx, tripId, user, op);
    }
    const [row] = await tx
      .update(trips)
      .set({ version: sql`${trips.version} + 1`, updatedAt: new Date() })
      .where(eq(trips.id, tripId))
      .returning({ version: trips.version });
    if (!row) throw new HttpError(404, "Trip not found");
    return row.version;
  });
}

export async function bumpVersion(tripId: string) {
  const db = await getDb();
  await db
    .update(trips)
    .set({ version: sql`${trips.version} + 1`, updatedAt: new Date() })
    .where(eq(trips.id, tripId));
}

export async function getVersion(tripId: string) {
  const db = await getDb();
  const row = (await db.select({ version: trips.version }).from(trips).where(eq(trips.id, tripId)).limit(1))[0];
  return row?.version ?? null;
}

// ---------------------------------------------------------------- trash

export async function setTrashed(tripId: string, trashed: boolean) {
  const db = await getDb();
  await db
    .update(trips)
    .set({ deletedAt: trashed ? new Date() : null })
    .where(eq(trips.id, tripId));
}

/** Permanently removes a trip. Returns the storage keys of its attachments so the files can be deleted too. */
export async function deleteTripForever(tripId: string): Promise<string[]> {
  const db = await getDb();
  const files = await db.select({ key: attachments.storageKey }).from(attachments).where(eq(attachments.tripId, tripId));
  await db.delete(trips).where(eq(trips.id, tripId));
  return files.map((f) => f.key);
}

// ---------------------------------------------------------------- sharing

export interface ShareLinkInfo {
  token: string;
  kind: "invite" | "public";
  role: Role;
}

export async function listShareLinks(tripId: string): Promise<ShareLinkInfo[]> {
  const db = await getDb();
  const rows = await db
    .select()
    .from(shareLinks)
    .where(and(eq(shareLinks.tripId, tripId), isNull(shareLinks.revokedAt)));
  return rows.map((r) => ({ token: r.token, kind: r.kind as ShareLinkInfo["kind"], role: r.role as Role }));
}

/** One active link per (kind, role); asking again returns the existing one. */
export async function ensureShareLink(tripId: string, userId: string, kind: "invite" | "public", role: Role) {
  const existing = (await listShareLinks(tripId)).find((l) => l.kind === kind && l.role === role);
  if (existing) return existing.token;
  const db = await getDb();
  const token = randomBytes(18).toString("base64url");
  await db.insert(shareLinks).values({ token, tripId, kind, role, createdBy: userId });
  return token;
}

export async function revokeShareLink(tripId: string, token: string) {
  const db = await getDb();
  await db
    .update(shareLinks)
    .set({ revokedAt: new Date() })
    .where(and(eq(shareLinks.token, token), eq(shareLinks.tripId, tripId)));
}

export async function findShareLink(token: string, kind: "invite" | "public") {
  const db = await getDb();
  const row = (
    await db
      .select({ link: shareLinks, title: trips.title, deletedAt: trips.deletedAt })
      .from(shareLinks)
      .innerJoin(trips, eq(trips.id, shareLinks.tripId))
      .where(and(eq(shareLinks.token, token), eq(shareLinks.kind, kind), isNull(shareLinks.revokedAt)))
      .limit(1)
  )[0];
  if (!row || row.deletedAt) return null;
  return { tripId: row.link.tripId, role: row.link.role as Role, title: row.title };
}

const RANK: Record<Role, number> = { view: 0, suggest: 1, edit: 2, owner: 3 };

/** Adds the user to the trip, never lowering a role they already have. */
export async function joinTrip(tripId: string, userId: string, role: Role) {
  const db = await getDb();
  const current = await getRole(tripId, userId);
  if (current && RANK[current] >= RANK[role]) return;
  await db
    .insert(tripMembers)
    .values({ tripId, userId, role })
    .onConflictDoUpdate({ target: [tripMembers.tripId, tripMembers.userId], set: { role } });
  await bumpVersion(tripId);
}

export async function setMemberRole(tripId: string, userId: string, role: Role | null) {
  const db = await getDb();
  const current = await getRole(tripId, userId);
  if (!current) throw new HttpError(404, "Not a member of this trip");
  if (current === "owner") throw new HttpError(400, "The owner's access can't be changed");
  if (role === null) {
    await db.delete(tripMembers).where(and(eq(tripMembers.tripId, tripId), eq(tripMembers.userId, userId)));
  } else {
    if (role === "owner") throw new HttpError(400, "A trip has one owner");
    await db.update(tripMembers).set({ role }).where(and(eq(tripMembers.tripId, tripId), eq(tripMembers.userId, userId)));
  }
  await bumpVersion(tripId);
}
