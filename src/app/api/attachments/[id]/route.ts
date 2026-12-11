import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { handler, requireUser } from "@/server/api";
import { getDb, schema } from "@/server/db";
import { getFileStore } from "@/server/storage";
import { bumpVersion, HttpError, requireRole } from "@/server/trips";

type Ctx = { params: Promise<{ id: string }> };

async function find(id: string) {
  const db = await getDb();
  const row = (await db.select().from(schema.attachments).where(eq(schema.attachments.id, id)).limit(1))[0];
  if (!row) throw new HttpError(404, "File not found");
  return row;
}

/** Download. Trip members only: share-link viewers can't open attachments. */
export const GET = handler(async (_request: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  const user = await requireUser();
  const row = await find(id);
  await requireRole(row.tripId, user, "view");
  const data = await getFileStore().get(row.storageKey);
  if (!data) throw new HttpError(404, "File not found");
  const inline = row.mime === "application/pdf" || row.mime.startsWith("image/");
  return new Response(Buffer.from(data), {
    headers: {
      "Content-Type": row.mime,
      "Content-Length": String(data.byteLength),
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(row.name)}`,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'",
      "Cache-Control": "private, no-store",
    },
  });
});

export const DELETE = handler(async (_request: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  const user = await requireUser();
  const row = await find(id);
  await requireRole(row.tripId, user, "edit");
  const db = await getDb();
  await db.delete(schema.attachments).where(eq(schema.attachments.id, id));
  await getFileStore().remove(row.storageKey).catch((err) => console.error("File removal failed", err));
  await bumpVersion(row.tripId);
  return NextResponse.json({ ok: true });
});
