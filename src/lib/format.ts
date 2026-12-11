import { format, parseISO } from "date-fns";

export const fmtDay = (d: string) => format(parseISO(d), "EEE, MMM d");
export const fmtDayLong = (d: string) => format(parseISO(d), "EEEE, MMMM d");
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

export const CURRENCIES = [
  "USD", "EUR", "GBP", "INR", "JPY", "AUD", "CAD", "CHF", "CNY", "SGD", "HKD", "NZD", "SEK", "NOK", "DKK", "THB",
  "IDR", "MYR", "PHP", "KRW", "MXN", "BRL", "ZAR", "TRY", "PLN", "CZK", "HUF", "ILS", "ISK", "RON", "BGN",
];
