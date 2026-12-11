import { NextResponse } from "next/server";
import { handler, requireUser } from "@/server/api";
import { getMaps } from "@/server/places";

export const GET = handler(async (request: Request) => {
  await requireUser();
  const q = new URL(request.url).searchParams;
  const query = (q.get("q") ?? "").trim().slice(0, 200);
  if (query.length < 2) return NextResponse.json({ suggestions: [] });
  const lat = Number(q.get("lat"));
  const lng = Number(q.get("lng"));
  const bias = q.get("lat") && Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : undefined;
  const sessionToken = q.get("token")?.slice(0, 64) || undefined;
  const suggestions = await getMaps().autocomplete(query, { sessionToken, bias });
  return NextResponse.json({ suggestions });
});
