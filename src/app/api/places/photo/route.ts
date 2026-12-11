import { NextResponse } from "next/server";
import { handler, tripAccess } from "@/server/api";
import { getMaps, photoRefKnown } from "@/server/places";
import { HttpError } from "@/server/trips";

/** Redirects to a place photo. Only photos we already know about for that place can be requested. */
export const GET = handler(async (request: Request) => {
  const q = new URL(request.url).searchParams;
  const tripId = q.get("trip") ?? "";
  const placeId = q.get("place") ?? "";
  const ref = q.get("ref") ?? "";
  const width = Math.min(1200, Math.max(100, Number(q.get("w")) || 600));
  await tripAccess(request, tripId);
  if (!(await photoRefKnown(placeId, ref))) throw new HttpError(404, "Photo not found");
  const url = await getMaps().photoUrl(ref, width);
  if (!url) throw new HttpError(404, "Photo not found");
  const res = NextResponse.redirect(url, 302);
  // Let the browser reuse the redirect for a while so reopening a place doesn't cost another lookup.
  res.headers.set("Cache-Control", "private, max-age=21600");
  return res;
});
