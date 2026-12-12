import { NextResponse } from "next/server";
import { handler, requireUser } from "@/server/api";
import { searchAirlines } from "@/server/airlines";

export const GET = handler(async (request: Request) => {
  await requireUser();
  const q = new URL(request.url).searchParams.get("q") ?? "";
  return NextResponse.json({ airlines: searchAirlines(q.slice(0, 60)) });
});
