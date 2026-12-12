import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { handler, readJson, requireUser } from "@/server/api";
import { getDb, schema } from "@/server/db";
import { getPlace, PlaceLookupError, stalePlaceIds } from "@/server/places";
import type { PlaceInfo } from "@/lib/trip/types";
import { placeIdsOf, requireRole } from "@/server/trips";

const BATCH = 10;

/**
 * Fills in details (hours, rating, photos...) for a trip's places whose cached copy is missing or old,
 * a few at a time. The editor calls this in the background until `remaining` reaches 0.
 */
export const POST = handler(async (request: Request) => {
  const user = await requireUser();
  const { tripId } = z.object({ tripId: z.string().min(1) }).parse(await readJson(request));
  await requireRole(tripId, user, "view");
  const db = await getDb();
  const rows = await db
    .select({ type: schema.blocks.type, data: schema.blocks.data })
    .from(schema.blocks)
    .where(eq(schema.blocks.tripId, tripId));
  const stale = await stalePlaceIds(placeIdsOf(rows));
  const places: Record<string, PlaceInfo> = {};
  let failed = 0;
  let limited = false;
  for (const id of stale.slice(0, BATCH)) {
    try {
      const place = await getPlace(id, { strict: true });
      if (place?.details) places[id] = place;
      else failed++;
    } catch (err) {
      if (!(err instanceof PlaceLookupError)) throw err;
      failed++;
      // The day's allowance is gone: asking for the rest would only fail the same way.
      if (err.reason === "limit") {
        limited = true;
        break;
      }
    }
  }
  // If nothing could be refreshed, stop asking; the provider is probably unavailable.
  const remaining = limited || failed === Math.min(stale.length, BATCH) ? 0 : Math.max(0, stale.length - BATCH);
  return NextResponse.json({ places, remaining });
});
