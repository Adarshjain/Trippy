import { NextResponse } from "next/server";
import { z } from "zod";
import { ImportError } from "@/lib/import/ai";
import { parseWanderlogPage } from "@/lib/import/wanderlog";
import { handler, readJson, requireUser } from "@/server/api";
import { HttpError } from "@/server/trips";

const MAX_BYTES = 12 * 1024 * 1024;
const isWanderlog = (u: URL) => u.protocol === "https:" && (u.hostname === "wanderlog.com" || u.hostname === "www.wanderlog.com");

/** Reads a Wanderlog trip from its share link. Only wanderlog.com pages are ever fetched. */
export const POST = handler(async (request: Request) => {
  await requireUser();
  const { url } = z.object({ url: z.string().trim().max(600) }).parse(await readJson(request));
  const target = URL.parse(url);
  if (!target) throw new HttpError(400, "That isn't a link");
  if (!isWanderlog(target)) throw new HttpError(400, "Paste a link that starts with https://wanderlog.com/");
  let html: string;
  try {
    const res = await fetch(target, {
      redirect: "follow",
      headers: { accept: "text/html", "user-agent": "Mozilla/5.0 (compatible; trip-import)" },
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
    });
    if (!isWanderlog(new URL(res.url))) throw new Error("Redirected away from wanderlog.com");
    if (!res.ok) throw new Error(`Status ${res.status}`);
    const buf = await res.arrayBuffer();
    if (buf.byteLength > MAX_BYTES) throw new Error("Page too large");
    html = new TextDecoder().decode(buf);
  } catch (err) {
    console.error("Wanderlog fetch failed", err);
    throw new HttpError(502, "Couldn't open that link. If the trip is private, save the page from your browser and upload the file instead.");
  }
  try {
    return NextResponse.json(parseWanderlogPage(html));
  } catch (err) {
    if (err instanceof ImportError) throw new HttpError(422, err.message);
    throw err;
  }
});
