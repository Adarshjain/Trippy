import { NextResponse } from "next/server";
import { handler, requireUser } from "@/server/api";
import { searchAirports } from "@/server/airports";

export const GET = handler(async (request: Request) => {
  await requireUser();
  const q = new URL(request.url).searchParams.get("q") ?? "";
  return NextResponse.json({ airports: searchAirports(q.slice(0, 60)) });
});
