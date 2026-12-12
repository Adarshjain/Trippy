import { NextResponse } from "next/server";
import { handler, requireUser } from "@/server/api";
import { getCachedPlaces, getPlace, PlaceLookupError } from "@/server/places";
import { HttpError } from "@/server/trips";

/** Full details for one place (cached). Passing the autocomplete session token closes that billing session. */
export const GET = handler(async (request: Request, ctx: { params: Promise<{ id: string }> }) => {
  await requireUser();
  const { id } = await ctx.params;
  const sessionToken = new URL(request.url).searchParams.get("token")?.slice(0, 64) || undefined;
  try {
    const place = await getPlace(id, { sessionToken, strict: true });
    if (!place) throw new HttpError(404, "Place not found");
    return NextResponse.json({ place });
  } catch (err) {
    if (!(err instanceof PlaceLookupError)) throw err;
    // An older saved copy is better than nothing when the provider can't be asked.
    const saved = (await getCachedPlaces([id]))[id];
    if (saved && saved.lat !== null) return NextResponse.json({ place: saved });
    throw new HttpError(
      503,
      err.reason === "limit"
        ? "Today's limit for looking places up is used up. Try again tomorrow, or add it without a map location for now."
        : "Couldn't load that place just now. Try again in a moment.",
    );
  }
});
