import { NextResponse } from "next/server";
import { handler, requireUser } from "@/server/api";
import { getPlace } from "@/server/places";
import { HttpError } from "@/server/trips";

/** Full details for one place (cached). Passing the autocomplete session token closes that billing session. */
export const GET = handler(async (request: Request, ctx: { params: Promise<{ id: string }> }) => {
  await requireUser();
  const { id } = await ctx.params;
  const sessionToken = new URL(request.url).searchParams.get("token")?.slice(0, 64) || undefined;
  const place = await getPlace(id, { sessionToken });
  if (!place) throw new HttpError(404, "Place not found");
  return NextResponse.json({ place });
});
