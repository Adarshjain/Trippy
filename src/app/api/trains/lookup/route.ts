import { NextResponse } from "next/server";
import { handler, requireUser } from "@/server/api";
import { lookupTrain } from "@/server/trains";
import { HttpError } from "@/server/trips";

export const GET = handler(async (request: Request) => {
  await requireUser();
  const number = (new URL(request.url).searchParams.get("number") ?? "").trim();
  if (!/^\d{5}$/.test(number)) throw new HttpError(400, "Train numbers have 5 digits");
  return NextResponse.json(await lookupTrain(number));
});
