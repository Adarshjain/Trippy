import { NextResponse } from "next/server";
import { handler, requireUser } from "@/server/api";
import { findShareLink, HttpError, joinTrip } from "@/server/trips";

export const POST = handler(async (_request: Request, ctx: { params: Promise<{ token: string }> }) => {
  const { token } = await ctx.params;
  const user = await requireUser();
  const link = await findShareLink(token, "invite");
  if (!link) throw new HttpError(404, "This invite link is no longer valid");
  await joinTrip(link.tripId, user.id, link.role);
  return NextResponse.json({ tripId: link.tripId });
});
