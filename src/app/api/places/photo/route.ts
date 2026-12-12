import { NextResponse } from "next/server";
import { handler, tripAccess } from "@/server/api";
import { photoLink } from "@/server/places";
import { HttpError } from "@/server/trips";

/** Redirects to a place photo. Only photos we already know about for that place can be requested. */
export const GET = handler(async (request: Request) => {
  const q = new URL(request.url).searchParams;
  const tripId = q.get("trip") ?? "";
  const placeId = q.get("place") ?? "";
  const ref = q.get("ref") ?? "";
  const width = Math.min(1200, Math.max(100, Number(q.get("w")) || 600));
  await tripAccess(request, tripId);
  // `fresh` is sent by the browser when the address it was given earlier no longer loads.
  const url = await photoLink(placeId, ref, width, q.get("fresh") === "1");
  if (!url) throw new HttpError(404, "Photo not found");
  const res = NextResponse.redirect(url, 302);
  // Let the browser reuse the redirect so reopening a place doesn't ask again.
  res.headers.set("Cache-Control", "private, max-age=86400");
  return res;
});
