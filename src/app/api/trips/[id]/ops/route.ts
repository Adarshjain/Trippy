import { NextResponse } from "next/server";
import { z } from "zod";
import { opSchema, type Op } from "@/lib/trip/ops";
import { handler, readJson, requireUser } from "@/server/api";
import { applyTripOps, requireRole } from "@/server/trips";

const body = z.object({ ops: z.array(opSchema).min(1).max(500) });

export const POST = handler(async (request: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const user = await requireUser();
  const role = await requireRole(id, user, "contribute");
  const { ops } = body.parse(await readJson(request));
  const version = await applyTripOps(id, user, role, ops as Op[]);
  return NextResponse.json({ version });
});
