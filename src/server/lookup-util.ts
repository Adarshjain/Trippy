import "server-only";
import { eq } from "drizzle-orm";
import { getDb, schema } from "./db";

const TTL_MS = 7 * 24 * 60 * 60 * 1000;
const TIMEOUT_MS = 8000;

/** Reads a cached lookup result (kept for 7 days). A broken cache never breaks a lookup. */
export async function readLookupCache<T>(key: string): Promise<T | null> {
  try {
    const db = await getDb();
    const { routeCache } = schema;
    const hit = (await db.select().from(routeCache).where(eq(routeCache.key, key)).limit(1))[0];
    if (hit && Date.now() - hit.createdAt.getTime() < TTL_MS) return hit.data as T;
  } catch (err) {
    console.error("lookup cache read failed", err instanceof Error ? err.name : "error");
  }
  return null;
}

/** Stores a successful lookup result. Failures are never cached. */
export async function writeLookupCache(key: string, data: unknown): Promise<void> {
  try {
    const db = await getDb();
    const { routeCache } = schema;
    await db
      .insert(routeCache)
      .values({ key, data, createdAt: new Date() })
      .onConflictDoUpdate({ target: routeCache.key, set: { data, createdAt: new Date() } });
  } catch (err) {
    console.error("lookup cache write failed", err instanceof Error ? err.name : "error");
  }
}

/**
 * GETs JSON with an 8-second timeout. Returns null on any failure (network, timeout, 4xx/5xx, empty body),
 * logging only the provider and the reason, never the URL or key.
 */
export async function fetchJson(provider: string, url: string, headers?: Record<string, string>): Promise<unknown | null> {
  try {
    const res = await fetch(url, { headers: { accept: "application/json", ...headers }, signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
    if (res.status === 204) return null;
    if (!res.ok) {
      console.error(`${provider} lookup failed: HTTP ${res.status}`);
      return null;
    }
    return await res.json();
  } catch (err) {
    console.error(`${provider} lookup failed: ${err instanceof Error ? err.name : "error"}`);
    return null;
  }
}
