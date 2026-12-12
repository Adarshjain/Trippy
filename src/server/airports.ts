import "server-only";
import type { Airport } from "@/lib/trip/types";
import raw from "./data/airports.json";

/** Airports with scheduled service, from OurAirports (public domain). [iata, name, city, country, lat, lng, isLarge] */
const AIRPORTS = raw as [string, string, string, string, number, number, number][];
const norm = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
const INDEX = AIRPORTS.map((a) => ({ a, code: a[0].toLowerCase(), city: norm(a[2]), name: norm(a[1]) }));

export function searchAirports(query: string, limit = 8): Airport[] {
  const q = norm(query.trim());
  if (!q) return [];
  const scored: { score: number; a: (typeof AIRPORTS)[number] }[] = [];
  for (const row of INDEX) {
    let score = 0;
    if (row.code === q) score = 100;
    else if (row.city.startsWith(q)) score = 60;
    else if (row.name.startsWith(q)) score = 50;
    else if (q.length >= 3 && (row.city.includes(q) || row.name.includes(q))) score = 30;
    else if (q.length === 2 && row.code.startsWith(q)) score = 20;
    if (score) scored.push({ score: score + row.a[6] * 5, a: row.a });
  }
  return scored
    .sort((x, y) => y.score - x.score)
    .slice(0, limit)
    .map(({ a }) => ({ iata: a[0], name: a[1], city: a[2], country: a[3], lat: a[4], lng: a[5] }));
}

const BY_IATA = new Map(AIRPORTS.map((a) => [a[0], a]));

/** The bundled airport for an IATA code, or null when it isn't in our data. */
export function airportByIata(iata: string): Airport | null {
  const a = BY_IATA.get(iata.trim().toUpperCase());
  return a ? { iata: a[0], name: a[1], city: a[2], country: a[3], lat: a[4], lng: a[5] } : null;
}
