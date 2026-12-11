import { NextResponse } from "next/server";
import { z } from "zod";
import { handler, readJson, tripAccess } from "@/server/api";
import { getRoute } from "@/server/routes";

const point = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) });
const body = z.object({
  points: z.array(point).min(2).max(25),
  mode: z.enum(["drive", "walk", "bicycle", "transit"]),
});

/** Travel time, distance and path between consecutive stops. */
export const POST = handler(async (request: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  await tripAccess(request, id);
  const { points, mode } = body.parse(await readJson(request));
  try {
    return NextResponse.json({ legs: await getRoute(points, mode) });
  } catch (err) {
    console.error("Route failed", err);
    return NextResponse.json({ legs: null });
  }
});
