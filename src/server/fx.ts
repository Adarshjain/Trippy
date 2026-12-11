import "server-only";
import { and, eq } from "drizzle-orm";
import { getDb, schema } from "./db";

/**
 * Daily exchange rates from Frankfurter (European Central Bank reference rates; free, no key).
 * Stored per day so the service is called at most once a day per base currency.
 */
export async function getRates(base: string): Promise<{ base: string; day: string; rates: Record<string, number> } | null> {
  const code = base.toUpperCase();
  if (!/^[A-Z]{3}$/.test(code)) return null;
  const db = await getDb();
  const today = new Date().toISOString().slice(0, 10);
  const { fxRates } = schema;
  const hit = (await db.select().from(fxRates).where(and(eq(fxRates.day, today), eq(fxRates.base, code))).limit(1))[0];
  if (hit) return { base: code, day: today, rates: hit.rates as Record<string, number> };
  try {
    const res = await fetch(`https://api.frankfurter.dev/v1/latest?base=${code}`, { cache: "no-store", signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`Rates request failed (${res.status})`);
    const data = (await res.json()) as { rates?: Record<string, number> };
    if (!data.rates) throw new Error("No rates in response");
    const rates = { ...data.rates, [code]: 1 };
    await db.insert(fxRates).values({ day: today, base: code, rates }).onConflictDoNothing();
    return { base: code, day: today, rates };
  } catch (err) {
    console.error("Exchange rates unavailable", err);
    // Fall back to the most recent rates we have.
    const rows = await db.select().from(fxRates).where(eq(fxRates.base, code));
    const last = rows.sort((a, b) => (a.day < b.day ? 1 : -1))[0];
    return last ? { base: code, day: last.day, rates: last.rates as Record<string, number> } : null;
  }
}
