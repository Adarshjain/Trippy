import { NextResponse } from "next/server";
import { z } from "zod";
import { handler, readJson, requireUser, tripAccess } from "@/server/api";
import { getFileStore } from "@/server/storage";
import { deleteTripForever, HttpError, loadSnapshot, requireRole, setTrashed } from "@/server/trips";

type Ctx = { params: Promise<{ id: string }> };

export const GET = handler(async (request: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  const { role, viaLink } = await tripAccess(request, id);
  const snapshot = await loadSnapshot(id, role);
  if (!snapshot || (snapshot.deleted && role !== "owner")) throw new HttpError(404, "Trip not found");
  // Attachments (tickets, ID scans) are for trip members only, never for link viewers.
  if (viaLink) snapshot.attachments = [];
  return NextResponse.json(snapshot);
});

/** Move to trash or restore. Owner only. */
export const PATCH = handler(async (request: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  await requireRole(id, await requireUser(), "owner");
  const body = z.object({ trashed: z.boolean() }).parse(await readJson(request));
  await setTrashed(id, body.trashed);
  return NextResponse.json({ ok: true });
});

/** Delete forever. Owner only, and only from the trash. */
export const DELETE = handler(async (_request: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  await requireRole(id, await requireUser(), "owner");
  const snapshot = await loadSnapshot(id, "owner");
  if (!snapshot?.deleted) throw new HttpError(400, "Move the trip to the trash first");
  const keys = await deleteTripForever(id);
  const store = getFileStore();
  await Promise.allSettled(keys.map((k) => store.remove(k)));
  return NextResponse.json({ ok: true });
});
