import { differenceInCalendarDays, format, parseISO } from "date-fns";

export const fmtDay = (d: string) => format(parseISO(d), "EEE, MMM d");
export const fmtDayLong = (d: string) => format(parseISO(d), "EEEE, MMMM d");
/** Day headings in the plan: "Thu 24 Dec". */
export const fmtDayHead = (d: string) => format(parseISO(d), "EEE d MMM");
export const fmtShort = (d: string) => format(parseISO(d), "MMM d");

export function fmtDateRange(start: string | null, end: string | null) {
  if (!start) return "No dates yet";
  const s = parseISO(start);
  if (!end || end === start) return format(s, "MMM d, yyyy");
  const e = parseISO(end);
  if (s.getFullYear() !== e.getFullYear()) return `${format(s, "MMM d, yyyy")} – ${format(e, "MMM d, yyyy")}`;
  if (s.getMonth() === e.getMonth()) return `${format(s, "MMM d")} – ${format(e, "d, yyyy")}`;
  return `${format(s, "MMM d")} – ${format(e, "MMM d, yyyy")}`;
}

/** Compact dates for trip cards and banners: "24–27 Dec", "28 Dec – 2 Jan". The year is added when it isn't this year. */
export function fmtTripDates(start: string | null, end: string | null, today = new Date()) {
  if (!start) return "No dates yet";
  const s = parseISO(start);
  const e = end ? parseISO(end) : s;
  const year = e.getFullYear() !== today.getFullYear() ? ` ${e.getFullYear()}` : "";
  if (!end || end === start) return `${format(s, "d MMM")}${year}`;
  if (s.getFullYear() !== e.getFullYear()) return `${format(s, "d MMM yyyy")} – ${format(e, "d MMM yyyy")}`;
  if (s.getMonth() === e.getMonth()) return `${format(s, "d")}–${format(e, "d MMM")}${year}`;
  return `${format(s, "d MMM")} – ${format(e, "d MMM")}${year}`;
}

/** Number of days a trip covers, counting both ends. 0 when it has no dates. */
export function tripDays(start: string | null, end: string | null) {
  if (!start) return 0;
  return differenceInCalendarDays(parseISO(end ?? start), parseISO(start)) + 1;
}

export function fmtTime(t: string | null | undefined) {
  if (!t) return "";
  const [h, m] = t.split(":").map(Number);
  const suffix = h >= 12 ? "pm" : "am";
  const hour = h % 12 || 12;
  return m ? `${hour}:${String(m).padStart(2, "0")}${suffix}` : `${hour}${suffix}`;
}

export function fmtTimeRange(start?: string | null, end?: string | null) {
  if (!start) return "";
  return end ? `${fmtTime(start)} – ${fmtTime(end)}` : fmtTime(start);
}

/** "2027-03-10T14:30" -> "Wed, Mar 10 · 2:30pm" */
export function fmtDateTime(v: string | null | undefined) {
  if (!v) return "";
  const [d, t] = v.split("T");
  return t ? `${fmtDay(d)} · ${fmtTime(t)}` : fmtDay(d);
}

export function fmtMoney(amount: number, currency: string) {
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: Math.abs(amount) >= 1000 ? 0 : 2 }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}

export function fmtBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("") || "?";

/** The flag for a currency: its first two letters are the country, except the euro and the X-codes (gold, CFA francs...). */
export function currencyFlag(code: string): string {
  const cc = code === "EUR" ? "EU" : code.slice(0, 2).toUpperCase();
  if (!/^[A-WYZ][A-Z]$/.test(cc)) return "";
  return String.fromCodePoint(...[...cc].map((ch) => 0x1f1e6 + ch.charCodeAt(0) - 65));
}

export const CURRENCIES = [
  "INR", "USD", "EUR", "GBP", "JPY", "AUD", "CAD", "CHF", "CNY", "SGD", "HKD", "NZD", "SEK", "NOK", "DKK", "THB",
  "IDR", "MYR", "PHP", "KRW", "MXN", "BRL", "ZAR", "TRY", "PLN", "CZK", "HUF", "ILS", "ISK", "RON", "BGN",
];
