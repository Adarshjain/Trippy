import { NextResponse } from "next/server";
import { z } from "zod";
import { handler, readJson, requireUser } from "@/server/api";
import { HttpError, requireRole, setMemberRole } from "@/server/trips";

const body = z.object({ userId: z.string().min(1), role: z.enum(["edit", "suggest", "view"]).nullable() });

/** Change a tripmate's access, or remove them (role: null). Owner only; anyone may remove themselves. */
export const PATCH = handler(async (request: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const user = await requireUser();
  const { userId, role } = body.parse(await readJson(request));
  const leaving = userId === user.id && role === null;
  const mine = await requireRole(id, user, leaving ? "view" : "owner");
  if (leaving && mine === "owner") throw new HttpError(400, "The owner can't leave their own trip");
  await setMemberRole(id, userId, role);
  return NextResponse.json({ ok: true });
});
