import "server-only";
import type { TrainLookup } from "@/lib/trip/lookup";
import { parseIrctcRapid, parseRailRadar } from "@/lib/trip/lookup-parsers";
import { fetchJson, readLookupCache, writeLookupCache } from "./lookup-util";

interface Provider {
  id: string;
  key: string | undefined;
  run: (key: string, number: string) => Promise<TrainLookup | null>;
}

/**
 * Providers in the order we try them. Each is only used when its key is set; the next one is tried when a provider
 * returns nothing. The second one reuses the RAPIDAPI_KEY already used for flights (subscribe to the "IRCTC" API on RapidAPI).
 */
const providers = (): Provider[] => [
  {
    id: "railradar",
    key: process.env.RAILRADAR_API_KEY,
    run: async (key, number) => parseRailRadar(await fetchJson("railradar", `https://api.railradar.in/v1/trains/${encodeURIComponent(number)}?haltsOnly=true`, { "X-Api-Key": key }), number),
  },
  {
    id: "irctc-rapidapi",
    key: process.env.RAPIDAPI_KEY,
    run: async (key, number) =>
      parseIrctcRapid(
        await fetchJson("irctc-rapidapi", `https://irctc1.p.rapidapi.com/api/v1/getTrainSchedule?trainNo=${encodeURIComponent(number)}`, {
          "x-rapidapi-key": key,
          "x-rapidapi-host": "irctc1.p.rapidapi.com",
        }),
        number,
      ),
  },
];

/** Looks an Indian Railways train up by its 5-digit number. Successful answers are cached for 7 days. */
export async function lookupTrain(number: string): Promise<{ train: TrainLookup | null; configured: boolean }> {
  const active = providers().filter((p): p is Provider & { key: string } => Boolean(p.key));
  if (active.length === 0) return { train: null, configured: false };

  const cacheKey = `train:${number}`;
  const cached = await readLookupCache<TrainLookup>(cacheKey);
  if (cached) return { train: cached, configured: true };

  for (const p of active) {
    try {
      const train = await p.run(p.key, number);
      if (train) {
        await writeLookupCache(cacheKey, train);
        return { train, configured: true };
      }
    } catch (err) {
      console.error(`${p.id} lookup failed: ${err instanceof Error ? err.name : "error"}`);
    }
  }
  return { train: null, configured: true };
}
