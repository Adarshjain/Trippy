import { NextResponse } from "next/server";
import { handler, requireUser } from "@/server/api";
import { getRates } from "@/server/fx";

export const GET = handler(async (request: Request) => {
  await requireUser();
  const base = new URL(request.url).searchParams.get("base") ?? "USD";
  return NextResponse.json({ fx: await getRates(base) });
});
