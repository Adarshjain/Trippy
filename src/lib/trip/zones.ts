import { fmtTime } from "@/lib/format";

/**
 * Times in a trip are stored as the clock time where they happen ("2027-03-10T14:30"), with no zone.
 * This turns them into the viewer's own clock time when the two differ, so both can be shown.
 */

export interface Where {
  lat: number;
  lng: number;
}

/** What is needed to show a time in two zones. Everything is null until the browser has told us. */
export interface TimeCtx {
  /** The zone of the device looking at the trip. */
  deviceZone: string | null;
  /** The zone at a spot on the map, or null when it can't be worked out yet. */
  zoneOf: (where: Where | null | undefined) => string | null;
  /** The zone most of the trip happens in; used for times that have no spot of their own. */
  tripZone: string | null;
}

export const NO_ZONES: TimeCtx = { deviceZone: null, zoneOf: () => null, tripZone: null };

const formatters = new Map<string, Intl.DateTimeFormat>();
function partsIn(zone: string, utcMs: number) {
  let f = formatters.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
    formatters.set(zone, f);
  }
  const out: Record<string, number> = {};
  for (const p of f.formatToParts(utcMs)) if (p.type !== "literal") out[p.type] = Number(p.value);
  return out as { year: number; month: number; day: number; hour: number; minute: number };
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Minutes the zone's clock is ahead of UTC at that moment (330 for India, -300 for New York in winter). */
export function offsetMinutes(zone: string, utcMs: number): number {
  const p = partsIn(zone, utcMs);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  return Math.round((asUtc - Math.floor(utcMs / 60000) * 60000) / 60000);
}

const LOCAL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/;

/** The moment a clock in `zone` shows `local` ("YYYY-MM-DDTHH:mm"), or null when either is unusable. */
export function wallToUtc(local: string, zone: string): number | null {
  const m = LOCAL.exec(local);
  if (!m) return null;
  const guess = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
  try {
    const first = offsetMinutes(zone, guess);
    let t = guess - first * 60000;
    // Around a clock change the first guess can land on the wrong side; one more pass settles it.
    const second = offsetMinutes(zone, t);
    if (second !== first) t = guess - second * 60000;
    return t;
  } catch {
    return null;
  }
}

/** What a clock in `zone` shows at that moment, as "YYYY-MM-DDTHH:mm". */
export function utcToWall(utcMs: number, zone: string): string {
  const p = partsIn(zone, utcMs);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

const NAME_LOCALES = ["en-US", "en-IN", "en-GB", "en-AU", "en-CA"];

/** A short name for the zone at that moment: "IST", "EST", "CET", or "GMT+7" where there is no common one. */
export function zoneAbbr(zone: string, utcMs: number): string {
  let fallback = "";
  for (const locale of NAME_LOCALES) {
    try {
      const name = new Intl.DateTimeFormat(locale, { timeZone: zone, timeZoneName: "short" }).formatToParts(utcMs).find((p) => p.type === "timeZoneName")?.value;
      if (!name) continue;
      if (!/^(GMT|UTC)[+-]/.test(name)) return name;
      fallback ||= name;
    } catch {
      return "";
    }
  }
  return fallback;
}

interface Converted {
  /** The viewer's clock time, "YYYY-MM-DDTHH:mm". */
  wall: string;
  deviceAbbr: string;
  placeAbbr: string;
}

/** The viewer's clock time for a time somewhere else. Null when their clocks agree at that moment, or a zone is unknown. */
export function inDeviceTime(local: string, zone: string | null, deviceZone: string | null): Converted | null {
  if (!zone || !deviceZone || zone === deviceZone) return null;
  const utc = wallToUtc(local, zone);
  if (utc === null) return null;
  try {
    if (offsetMinutes(zone, utc) === offsetMinutes(deviceZone, utc)) return null;
    return { wall: utcToWall(utc, deviceZone), deviceAbbr: zoneAbbr(deviceZone, utc), placeAbbr: zoneAbbr(zone, utc) };
  } catch {
    return null;
  }
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const weekday = (date: string) => WEEKDAYS[new Date(`${date}T12:00:00Z`).getUTCDay()];
const join = (...parts: string[]) => parts.filter(Boolean).join(" ");
const zoneFor = (where: Where | null | undefined, ctx: TimeCtx) => (where ? ctx.zoneOf(where) : null) ?? ctx.tripZone;

/** The viewer's side of a time: "1am IST", or "Fri 1am IST" when it falls on another day for them. */
function devicePart(local: string, c: Converted, showZone = true, showDay = true) {
  const day = !showDay || c.wall.slice(0, 10) === local.slice(0, 10) ? "" : weekday(c.wall.slice(0, 10));
  return join(day, fmtTime(c.wall.slice(11, 16)), showZone ? c.deviceAbbr : "");
}

/**
 * A time where it happens, plus the viewer's own time when that differs:
 * "2:30pm" at home, "2:30pm EST · Fri 1am IST" from India for something in New York.
 */
export function fmtTimeAt(local: string, where: Where | null | undefined, ctx: TimeCtx): string {
  const time = fmtTime(local.slice(11, 16));
  const c = inDeviceTime(local, zoneFor(where, ctx), ctx.deviceZone);
  return c ? `${join(time, c.placeAbbr)} · ${devicePart(local, c)}` : time;
}

/** The same for a start and an end that may be in different zones (a flight): "10am EST – 1pm PST · 8:30pm – 11:30pm IST". */
export function fmtRangeAt(start: string, startWhere: Where | null | undefined, end: string, endWhere: Where | null | undefined, ctx: TimeCtx): string {
  const s = inDeviceTime(start, zoneFor(startWhere, ctx), ctx.deviceZone);
  const e = inDeviceTime(end, zoneFor(endWhere, ctx), ctx.deviceZone);
  const from = fmtTime(start.slice(11, 16));
  const to = fmtTime(end.slice(11, 16));
  if (!s && !e) return `${from} – ${to}`;
  // Leaving or landing somewhere on the viewer's own clock: name each end's zone so it is clear which is which.
  if (!s || !e) {
    const utcS = wallToUtc(start, zoneFor(startWhere, ctx) ?? "UTC") ?? 0;
    const utcE = wallToUtc(end, zoneFor(endWhere, ctx) ?? "UTC") ?? 0;
    const sAbbr = s?.placeAbbr ?? (ctx.deviceZone ? zoneAbbr(ctx.deviceZone, utcS) : "");
    const eAbbr = e?.placeAbbr ?? (ctx.deviceZone ? zoneAbbr(ctx.deviceZone, utcE) : "");
    return `${join(from, sAbbr)} – ${join(to, eAbbr)}`;
  }
  const there = s.placeAbbr === e.placeAbbr ? `${from} – ${join(to, e.placeAbbr)}` : `${join(from, s.placeAbbr)} – ${join(to, e.placeAbbr)}`;
  // "Wed 7:45pm – 9:20pm EST": the day is said once when both ends fall on the same one for the viewer.
  const sameDay = s.wall.slice(0, 10) === e.wall.slice(0, 10) && s.wall.slice(0, 10) !== start.slice(0, 10);
  const here = `${devicePart(start, s, s.deviceAbbr !== e.deviceAbbr)} – ${devicePart(end, e, true, !sameDay)}`;
  return `${there} · ${here}`;
}

/** The zone most of these spots are in. */
export function commonZone(spots: Where[], zoneOf: TimeCtx["zoneOf"]): string | null {
  const count = new Map<string, number>();
  let best: string | null = null;
  for (const spot of spots) {
    const zone = zoneOf(spot);
    if (!zone) continue;
    const n = (count.get(zone) ?? 0) + 1;
    count.set(zone, n);
    if (best === null || n > (count.get(best) ?? 0)) best = zone;
  }
  return best;
}

/** A visit's time ("10am – 12pm") on a day of the trip, with the viewer's own time added when it differs. */
export function fmtVisitAt(date: string | null, start: string | null | undefined, end: string | null | undefined, where: Where | null | undefined, ctx: TimeCtx): string {
  if (!start) return "";
  if (!date) return end ? `${fmtTime(start)} – ${fmtTime(end)}` : fmtTime(start);
  const from = `${date}T${start}`;
  return end ? fmtRangeAt(from, where, `${date}T${end}`, where, ctx) : fmtTimeAt(from, where, ctx);
}
