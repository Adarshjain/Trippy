import { z } from "zod";
import { addDays, format, parseISO } from "date-fns";
import { textToDoc } from "../rich";
import type { ImportItem, ImportPlan, ImportResult, ImportSection } from "./plan";

/**
 * "Import from AI chat": the user pastes this prompt into any chatbot after planning a trip there,
 * and pastes the chatbot's reply back into Trippy.
 */
export const AI_IMPORT_PROMPT = `Convert the trip itinerary we discussed into JSON for my trip planner app. Reply with ONLY one JSON code block, no commentary.

Use exactly this shape:

{
  "trippy": 1,
  "title": "Short trip name",
  "startDate": "YYYY-MM-DD or null if we never fixed dates",
  "endDate": "YYYY-MM-DD or null",
  "currency": "3-letter code of the currency I'll mostly spend in, e.g. EUR",
  "days": [
    {
      "date": "YYYY-MM-DD or null",
      "title": "Short theme for the day",
      "note": "Optional overview of the day",
      "items": [
        { "place": "Exact name of the place", "city": "City, Country", "start": "HH:MM", "end": "HH:MM", "note": "Tips, what to order, booking info" },
        { "note": "A free-text step that is not a place, e.g. 'Take the 9:12 train to Nara'" },
        { "checklist": ["Thing to do or pack", "Another thing"] }
      ]
    }
  ],
  "lists": [
    { "title": "e.g. Food to try, Backup ideas", "items": [ { "place": "Exact name", "city": "City, Country", "note": "Why" } ] }
  ]
}

Rules:
- One entry in "days" per day of the trip, in order. Put items in the order I should do them.
- "place" must be the real, specific name as it appears on Google Maps (e.g. "Sensō-ji", not "a temple"). One place per item. Always include "city".
- Use 24-hour times. Leave out "start"/"end" if we didn't discuss times.
- Things that aren't tied to a day (ideas, restaurants to choose from) go in "lists".
- Leave out any field you don't have a value for. Do not invent bookings, prices or confirmation numbers.
- Valid JSON only: double quotes, no trailing commas, no comments.`;

const clean = (v: unknown) => (typeof v === "string" ? v.trim() : v);
const optString = z.preprocess((v) => (v === null || v === "" ? undefined : clean(v)), z.string().optional());
const optDay = z.preprocess(
  (v) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v.trim()) ? v.trim().slice(0, 10) : undefined),
  z.string().optional(),
);
const optTime = z.preprocess((v) => {
  if (typeof v !== "string") return undefined;
  const m = v.trim().match(/^(\d{1,2})[:.](\d{2})/);
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return undefined;
  return `${m[1].padStart(2, "0")}:${m[2]}`;
}, z.string().optional());

const item = z
  .object({
    place: optString,
    city: optString,
    start: optTime,
    end: optTime,
    note: optString,
    checklist: z.array(z.coerce.string()).optional(),
  })
  .passthrough();

const aiSchema = z.object({
  title: optString,
  startDate: optDay,
  endDate: optDay,
  currency: optString,
  days: z.array(z.object({ date: optDay, title: optString, note: optString, items: z.array(item).default([]) }).passthrough()).default([]),
  lists: z.array(z.object({ title: optString, items: z.array(item).default([]) }).passthrough()).default([]),
});

/** Pulls the first balanced {...} out of whatever the user pasted (code fences and chatter are ignored). */
export function extractJsonObject(text: string): string | null {
  const start = text.indexOf("{");
  if (start === -1) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return text.slice(start, i + 1);
  }
  return null;
}

function toItems(items: z.infer<typeof item>[]): ImportItem[] {
  const out: ImportItem[] = [];
  for (const it of items) {
    if (it.place) {
      out.push({
        type: "place",
        query: [it.place, it.city].filter(Boolean).join(", "),
        name: it.place,
        address: it.city ?? null,
        note: it.note ? textToDoc(it.note) : null,
        startTime: it.start ?? null,
        endTime: it.end ?? null,
      });
    } else if (it.checklist?.length) {
      out.push({ type: "checklist", items: it.checklist.filter((t) => t.trim()).map((text) => ({ text: text.trim() })) });
    } else if (it.note) {
      out.push({ type: "note", doc: textToDoc(it.note) });
    }
  }
  return out;
}

export class ImportError extends Error {}

export function parseAiItinerary(text: string): ImportResult {
  const raw = extractJsonObject(text);
  if (!raw) throw new ImportError("Couldn't find any JSON in what you pasted. Paste the chatbot's whole reply.");
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new ImportError("The JSON is incomplete or has a typo. Ask the chatbot to send it again as valid JSON.");
  }
  const parsed = aiSchema.safeParse(data);
  if (!parsed.success) throw new ImportError("That JSON isn't in the Trippy format. Use the prompt above and try again.");
  const ai = parsed.data;
  const warnings: string[] = [];

  let start = ai.startDate ?? ai.days.find((d) => d.date)?.date ?? null;
  const dated = Boolean(start);
  const sections: ImportSection[] = [];
  for (const list of ai.lists) {
    const items = toItems(list.items);
    if (items.length) sections.push({ kind: "list", title: list.title ?? "Ideas", date: null, items });
  }
  const usedDates = new Set<string>();
  ai.days.forEach((d, i) => {
    const items = toItems(d.items);
    const note = d.note ? textToDoc(d.note) : null;
    if (!dated) {
      sections.push({ kind: "list", title: `Day ${i + 1}${d.title ? `: ${d.title}` : ""}`, date: null, note, items });
      return;
    }
    let date = d.date ?? format(addDays(parseISO(start!), i), "yyyy-MM-dd");
    while (usedDates.has(date)) date = format(addDays(parseISO(date), 1), "yyyy-MM-dd");
    usedDates.add(date);
    sections.push({ kind: "day", title: d.title ?? "", date, note, items });
  });
  if (!dated && ai.days.length) {
    warnings.push("No dates were given, so each day was imported as a list. Set trip dates later and drag places into days.");
  }
  const dates = [...usedDates].sort();
  if (dates.length) start = dates[0] < (start ?? dates[0]) ? dates[0] : start;
  const lastDay = dates.length ? dates[dates.length - 1] : null;
  const end = dated ? [ai.endDate, lastDay].filter((x): x is string => Boolean(x)).sort().pop() ?? start : null;
  if (!sections.some((s) => s.items.length)) throw new ImportError("The itinerary has no places or notes in it.");

  const plan: ImportPlan = {
    title: ai.title ?? "Imported trip",
    startDate: dated ? start : null,
    endDate: end,
    currency: ai.currency && /^[A-Za-z]{3}$/.test(ai.currency) ? ai.currency.toUpperCase() : undefined,
    sections,
  };
  return { plan, warnings };
}
