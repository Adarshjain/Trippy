import { NextResponse } from "next/server";
import { z } from "zod";
import { importPlanSchema, type ImportPlan } from "@/lib/import/plan";
import { handler, readJson, requireUser } from "@/server/api";
import { createTripFromPlan } from "@/server/import";

export const POST = handler(async (request: Request) => {
  const user = await requireUser();
  const { plan } = z.object({ plan: importPlanSchema }).parse(await readJson(request));
  const id = await createTripFromPlan(user, plan as ImportPlan);
  return NextResponse.json({ id });
});
