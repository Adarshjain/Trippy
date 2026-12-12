import "server-only";
import { eq, inArray, sql } from "drizzle-orm";
import type { PlaceDetails, PlaceInfo } from "@/lib/trip/types";
import { getDb, schema } from "../db";
import { googleProvider } from "./google";
import { mockProvider } from "./mock";
import type { MapsProvider, PlaceLevel, PlaceRecord } from "./types";

/** Google lets place ids be stored indefinitely but other place data only briefly, so places are looked up again after this long. */
const FRESH_MS = 25 * 24 * 60 * 60 * 1000;
/** How long the address of a photo is reused before asking for it again. A dead one is replaced as soon as the browser reports it. */
const PHOTO_URL_MS = 14 * 24 * 60 * 60 * 1000;
/** Until this moment the Google project had no billing, so Google sent no photos at all. Anything saved without photos before it is looked up again. */
const PHOTOS_SINCE = Date.parse("2026-12-12T13:30:00Z");

let cached: MapsProvider | undefined;
export function getMaps(): MapsProvider {
  if (cached) return cached;
  const key = process.env.GOOGLE_MAPS_SERVER_KEY;
  cached = key ? googleProvider(key) : mockProvider();
  return cached;
}

const providerOf = (placeId: string) => (placeId.startsWith("mock:") ? "mock" : "google");

type Row = typeof schema.places.$inferSelect;
/** What is kept with a place on the server only. */
type Stored = PlaceDetails & {
  /** Photo addresses already asked for, by `${ref}@${width}`. */
  photoUrls?: Record<string, { url: string; at: number }>;
  /** Which allowance the last full lookup came out of. */
  fullVia?: "pick" | "lookup";
};
const stored = (r: Row | undefined) => (r?.details as Stored | null | undefined) ?? null;

/** The details without the server's own bookkeeping. */
function shown(d: Stored | null): PlaceDetails | null {
  if (!d) return null;
  const out: Stored = { ...d };
  delete out.photoUrls;
  delete out.fullVia;
  return out;
}
const toInfo = (r: Row): PlaceInfo => ({ id: r.id, name: r.name, address: r.address, lat: r.lat, lng: r.lng, details: shown(stored(r)) });

/** The basics (position, kind, photos) are missing or old. */
const basicsDue = (r: Row | undefined) => {
  if (!r || r.fetchedAt === null || r.lat === null) return true;
  const hasPhotos = (stored(r)?.photos?.length ?? 0) > 0;
  if (!hasPhotos && r.fetchedAt.getTime() < PHOTOS_SINCE) return true;
  return Date.now() - r.fetchedAt.getTime() > FRESH_MS;
};
/** When the hours, rating, phone and website were last fetched, or null if never. */
const fullAtOf = (r: Row | undefined) => {
  const d = stored(r);
  if (!r || !d || d.partial) return null;
  // Rows saved before the two levels existed were always full.
  return (d.fullAt ? Date.parse(d.fullAt) : NaN) || r.fetchedAt?.getTime() || null;
};
const fullDue = (r: Row | undefined) => {
  const at = fullAtOf(r);
  return at === null || Date.now() - at > FRESH_MS;
};

/**
 * What Google gives away each month, per kind of request. After that it does not stop: it charges for every call.
 * So the app keeps count and stays under these (a tenth below each allowance, to leave room for miscounting).
 * Accounts billed in India get seven times as much; set GOOGLE_MAPS_PRICING=india once that is confirmed on a bill.
 */
interface Allowance {
  /** Full lookups that close a search session. Google bills these as their own kind, and the typing before them is then free. */
  pickFull: number;
  /** Full lookups outside a search: opening a place, and filling in imported trips in the background. */
  otherFull: number;
  /** Basic lookups: position, kind and photo list only. */
  basic: number;
  /** Photo addresses. */
  photos: number;
}
const ALLOWANCE: Record<"global" | "india", Allowance> = {
  global: { pickFull: 900, otherFull: 900, basic: 9000, photos: 900 },
  india: { pickFull: 6300, otherFull: 6300, basic: 63000, photos: 6300 },
};
export const allowance = (): Allowance => ALLOWANCE[process.env.GOOGLE_MAPS_PRICING === "india" ? "india" : "global"];
/** The background fill-in leaves this much of its allowance for places someone actually opens. */
const BACKGROUND_SHARE = 0.7;

export interface Usage {
  pickFull: number;
  otherFull: number;
  basic: number;
  photos: number;
}

/** How much of each allowance has gone this calendar month, counted from what is saved. */
export async function monthUsage(): Promise<Usage> {
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const iso = start.toISOString();
  const p = schema.places;
  const db = await getDb();
  const [r] = await db
    .select({
      lookups: sql<number>`count(*) filter (where ${p.fetchedAt} >= ${iso}::timestamptz)`.mapWith(Number),
      pickFull: sql<number>`count(*) filter (where ${p.details}->>'fullAt' >= ${iso} and ${p.details}->>'fullVia' = 'pick')`.mapWith(Number),
      full: sql<number>`count(*) filter (where ${p.details}->>'fullAt' >= ${iso})`.mapWith(Number),
      photos: sql<number>`coalesce(sum((select count(*) from jsonb_each(case when jsonb_typeof(${p.details}->'photoUrls') = 'object' then ${p.details}->'photoUrls' else '{}'::jsonb end) as e where (e.value->>'at')::bigint >= ${start.getTime()})), 0)`.mapWith(
        Number,
      ),
    })
    .from(p);
  const pickFull = r?.pickFull ?? 0;
  const full = r?.full ?? 0;
  return { pickFull, otherFull: full - pickFull, basic: Math.max(0, (r?.lookups ?? 0) - full), photos: r?.photos ?? 0 };
}

export async function savePlace(rec: PlaceRecord, opts: { fetched: boolean }) {
  const db = await getDb();
  const values = {
    id: rec.id,
    provider: providerOf(rec.id),
    name: rec.name,
    address: rec.address,
    lat: rec.lat,
    lng: rec.lng,
    details: (rec.details ?? null) as Record<string, unknown> | null,
    fetchedAt: opts.fetched ? new Date() : null,
  };
  if (opts.fetched) {
    const set = { name: values.name, address: values.address, lat: values.lat, lng: values.lng, details: values.details, fetchedAt: values.fetchedAt };
    await db.insert(schema.places).values(values).onConflictDoUpdate({ target: schema.places.id, set });
  } else {
    // Imported data never overwrites something we already fetched from the provider.
    await db.insert(schema.places).values(values).onConflictDoNothing();
  }
}

/**
 * Keeps a place that could not be looked up properly: its name, and its position when another source knew it.
 * It counts as never fetched, so the next background fill-in completes it. Never replaces a copy that has a position.
 */
export async function saveStub(rec: { id: string; name: string; address: string | null; lat: number | null; lng: number | null }): Promise<PlaceInfo> {
  const db = await getDb();
  const row = (await db.select().from(schema.places).where(eq(schema.places.id, rec.id)).limit(1))[0];
  if (row && row.lat !== null) return toInfo(row);
  const values = { ...rec, provider: providerOf(rec.id), details: null, fetchedAt: null };
  const set = { name: rec.name, address: rec.address, lat: rec.lat, lng: rec.lng };
  await db.insert(schema.places).values(values).onConflictDoUpdate({ target: schema.places.id, set });
  return { ...rec, details: null };
}

/** What a fresh answer from the provider becomes once joined with what was already saved. */
function merge(row: Row | undefined, rec: PlaceRecord, level: PlaceLevel, via: "pick" | "lookup"): PlaceRecord {
  const old = stored(row);
  const fresh = (rec.details ?? {}) as Stored;
  const photos = fresh.photos?.length ? fresh.photos : old?.photos;
  // Photo addresses already paid for stay usable for the photos that are still there.
  const refs = new Set((photos ?? []).map((ph) => ph.ref));
  const photoUrls = Object.fromEntries(Object.entries(old?.photoUrls ?? {}).filter(([key]) => refs.has(key.slice(0, key.lastIndexOf("@")))));
  let details: Stored;
  if (level === "full") details = { ...fresh, photos, fullVia: via };
  else if (old && !old.partial) {
    // A basic lookup over a full copy: keep the hours and rating, refresh the rest.
    const fullAt = old.fullAt ?? row?.fetchedAt?.toISOString();
    details = { ...old, mapsUrl: fresh.mapsUrl ?? old.mapsUrl, types: fresh.types ?? old.types, photos, fullAt };
  } else details = { ...fresh, photos, partial: true };
  if (Object.keys(photoUrls).length) details.photoUrls = photoUrls;
  else delete details.photoUrls;
  return { ...rec, details };
}

export type LookupState =
  /** A usable copy is returned (fresh from the provider, or still current). */
  | "ok"
  /** The provider's daily cap is used up. */
  | "limit"
  /** This month's free allowance for what was wanted is used up; what is saved is returned. */
  | "budget"
  /** The provider could not be reached or refused. */
  | "failed"
  /** There is no such place. */
  | "missing";
export interface Lookup {
  place: PlaceInfo | null;
  state: LookupState;
  /** True when the provider was asked and what is returned is new. */
  fetched?: boolean;
}

/**
 * A place, looked up only as far as needed and as far as the month's free allowances go.
 *
 * `want: "full"` also gets hours, rating, phone and website. Those come from a small allowance, so when it is used up
 * the basics are fetched instead (a ten times larger one) and the place is still usable, just without those extras.
 * `why` says which allowance a full lookup comes out of: "pick" closes a search session, "open" is someone opening
 * a place, "background" is the automatic fill-in, which leaves part of its allowance for the other two.
 */
export async function lookupPlace(
  placeId: string,
  opts: { want: PlaceLevel; why: "pick" | "open" | "background"; sessionToken?: string; name?: string },
): Promise<Lookup> {
  const db = await getDb();
  const row = (await db.select().from(schema.places).where(eq(schema.places.id, placeId)).limit(1))[0];
  const saved = row ? toInfo(row) : null;
  const maps = getMaps();
  if (maps.id !== providerOf(placeId)) return { place: saved, state: saved ? "ok" : "missing" };

  const needBasic = basicsDue(row);
  const needFull = opts.want === "full" && fullDue(row);
  if (!needBasic && !needFull) return { place: saved, state: "ok" };

  const used = await monthUsage();
  const free = allowance();
  const fullLeft = opts.why === "pick" ? used.pickFull < free.pickFull : used.otherFull < free.otherFull * (opts.why === "background" ? BACKGROUND_SHARE : 1);
  const level: PlaceLevel | null = needFull && fullLeft ? "full" : needBasic && used.basic < free.basic ? "basic" : null;
  if (!level) return { place: saved, state: "budget" };

  try {
    const rec = await maps.details(placeId, {
      level,
      // The token ties the lookup to the typing before it, which changes how both are billed. Only a pick has one.
      sessionToken: opts.why === "pick" ? opts.sessionToken : undefined,
      name: opts.name || row?.name,
    });
    if (!rec) return { place: saved, state: saved ? "ok" : "missing" };
    const merged = merge(row, rec, level, opts.why === "pick" ? "pick" : "lookup");
    await savePlace(merged, { fetched: true });
    return { place: { ...merged, details: shown(merged.details as Stored) }, state: needFull && level === "basic" ? "budget" : "ok", fetched: true };
  } catch (err) {
    const limit = err instanceof Error && /\(429\)/.test(err.message);
    console.error(limit ? "Place lookup failed: daily limit reached" : "Place lookup failed", limit ? "" : err);
    return { place: saved, state: limit ? "limit" : "failed" };
  }
}

/** Cached rows for many places at once. Never calls the provider; missing ids are simply absent. */
export async function getCachedPlaces(ids: string[]): Promise<Record<string, PlaceInfo>> {
  const unique = [...new Set(ids)];
  if (!unique.length) return {};
  const db = await getDb();
  const rows = await db.select().from(schema.places).where(inArray(schema.places.id, unique));
  return Object.fromEntries(rows.map((r) => [r.id, toInfo(r)]));
}

/** For each of `ids` the current provider can look up: whether its basics, and its hours and rating, are missing or old. */
export async function dueLookups(ids: string[]): Promise<{ id: string; basic: boolean; full: boolean }[]> {
  const unique = [...new Set(ids)].filter((id) => providerOf(id) === getMaps().id);
  if (!unique.length) return [];
  const db = await getDb();
  const rows = new Map((await db.select().from(schema.places).where(inArray(schema.places.id, unique))).map((r) => [r.id, r]));
  return unique.map((id) => ({ id, basic: basicsDue(rows.get(id)), full: fullDue(rows.get(id)) })).filter((d) => d.basic || d.full);
}

const PHOTO_WIDTHS = [320, 640, 1200];

/**
 * An address for one of a place's photos, or null. Each new address costs a request from a small monthly allowance,
 * so one is reused for everyone until it is old, or until a browser reports that it stopped working (`fresh`).
 */
export async function photoLink(placeId: string, ref: string, width: number, fresh = false): Promise<string | null> {
  const db = await getDb();
  const row = (await db.select().from(schema.places).where(eq(schema.places.id, placeId)).limit(1))[0];
  const details = stored(row);
  // Only photos we already know about for that place can be asked for.
  if (!row || !details?.photos?.some((ph) => ph.ref === ref)) return null;
  const w = PHOTO_WIDTHS.find((x) => x >= width) ?? PHOTO_WIDTHS[PHOTO_WIDTHS.length - 1];
  const key = `${ref}@${w}`;
  const known = details.photoUrls?.[key];
  const age = known ? Date.now() - known.at : Infinity;
  // A "this one is broken" report is only believed for an address that has been around a little while.
  if (known && age < PHOTO_URL_MS && !(fresh && age > 10 * 60 * 1000)) return known.url;
  if ((await monthUsage()).photos >= allowance().photos) return known?.url ?? null;
  const url = await getMaps().photoUrl(ref, w);
  if (!url) return known?.url ?? null;
  const refs = new Set(details.photos.map((ph) => ph.ref));
  const photoUrls = Object.fromEntries(Object.entries(details.photoUrls ?? {}).filter(([k]) => refs.has(k.slice(0, k.lastIndexOf("@")))));
  photoUrls[key] = { url, at: Date.now() };
  await db
    .update(schema.places)
    .set({ details: { ...details, photoUrls } as Record<string, unknown> })
    .where(eq(schema.places.id, placeId));
  return url;
}
