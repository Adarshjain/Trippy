import { NextResponse } from "next/server";
import { handler, requireUser } from "@/server/api";
import { lookupFlight } from "@/server/flights";
import { parseFlightNumber } from "@/lib/trip/lookup";
import { HttpError } from "@/server/trips";

export const GET = handler(async (request: Request) => {
  await requireUser();
  const params = new URL(request.url).searchParams;
  const parsed = parseFlightNumber(params.get("number") ?? "");
  if (!parsed) throw new HttpError(400, "That doesn't look like a flight number");
  const date = params.get("date") ?? "";
  const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00Z`) : null;
  const valid = parsedDate !== null && !Number.isNaN(parsedDate.getTime()) && parsedDate.toISOString().startsWith(date);
  if (!valid) throw new HttpError(400, "Use a date like 2026-12-24");
  return NextResponse.json(await lookupFlight(parsed.code, parsed.num, date));
});
