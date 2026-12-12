import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { handler, readJson, requireUser } from "@/server/api";
import { getDb, schema } from "@/server/db";
import { dueLookups, lookupPlace } from "@/server/places";
import type { PlaceLevel } from "@/server/places/types";
import type { PlaceInfo } from "@/lib/trip/types";
import { placeIdsOf, requireRole } from "@/server/trips";

const BATCH = 10;
/** Blocks whose place is shown with hours, rating and photos. A bus stop or a station only needs its spot on the map. */
const RICH = new Set(["place", "lodging", "restaurant"]);

/**
 * Fills in what is missing or old for a trip's places, a few at a time: first where each one is, then its hours and rating.
 * The editor calls this in the background until `remaining` reaches 0. It stops by itself when the day's or the month's
 * allowance runs out, and does not refresh hours for a trip that is over.
 */
export const POST = handler(async (request: Request) => {
  const user = await requireUser();
  const { tripId } = z.object({ tripId: z.string().min(1) }).parse(await readJson(request));
  await requireRole(tripId, user, "view");
  const db = await getDb();
  const trip = (await db.select({ endDate: schema.trips.endDate }).from(schema.trips).where(eq(schema.trips.id, tripId)).limit(1))[0];
  const over = Boolean(trip?.endDate && trip.endDate < new Date().toISOString().slice(0, 10));
  const rows = await db
    .select({ type: schema.blocks.type, data: schema.blocks.data })
    .from(schema.blocks)
    .where(eq(schema.blocks.tripId, tripId));
  const rich = new Set(placeIdsOf(rows.filter((r) => RICH.has(r.type))));

  const todo = (await dueLookups(placeIdsOf(rows)))
    .map((d): { id: string; want: PlaceLevel } | null => {
      const full = d.full && rich.has(d.id) && !over;
      return full ? { id: d.id, want: "full" } : d.basic ? { id: d.id, want: "basic" } : null;
    })
    .filter((t) => t !== null)
    // Getting everything onto the map comes before the extras.
    .sort((a, b) => Number(a.want === "full") - Number(b.want === "full"));

  const places: Record<string, PlaceInfo> = {};
  let progressed = 0;
  let stopped = false;
  let noFull = false;
  for (const t of todo.slice(0, BATCH)) {
    if (t.want === "full" && noFull) continue;
    const res = await lookupPlace(t.id, { want: t.want, why: "background" });
    if (res.state === "limit") {
      // The day's cap is reached: asking for the rest would only fail the same way.
      stopped = true;
      break;
    }
    // The month's allowance for hours and ratings is spent; the basics may still have been fetched.
    if (res.state === "budget") noFull = true;
    if (res.fetched && res.place) {
      places[t.id] = res.place;
      progressed++;
    }
  }
  // If nothing moved, stop asking: the provider is unavailable or the allowance is spent.
  const remaining = stopped || progressed === 0 ? 0 : Math.max(0, todo.length - BATCH);
  return NextResponse.json({ places, remaining });
});
