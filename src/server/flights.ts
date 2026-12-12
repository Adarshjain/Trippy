import "server-only";
import type { FlightLookup } from "@/lib/trip/lookup";
import { parseAeroDataBox, parseAirLabs, parseAviationstack, type FlightParseContext } from "@/lib/trip/lookup-parsers";
import { airlineName } from "./airlines";
import { airportByIata } from "./airports";
import { fetchJson, readLookupCache, writeLookupCache } from "./lookup-util";

interface Provider {
  id: string;
  key: string | undefined;
  run: (key: string, ctx: FlightParseContext) => Promise<FlightLookup | null>;
}

/** Providers in the order we try them. Each is only used when its key is set. */
const providers = (): Provider[] => [
  {
    id: "aerodatabox",
    key: process.env.RAPIDAPI_KEY,
    // Flight status / schedule on a local date. Free plan (RapidAPI "Basic"): 400 units a month, this endpoint costs 2.
    run: async (key, ctx) =>
      parseAeroDataBox(
        await fetchJson(
          "aerodatabox",
          `https://aerodatabox.p.rapidapi.com/flights/number/${encodeURIComponent(ctx.code + ctx.num)}/${ctx.date}?dateLocalRole=Departure`,
          { "X-RapidAPI-Key": key, "X-RapidAPI-Host": "aerodatabox.p.rapidapi.com" },
        ),
        ctx,
      ),
  },
  {
    id: "airlabs",
    key: process.env.AIRLABS_API_KEY,
    run: async (key, ctx) =>
      parseAirLabs(await fetchJson("airlabs", `https://airlabs.co/api/v9/routes?api_key=${encodeURIComponent(key)}&flight_iata=${encodeURIComponent(ctx.code + ctx.num)}`), ctx),
  },
  {
    id: "aviationstack",
    key: process.env.AVIATIONSTACK_API_KEY,
    // No flight_date: it needs a paid plan. The free plan only returns flights around today.
    run: async (key, ctx) =>
      parseAviationstack(
        await fetchJson("aviationstack", `https://api.aviationstack.com/v1/flights?access_key=${encodeURIComponent(key)}&flight_iata=${encodeURIComponent(ctx.code + ctx.num)}&limit=100`),
        ctx,
      ),
  },
];

/**
 * Looks a flight up by airline code, number and departure date (YYYY-MM-DD).
 * Tries each configured provider in turn and falls through to the next on any failure or "no such flight".
 * Successful answers are cached for 7 days so free API quotas last.
 */
export async function lookupFlight(code: string, num: string, date: string): Promise<{ flight: FlightLookup | null; configured: boolean }> {
  const active = providers().filter((p): p is Provider & { key: string } => Boolean(p.key));
  if (active.length === 0) return { flight: null, configured: false };

  const cacheKey = `flight:${code}${num}:${date}`;
  const cached = await readLookupCache<FlightLookup>(cacheKey);
  if (cached) return { flight: cached, configured: true };

  const ctx: FlightParseContext = { code, num, date, airportByIata, airlineName };
  for (const p of active) {
    try {
      const flight = await p.run(p.key, ctx);
      if (flight) {
        await writeLookupCache(cacheKey, flight);
        return { flight, configured: true };
      }
    } catch (err) {
      console.error(`${p.id} lookup failed: ${err instanceof Error ? err.name : "error"}`);
    }
  }
  return { flight: null, configured: true };
}
