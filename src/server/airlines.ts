import "server-only";
import type { Airline } from "@/lib/trip/lookup";
import raw from "./data/airlines.json";

/** Passenger airlines, written by hand. [iata, name] */
const AIRLINES = raw as [string, string][];
const norm = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
const INDEX = AIRLINES.map((a) => ({ a, code: a[0].toLowerCase(), name: norm(a[1]) }));
const BY_CODE = new Map(AIRLINES.map(([iata, name]) => [iata, name]));

export function searchAirlines(query: string, limit = 8): Airline[] {
  const q = norm(query.trim());
  if (!q) return [];
  const scored: { score: number; a: [string, string] }[] = [];
  for (const row of INDEX) {
    let score = 0;
    if (row.code === q) score = 100;
    else if (row.name.startsWith(q)) score = 60;
    else if (q.length <= 2 && row.code.startsWith(q)) score = 50;
    else if (q.length >= 3 && row.name.includes(q)) score = 30;
    if (score) scored.push({ score, a: row.a });
  }
  return scored
    .sort((x, y) => y.score - x.score || x.a[1].localeCompare(y.a[1]))
    .slice(0, limit)
    .map(({ a }) => ({ iata: a[0], name: a[1] }));
}

/** The airline's name for an IATA code, or null when we don't know it. */
export function airlineName(iata: string): string | null {
  return BY_CODE.get(iata.trim().toUpperCase()) ?? null;
}
