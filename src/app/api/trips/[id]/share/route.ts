import { NextResponse } from "next/server";
import { z } from "zod";
import { handler, readJson, requireUser } from "@/server/api";
import { ensureShareLink, listShareLinks, requireRole, revokeShareLink } from "@/server/trips";

type Ctx = { params: Promise<{ id: string }> };

/** Share links are managed by people who can edit the trip. */
export const GET = handler(async (_request: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  await requireRole(id, await requireUser(), "edit");
  return NextResponse.json({ links: await listShareLinks(id) });
});

const createBody = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("invite"), role: z.enum(["edit", "suggest", "view"]) }),
  z.object({ kind: z.literal("public") }),
]);

export const POST = handler(async (request: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  const user = await requireUser();
  await requireRole(id, user, "edit");
  const body = createBody.parse(await readJson(request));
  const token = await ensureShareLink(id, user.id, body.kind, body.kind === "invite" ? body.role : "view");
  return NextResponse.json({ token });
});

export const DELETE = handler(async (request: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  await requireRole(id, await requireUser(), "edit");
  const { token } = z.object({ token: z.string().min(1) }).parse(await readJson(request));
  await revokeShareLink(id, token);
  return NextResponse.json({ ok: true });
});
