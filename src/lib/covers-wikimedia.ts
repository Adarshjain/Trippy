import { z } from "zod";
import type { CoverPhoto } from "@/lib/trip/types";

/**
 * Pure parsing for the Wikimedia photo lookup (no network, so it can be unit-tested).
 * Two payloads from en.wikipedia.org/w/api.php go in, usable landscape photos come out in search order.
 */

const searchPayload = z.object({ query: z.object({ pages: z.array(z.unknown()) }).optional() });
const searchPage = z.object({ index: z.number().optional(), pageimage: z.string().optional() });

const infoPayload = z.object({ query: z.object({ pages: z.array(z.unknown()) }).optional() });
const metaValue = z.object({ value: z.unknown().optional() }).optional();
const infoPage = z.object({
  title: z.string(),
  imageinfo: z
    .array(
      z.object({
        thumburl: z.string().optional(),
        descriptionurl: z.string().optional(),
        width: z.number(),
        height: z.number(),
        mime: z.string(),
        extmetadata: z.object({ Artist: metaValue, LicenseShortName: metaValue }).optional(),
      }),
    )
    .min(1),
});

const IMAGE_HOSTS = ["https://upload.wikimedia.org/", "https://thumb.wikimedia.org/"];
const PAGE_HOSTS = ["https://commons.wikimedia.org/", "https://en.wikipedia.org/"];

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** Artist/licence fields are HTML: drop the tags, decode the common entities, collapse whitespace. */
export function plainText(html: string, max = 80): string {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === "#") {
        const code = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .trim();
}

const fileTitle = (name: string) => `File:${name.replaceAll("_", " ")}`;

/** Lead-image file names of the search hits, best match first. */
export function wikimediaFileNames(searchJson: unknown): string[] {
  const parsed = searchPayload.safeParse(searchJson);
  if (!parsed.success) return [];
  const hits: { index: number; name: string }[] = [];
  for (const raw of parsed.data.query?.pages ?? []) {
    const p = searchPage.safeParse(raw);
    if (p.success && p.data.pageimage) hits.push({ index: p.data.index ?? 1e9, name: p.data.pageimage });
  }
  hits.sort((a, b) => a.index - b.index);
  return [...new Set(hits.map((h) => h.name))];
}

/** Keeps landscape JPEG photos that are big enough; drops flags, maps, logos, SVGs and portraits. */
export function parseWikimediaPhotos(fileNames: string[], infoJson: unknown): CoverPhoto[] {
  const parsed = infoPayload.safeParse(infoJson);
  if (!parsed.success) return [];
  const byTitle = new Map<string, z.infer<typeof infoPage>>();
  for (const raw of parsed.data.query?.pages ?? []) {
    const p = infoPage.safeParse(raw);
    if (p.success) byTitle.set(p.data.title, p.data);
  }
  const photos: CoverPhoto[] = [];
  for (const name of fileNames) {
    const info = byTitle.get(fileTitle(name))?.imageinfo[0];
    if (!info || info.mime !== "image/jpeg" || info.width < 1000 || info.width < info.height * 1.2) continue;
    const { thumburl, descriptionurl } = info;
    if (!thumburl || !descriptionurl) continue;
    if (!IMAGE_HOSTS.some((h) => thumburl.startsWith(h)) || !PAGE_HOSTS.some((h) => descriptionurl.startsWith(h))) continue;
    const artist = info.extmetadata?.Artist?.value;
    const license = info.extmetadata?.LicenseShortName?.value;
    const licenseText = typeof license === "string" ? plainText(license, 40) : "";
    photos.push({
      kind: "photo",
      source: "wikimedia",
      id: `wm:${name}`,
      url: thumburl,
      color: null,
      author: (typeof artist === "string" && plainText(artist)) || "Wikimedia Commons",
      authorUrl: descriptionurl,
      pageUrl: descriptionurl,
      ...(licenseText ? { license: licenseText } : {}),
    });
  }
  return photos;
}
