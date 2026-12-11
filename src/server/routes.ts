import "server-only";
import { hash } from "node:crypto";
import { eq } from "drizzle-orm";
import type { TravelMode } from "@/lib/trip/types";
import { getDb, schema } from "./db";
import { getMaps } from "./places";
import type { LatLng, RouteLeg } from "./places/types";

const TTL_MS = 30 * 24 * 60 * 60 * 1000;
const round = (p: LatLng) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`;

/** Travel legs between consecutive points. Results are cached, since routes between fixed points rarely change. */
export async function getRoute(points: LatLng[], mode: TravelMode): Promise<RouteLeg[]> {
  if (points.length < 2) return [];
  const maps = getMaps();
  const key = hash("sha256", `${maps.id}|${mode}|${points.map(round).join(";")}`);
  const db = await getDb();
  const { routeCache } = schema;
  const hit = (await db.select().from(routeCache).where(eq(routeCache.key, key)).limit(1))[0];
  if (hit && Date.now() - hit.createdAt.getTime() < TTL_MS) return hit.data as RouteLeg[];
  const legs = await maps.route(points, mode);
  await db
    .insert(routeCache)
    .values({ key, data: legs, createdAt: new Date() })
    .onConflictDoUpdate({ target: routeCache.key, set: { data: legs, createdAt: new Date() } });
  return legs;
}
