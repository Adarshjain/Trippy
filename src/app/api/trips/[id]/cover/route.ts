import { NextResponse } from "next/server";
import { z } from "zod";
import { handler, readJson, requireUser } from "@/server/api";
import { assignCover, coversEnabled, coverState, findCover, saveCover } from "@/server/covers";
import { bumpVersion, HttpError, requireRole } from "@/server/trips";

type Ctx = { params: Promise<{ id: string }> };

const body = z.object({ action: z.enum(["auto", "next", "remove"]) });

/**
 * Cover photo for a trip. Editors only.
 * - auto: look one up for a trip that has never had one (older trips, or ones made while lookups were off).
 * - next: swap to the next photo found for the trip's name.
 * - remove: go back to the drawn scene, and stop looking.
 */
export const POST = handler(async (request: Request, ctx: Ctx) => {
  const { id } = await ctx.params;
  await requireRole(id, await requireUser(), "edit");
  const { action } = body.parse(await readJson(request));
  const state = await coverState(id);
  if (!state) throw new HttpError(404, "Trip not found");

  if (action === "auto") {
    if (state.cover) return NextResponse.json({ cover: state.cover });
    const cover = await assignCover(id, state.title);
    if (cover) await bumpVersion(id);
    return NextResponse.json({ cover });
  }

  if (action === "remove") {
    await saveCover(id, { kind: "none" });
    await bumpVersion(id);
    return NextResponse.json({ cover: { kind: "none" } });
  }

  if (!coversEnabled()) throw new HttpError(400, "Cover photos aren't set up yet");
  const current = state.cover?.kind === "photo" ? state.cover.id : null;
  let cover;
  try {
    cover = await findCover(state.title, current);
  } catch (err) {
    console.error(err);
    throw new HttpError(502, "Couldn't reach the photo library. Try again in a bit.");
  }
  if (!cover) throw new HttpError(404, current ? "No other photo found for this trip's name" : "No photo found for this trip's name");
  await saveCover(id, cover);
  await bumpVersion(id);
  return NextResponse.json({ cover });
});
