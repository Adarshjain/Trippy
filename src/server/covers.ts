import "server-only";
import { eq } from "drizzle-orm";
import { z } from "zod";
import type { CoverPhoto, TripCover } from "@/lib/trip/types";
import { getDb, schema } from "./db";

/**
 * Trip cover photos come from Unsplash (free, with the photographer credited next to the photo).
 * Without UNSPLASH_ACCESS_KEY nothing is looked up and trips keep their drawn scene.
 */
const { trips } = schema;

export const coversEnabled = () => Boolean(process.env.UNSPLASH_ACCESS_KEY);

/** Words in a trip title that say nothing about where it is. */
const FILLER = new Set(
  (
    "a an and at for from in of on our my the to with trip trips travel travels vacation vacations holiday holidays getaway escape " +
    "weekend long short quick family friends gang squad crew team office work bachelor bachelorette honeymoon anniversary birthday bday " +
    "wedding reunion road roadtrip tour plan plans planning itinerary visit visiting days day nights night week weeks year years " +
    "summer winter spring autumn monsoon jan feb mar apr may jun jul aug sep sept oct nov dec " +
    "january february march april june july august september october november december"
  ).split(" "),
);

/** "Riya's Goa long weekend 2026" -> "Goa". Empty when the title names no place. */
export function coverQuery(title: string): string {
  return title
    .normalize("NFKC")
    .replace(/[’']s\b/gi, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w && !/^\d+$/.test(w) && !FILLER.has(w.toLowerCase()))
    .slice(0, 5)
    .join(" ");
}

const photo = z.object({
  id: z.string(),
  color: z.string().nullish(),
  urls: z.object({ raw: z.url() }),
  links: z.object({ html: z.url(), download_location: z.url() }),
  user: z.object({ name: z.string(), links: z.object({ html: z.url() }) }),
});
const searchResult = z.object({ results: z.array(z.unknown()) });

interface Found extends CoverPhoto {
  downloadLocation: string;
}

const headers = () => ({ Authorization: `Client-ID ${process.env.UNSPLASH_ACCESS_KEY}`, "Accept-Version": "v1" });

async function search(query: string): Promise<Found[]> {
  const url = new URL("https://api.unsplash.com/search/photos");
  url.searchParams.set("query", query);
  url.searchParams.set("per_page", "12");
  url.searchParams.set("orientation", "landscape");
  url.searchParams.set("content_filter", "high");
  const res = await fetch(url, { headers: headers(), cache: "no-store", signal: AbortSignal.timeout(4000) });
  if (!res.ok) throw new Error(`Unsplash search failed: ${res.status}`);
  const found: Found[] = [];
  for (const raw of searchResult.parse(await res.json()).results) {
    const p = photo.safeParse(raw);
    if (!p.success || !p.data.urls.raw.startsWith("https://images.unsplash.com/")) continue;
    found.push({
      kind: "photo",
      id: p.data.id,
      url: p.data.urls.raw,
      color: p.data.color && /^#[0-9a-f]{6}$/i.test(p.data.color) ? p.data.color : null,
      author: p.data.user.name.slice(0, 80),
      authorUrl: p.data.user.links.html,
      pageUrl: p.data.links.html,
      downloadLocation: p.data.links.download_location,
    });
  }
  return found;
}

/** Unsplash asks to be told when a photo is actually put to use. */
async function reportUse(downloadLocation: string) {
  if (!downloadLocation.startsWith("https://api.unsplash.com/")) return;
  await fetch(downloadLocation, { headers: headers(), cache: "no-store", signal: AbortSignal.timeout(3000) }).catch(() => {});
}

/**
 * Finds a photo for a trip title. `after` is the photo currently shown: the next result is returned,
 * so asking again walks through the results. null when there is no key, no place in the title, or no match.
 */
export async function findCover(title: string, after?: string | null): Promise<CoverPhoto | null> {
  if (!coversEnabled()) return null;
  const query = coverQuery(title);
  if (!query) return null;
  const found = await search(query);
  if (!found.length) return null;
  const at = after ? found.findIndex((p) => p.id === after) : -1;
  const { downloadLocation, ...pick } = found[(at + 1) % found.length];
  if (pick.id === after) return null;
  await reportUse(downloadLocation);
  return pick;
}

export async function coverState(tripId: string) {
  const db = await getDb();
  return (await db.select({ title: trips.title, cover: trips.cover }).from(trips).where(eq(trips.id, tripId)).limit(1))[0] ?? null;
}

export async function saveCover(tripId: string, cover: TripCover | null) {
  const db = await getDb();
  await db.update(trips).set({ cover }).where(eq(trips.id, tripId));
}

/** Looks a photo up for a trip that has none yet. Never throws: a trip without a photo is fine. */
export async function assignCover(tripId: string, title: string): Promise<TripCover | null> {
  if (!coversEnabled()) return null;
  try {
    const cover: TripCover = (await findCover(title)) ?? { kind: "none" };
    await saveCover(tripId, cover);
    return cover;
  } catch (err) {
    console.error(err);
    return null;
  }
}
