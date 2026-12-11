import { NextResponse } from "next/server";
import { handler, tripAccess } from "@/server/api";
import { getVersion } from "@/server/trips";

/** Cheap check the editor polls to learn whether someone else changed the trip. */
export const GET = handler(async (request: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  await tripAccess(request, id);
  return NextResponse.json({ version: await getVersion(id) });
});
