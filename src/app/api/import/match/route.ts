import { NextResponse } from "next/server";
import { z } from "zod";
import { handler, readJson, requireUser } from "@/server/api";
import { getMaps, savePlace } from "@/server/places";
import type { PlaceRecord } from "@/server/places/types";

const body = z.object({ queries: z.array(z.string().trim().min(1).max(300)).min(1).max(120) });

/** Finds the real place behind each free-text name in an imported itinerary. */
export const POST = handler(async (request: Request) => {
  await requireUser();
  const { queries } = body.parse(await readJson(request));
  const maps = getMaps();
  const cache = new Map<string, Promise<PlaceRecord | null>>();
  const lookup = (q: string) => {
    const key = q.toLowerCase();
    if (!cache.has(key)) {
      cache.set(
        key,
        maps
          .textSearch(q, { limit: 1 })
          .then((r) => r[0] ?? null)
          .catch((err) => {
            console.error("Place search failed", err);
            return null;
          }),
      );
    }
    return cache.get(key)!;
  };
  const matches: (PlaceRecord | null)[] = [];
  for (let i = 0; i < queries.length; i += 5) {
    matches.push(...(await Promise.all(queries.slice(i, i + 5).map(lookup))));
  }
  for (const m of new Set(matches)) if (m) await savePlace(m, { fetched: false });
  return NextResponse.json({
    provider: maps.id,
    matches: matches.map((m) => m && { placeId: m.id, name: m.name, address: m.address, lat: m.lat, lng: m.lng }),
  });
});
