import { NextResponse } from "next/server";
import { z } from "zod";
import { optimizeOrder, pathCost } from "@/lib/trip/optimize";
import { handler, readJson, requireUser } from "@/server/api";
import { getMaps } from "@/server/places";
import { HttpError, requireRole } from "@/server/trips";

const point = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) });
const body = z.object({
  points: z.array(point).min(3).max(20),
  mode: z.enum(["drive", "walk", "bicycle", "transit"]),
  fixStart: z.boolean().default(true),
  fixEnd: z.boolean().default(false),
});

/** Best visiting order for a day's stops. Returns indices into `points`. */
export const POST = handler(async (request: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  await requireRole(id, await requireUser(), "edit");
  const { points, mode, fixStart, fixEnd } = body.parse(await readJson(request));
  // Transit has no all-pairs lookup at a sensible size, so driving times stand in for it.
  const matrixMode = mode === "transit" ? "drive" : mode;
  let matrix: (number | null)[][];
  try {
    matrix = await getMaps().matrix(points, matrixMode);
  } catch (err) {
    console.error("Route matrix failed", err);
    throw new HttpError(502, "Couldn't get travel times right now");
  }
  const order = optimizeOrder(matrix, { fixStart, fixEnd });
  const identity = points.map((_, i) => i);
  return NextResponse.json({
    order,
    beforeSeconds: pathCost(matrix, identity),
    afterSeconds: pathCost(matrix, order),
  });
});
