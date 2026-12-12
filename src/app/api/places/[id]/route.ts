import { NextResponse } from "next/server";
import { handler, requireUser } from "@/server/api";
import { getMaps, lookupPlace, saveStub } from "@/server/places";
import { HttpError } from "@/server/trips";

/**
 * One place, looked up as far as needed. With `token` it is a pick from the search box (and closes that billing session);
 * `name` and `addr` are what the suggestion showed, so a place can still be added when the lookup can't be made.
 */
export const GET = handler(async (request: Request, ctx: { params: Promise<{ id: string }> }) => {
  await requireUser();
  const { id } = await ctx.params;
  const q = new URL(request.url).searchParams;
  const sessionToken = q.get("token")?.slice(0, 64) || undefined;
  const name = q.get("name")?.trim().slice(0, 200) || undefined;
  const address = q.get("addr")?.trim().slice(0, 300) || null;

  const found = await lookupPlace(id, { want: "full", why: sessionToken ? "pick" : "open", sessionToken, name });
  if (found.place && found.place.lat !== null) return NextResponse.json({ place: found.place });
  if (found.state === "missing") throw new HttpError(404, "Place not found");
  if (!name) {
    throw new HttpError(
      503,
      found.state === "failed" ? "Couldn't load that place just now. Try again in a moment." : "The limit for looking places up is used up for now. Try again tomorrow.",
    );
  }

  // The lookup was refused. A plain search has its own allowance and knows where the place is.
  if (found.state !== "budget") {
    try {
      const hits = await getMaps().textSearch([name, address].filter(Boolean).join(", "), { limit: 3 });
      const hit = hits.find((h) => h.id === id);
      if (hit && hit.lat !== null) return NextResponse.json({ place: await saveStub({ ...hit, name }) });
    } catch (err) {
      console.error("Place search fallback failed", err);
    }
  }
  // Last resort: keep it by name. The pin and the rest are filled in when the trip is next opened after the limit resets.
  const place = await saveStub({ id, name, address, lat: null, lng: null });
  return NextResponse.json({ place, pending: place.lat === null });
});
