import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { handler, requireUser } from "@/server/api";
import { getDb, schema } from "@/server/db";
import { ALLOWED_UPLOAD_TYPES, getFileStore, MAX_UPLOAD_BYTES } from "@/server/storage";
import { bumpVersion, HttpError, requireRole } from "@/server/trips";

const EXT: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "text/plain": "txt",
};

export const POST = handler(async (request: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id: tripId } = await ctx.params;
  const user = await requireUser();
  await requireRole(tripId, user, "edit");
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  const blockId = form?.get("blockId");
  if (!(file instanceof File)) throw new HttpError(400, "No file was uploaded");
  if (file.size > MAX_UPLOAD_BYTES) throw new HttpError(413, "Files can be up to 4 MB");
  if (!ALLOWED_UPLOAD_TYPES.has(file.type)) throw new HttpError(415, "Only PDFs, images and text files can be attached");
  const db = await getDb();
  let block: string | null = null;
  if (typeof blockId === "string" && blockId) {
    const row = (
      await db
        .select({ id: schema.blocks.id })
        .from(schema.blocks)
        .where(and(eq(schema.blocks.id, blockId), eq(schema.blocks.tripId, tripId)))
        .limit(1)
    )[0];
    if (!row) throw new HttpError(404, "That item no longer exists");
    block = row.id;
  }
  const id = nanoid(16);
  const storageKey = `${tripId}/${id}.${EXT[file.type]}`;
  await getFileStore().put(storageKey, new Uint8Array(await file.arrayBuffer()), file.type);
  const name = file.name.replace(/[\u0000-\u001f\\/]/g, "_").slice(0, 200) || "file";
  await db.insert(schema.attachments).values({
    id,
    tripId,
    blockId: block,
    name,
    mime: file.type,
    size: file.size,
    storageKey,
    uploadedBy: user.id,
  });
  await bumpVersion(tripId);
  return NextResponse.json({ attachment: { id, blockId: block, name, mime: file.type, size: file.size } });
});
