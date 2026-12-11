import { NextResponse } from "next/server";
import { z } from "zod";
import { handler, readJson, requireUser } from "@/server/api";
import { createTrip, listTrips } from "@/server/trips";

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const createBody = z.object({
  title: z.string().trim().min(1).max(200),
  startDate: day.nullable().optional(),
  endDate: day.nullable().optional(),
  currency: z.string().length(3).optional(),
});

export const GET = handler(async (request: Request) => {
  const user = await requireUser();
  const trashed = new URL(request.url).searchParams.get("trashed") === "1";
  return NextResponse.json({ trips: await listTrips(user.id, { trashed }) });
});

export const POST = handler(async (request: Request) => {
  const user = await requireUser();
  const body = createBody.parse(await readJson(request));
  if (body.startDate && body.endDate && body.endDate < body.startDate) body.endDate = body.startDate;
  const id = await createTrip(user, body);
  return NextResponse.json({ id });
});
