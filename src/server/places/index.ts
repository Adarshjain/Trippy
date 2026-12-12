import "server-only";
import { eq, inArray } from "drizzle-orm";
import type { PlaceDetails, PlaceInfo } from "@/lib/trip/types";
import { getDb, schema } from "../db";
import { googleProvider } from "./google";
import { mockProvider } from "./mock";
import type { MapsProvider, PlaceRecord } from "./types";

/** Google lets place ids be stored indefinitely but other place data only briefly, so details are re-fetched. */
const FRESH_MS = 25 * 24 * 60 * 60 * 1000;

let cached: MapsProvider | undefined;
export function getMaps(): MapsProvider {
  if (cached) return cached;
  const key = process.env.GOOGLE_MAPS_SERVER_KEY;
  cached = key ? googleProvider(key) : mockProvider();
  return cached;
}

const providerOf = (placeId: string) => (placeId.startsWith("mock:") ? "mock" : "google");

type Row = typeof schema.places.$inferSelect;
const toInfo = (r: Row): PlaceInfo => ({
  id: r.id,
  name: r.name,
  address: r.address,
  lat: r.lat,
  lng: r.lng,
  details: (r.details as PlaceDetails | null) ?? null,
});
/** A place saved without photos is looked up again much sooner: usually the photos were just unavailable that day. */
const NO_PHOTO_FRESH_MS = 3 * 24 * 60 * 60 * 1000;
/** Until this moment the Google project had no billing, so Google sent no photos at all. Anything saved without photos before it is looked up again. */
const PHOTOS_SINCE = Date.parse("2026-12-12T13:30:00Z");
const isFresh = (r: Row) => {
  if (r.fetchedAt === null) return false;
  const hasPhotos = ((r.details as PlaceDetails | null)?.photos?.length ?? 0) > 0;
  if (!hasPhotos && r.fetchedAt.getTime() < PHOTOS_SINCE) return false;
  return Date.now() - r.fetchedAt.getTime() < (hasPhotos ? FRESH_MS : NO_PHOTO_FRESH_MS);
};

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

/** The maps provider could not be asked: "limit" when the day's allowance is used up, "failed" for anything else. */
export class PlaceLookupError extends Error {
  constructor(public reason: "limit" | "failed") {
    super(`Place lookup ${reason}`);
  }
}

/**
 * A place with full details, served from the cache when fresh.
 * With `strict`, a provider failure that leaves nothing to show is thrown as a PlaceLookupError instead of returning null,
 * so the caller can tell "no such place" from "couldn't ask".
 */
export async function getPlace(placeId: string, opts?: { sessionToken?: string; strict?: boolean }): Promise<PlaceInfo | null> {
  const db = await getDb();
  const row = (await db.select().from(schema.places).where(eq(schema.places.id, placeId)).limit(1))[0];
  const maps = getMaps();
  const canFetch = maps.id === providerOf(placeId);
  if (row && (isFresh(row) || !canFetch)) return toInfo(row);
  if (!canFetch) return null;
  try {
    const rec = await maps.details(placeId, opts);
    if (!rec) return row ? toInfo(row) : null;
    await savePlace(rec, { fetched: true });
    return { ...rec };
  } catch (err) {
    const limit = err instanceof Error && /\(429\)/.test(err.message);
    console.error(limit ? "Place details failed: daily limit reached" : "Place details failed", limit ? "" : err);
    if (opts?.strict && (limit || !row)) throw new PlaceLookupError(limit ? "limit" : "failed");
    return row ? toInfo(row) : null;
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

/** Ids among `ids` whose cached details are missing or too old and that the current provider can refresh. */
export async function stalePlaceIds(ids: string[]): Promise<string[]> {
  const unique = [...new Set(ids)].filter((id) => providerOf(id) === getMaps().id);
  if (!unique.length) return [];
  const db = await getDb();
  const rows = await db.select().from(schema.places).where(inArray(schema.places.id, unique));
  const fresh = new Set(rows.filter(isFresh).map((r) => r.id));
  return unique.filter((id) => !fresh.has(id));
}

export async function photoRefKnown(placeId: string, ref: string) {
  const db = await getDb();
  const row = (await db.select().from(schema.places).where(eq(schema.places.id, placeId)).limit(1))[0];
  const photos = (row?.details as PlaceDetails | null)?.photos ?? [];
  return photos.some((p) => p.ref === ref);
}
