import { NextResponse } from "next/server";
import { z } from "zod";
import { createSession, devLoginEnabled, upsertUser } from "@/server/auth";

const body = z.object({ name: z.string().trim().min(1).max(80), email: z.string().trim().email().max(200) });

/** Local development sign-in. Refuses to run in production builds. */
export async function POST(request: Request) {
  if (!devLoginEnabled()) return NextResponse.json({ error: "Dev login is disabled" }, { status: 404 });
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Enter a name and a valid email" }, { status: 400 });
  const userId = await upsertUser(parsed.data);
  await createSession(userId);
  return NextResponse.json({ ok: true });
}
