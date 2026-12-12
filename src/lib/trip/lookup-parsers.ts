import type { Airport } from "./types";
import type { FlightLookup, TrainLookup, TrainStop } from "./lookup";

/** Pure response parsers for the flight and train lookup providers. Network code lives in src/server. */

export interface FlightParseContext {
  code: string; // airline IATA, "6E"
  num: string; // digits, "5321"
  date: string; // requested departure date, YYYY-MM-DD
  airportByIata: (iata: string) => Airport | null;
  airlineName: (iata: string) => string | null;
}

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const num = (v: unknown): number | null => {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};
const pad = (n: number) => String(n).padStart(2, "0");

/** "2026-12-24 10:40+05:30" or "2026-12-24T10:40:00+00:00" -> "2026-12-24T10:40" (the wall-clock part, offset ignored). */
export function wallClock(value: unknown): string | null {
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/.exec(str(value) ?? "");
  return m ? `${m[1]}T${m[2]}` : null;
}

/** Adds minutes to a "YYYY-MM-DDTHH:mm" wall-clock value. */
export function addMinutes(local: string, minutes: number): string {
  const [d, t] = local.split("T");
  const [y, mo, da] = d.split("-").map(Number);
  const [h, mi] = t.split(":").map(Number);
  const ms = Date.UTC(y, mo - 1, da, h, mi) + minutes * 60_000;
  const x = new Date(ms);
  return `${x.getUTCFullYear()}-${pad(x.getUTCMonth() + 1)}-${pad(x.getUTCDate())}T${pad(x.getUTCHours())}:${pad(x.getUTCMinutes())}`;
}

const sameFlight = (value: unknown, code: string, digits: string) =>
  (str(value) ?? "").toUpperCase().replace(/[\s-]/g, "").replace(/^([A-Z0-9]{2})0+(?=\d)/, "$1") === `${code}${digits}`;

function airportOf(iata: string | null, ctx: FlightParseContext, fallback?: Partial<Airport>): Airport | null {
  if (!iata) return null;
  const code = iata.toUpperCase();
  const known = ctx.airportByIata(code);
  if (known) return known;
  return {
    iata: code,
    name: fallback?.name ?? code,
    city: fallback?.city ?? "",
    country: fallback?.country ?? "",
    lat: fallback?.lat ?? 0,
    lng: fallback?.lng ?? 0,
  };
}

function build(ctx: FlightParseContext, source: string, parts: Omit<FlightLookup, "airline" | "airlineIata" | "flightNumber" | "source"> & { airline?: string | null }): FlightLookup {
  return {
    airline: parts.airline ?? ctx.airlineName(ctx.code) ?? ctx.code,
    airlineIata: ctx.code,
    flightNumber: `${ctx.code} ${ctx.num}`,
    from: parts.from,
    to: parts.to,
    departAt: parts.departAt,
    arriveAt: parts.arriveAt,
    source,
  };
}

/*
 * AeroDataBox via RapidAPI. Verified against https://doc.aerodatabox.com/rapidapi.html (OpenAPI spec).
 * GET https://aerodatabox.p.rapidapi.com/flights/number/{flightNumber}/{YYYY-MM-DD}?dateLocalRole=Departure
 * Headers: X-RapidAPI-Key, X-RapidAPI-Host: aerodatabox.p.rapidapi.com. Returns an array (204 when nothing is found).
 * Trimmed sample (scheduledTime.local looks like "2026-12-24 10:40+05:30"):
 * [{ "number": "6E 5321", "codeshareStatus": "IsOperator",
 *    "airline": { "name": "IndiGo", "iata": "6E" },
 *    "departure": { "airport": { "iata": "DEL", "name": "Delhi Indira Gandhi", "municipalityName": "New Delhi",
 *                   "countryCode": "IN", "location": { "lat": 28.5665, "lon": 77.1031 } },
 *                   "scheduledTime": { "utc": "2026-12-24 05:10Z", "local": "2026-12-24 10:40+05:30" } },
 *    "arrival": { "airport": { "iata": "BOM", ... }, "scheduledTime": { "utc": "...", "local": "2026-12-24 12:55+05:30" } } }]
 */
export function parseAeroDataBox(json: unknown, ctx: FlightParseContext): FlightLookup | null {
  if (!Array.isArray(json)) return null;
  const flights = json.filter(isObj).filter((f) => sameFlight(f.number, ctx.code, ctx.num));
  const departsOn = (f: Json) => {
    const dep = isObj(f.departure) ? (f.departure as Json) : {};
    return isObj(dep.scheduledTime) && wallClock((dep.scheduledTime as Json).local)?.startsWith(ctx.date);
  };
  const pool = flights.filter(departsOn);
  // Prefer the operating flight over codeshare listings.
  const flight = pool.find((f) => f.codeshareStatus !== "IsCodeshared") ?? pool[0];
  if (!flight) return null;
  const side = (key: "departure" | "arrival") => {
    const s = isObj(flight[key]) ? (flight[key] as Json) : {};
    const ap = isObj(s.airport) ? (s.airport as Json) : {};
    const loc = isObj(ap.location) ? (ap.location as Json) : {};
    const time = isObj(s.scheduledTime) ? wallClock((s.scheduledTime as Json).local) : null;
    const airport = airportOf(str(ap.iata), ctx, {
      name: str(ap.name) ?? undefined,
      city: str(ap.municipalityName) ?? undefined,
      country: str(ap.countryCode) ?? undefined,
      lat: num(loc.lat) ?? undefined,
      lng: num(loc.lon) ?? undefined,
    });
    return { airport, time };
  };
  const dep = side("departure");
  const arr = side("arrival");
  const airline = isObj(flight.airline) ? str((flight.airline as Json).name) : null;
  return build(ctx, "aerodatabox", { airline, from: dep.airport, to: arr.airport, departAt: dep.time, arriveAt: arr.time });
}

const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

/** "HH:mm" -> minutes since midnight, or null. */
function hm(value: unknown): number | null {
  const m = /(\d{1,2}):(\d{2})$/.exec(str(value) ?? "");
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** UTC offset in minutes implied by a local and a UTC clock time. Offsets run from -11h to +14h. */
function offsetMinutes(local: number, utc: number): number {
  let diff = (((local - utc) % 1440) + 1440) % 1440;
  if (diff > 840) diff -= 1440;
  return diff;
}

/*
 * AirLabs routes database. Documented at https://airlabs.co/docs/routes
 * GET https://airlabs.co/api/v9/routes?api_key=KEY&flight_iata=6E5321
 * Wrapped as { request: {...}, response: [...] }; errors come as { error: { message, code } }.
 * dep_time / arr_time are local to each airport, *_utc are UTC, duration is minutes, days are departure weekdays.
 * Trimmed sample from the docs (the API pages show the array under "response"):
 * { "response": [{ "flight_iata": "UL2265", "airline_iata": "UL", "dep_iata": "CMB", "dep_time": "02:50", "dep_time_utc": "21:20",
 *   "arr_iata": "AUH", "arr_time": "05:50", "arr_time_utc": "01:50", "duration": 270, "days": ["mon", "wed", "sat"] }] }
 * Only a weekly schedule, so the date is combined with the local times; the arrival date follows from the duration and offsets.
 */
export function parseAirLabs(json: unknown, ctx: FlightParseContext): FlightLookup | null {
  const rows = Array.isArray(json) ? json : isObj(json) && Array.isArray(json.response) ? json.response : null;
  if (!rows) return null;
  const [y, m, d] = ctx.date.split("-").map(Number);
  const weekday = DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  const matches = rows.filter(isObj).filter((r) => sameFlight(r.flight_iata, ctx.code, ctx.num));
  const row =
    matches.find((r) => Array.isArray(r.days) && r.days.map((x) => String(x).toLowerCase()).includes(weekday)) ??
    // A schedule without any days listed runs daily; one with other days does not run on this date.
    matches.find((r) => !Array.isArray(r.days) || r.days.length === 0);
  if (!row) return null;

  const depLocal = hm(row.dep_time);
  const arrLocal = hm(row.arr_time);
  const departAt = depLocal === null ? null : `${ctx.date}T${pad(Math.floor(depLocal / 60))}:${pad(depLocal % 60)}`;
  let arriveAt: string | null = null;
  if (departAt && arrLocal !== null) {
    const depUtc = hm(row.dep_time_utc);
    const arrUtc = hm(row.arr_time_utc);
    const duration = num(row.duration);
    const arrHm = `${pad(Math.floor(arrLocal / 60))}:${pad(arrLocal % 60)}`;
    if (duration !== null && duration > 0 && depLocal !== null && depUtc !== null && arrUtc !== null) {
      // Departure instant plus duration, shown on the arrival airport's clock.
      const arrOffset = offsetMinutes(arrLocal, arrUtc);
      const depOffset = offsetMinutes(depLocal, depUtc);
      arriveAt = addMinutes(departAt, duration - depOffset + arrOffset);
    } else {
      // Not enough to be exact: an arrival clock time at or before departure means the next day.
      const sameDay = `${ctx.date}T${arrHm}`;
      arriveAt = sameDay > departAt ? sameDay : addMinutes(sameDay, 1440);
    }
  }
  return build(ctx, "airlabs", {
    from: airportOf(str(row.dep_iata), ctx),
    to: airportOf(str(row.arr_iata), ctx),
    departAt,
    arriveAt,
  });
}

/*
 * aviationstack. Documented at https://docs.apilayer.com/aviationstack/docs/api-documentation (field list also on
 * https://learn.microsoft.com/en-us/connectors/aviationstackip/).
 * GET https://api.aviationstack.com/v1/flights?access_key=KEY&flight_iata=6E5321
 * Errors come as { error: { code, type, info } }. Trimmed sample:
 * { "pagination": { "limit": 100, "offset": 0, "count": 1, "total": 1 },
 *   "data": [{ "flight_date": "2026-12-24", "flight_status": "scheduled",
 *     "departure": { "airport": "Delhi Indira Gandhi", "timezone": "Asia/Kolkata", "iata": "DEL", "scheduled": "2026-12-24T10:40:00+00:00" },
 *     "arrival": { "airport": "Mumbai", "timezone": "Asia/Kolkata", "iata": "BOM", "scheduled": "2026-12-24T12:55:00+00:00" },
 *     "airline": { "name": "IndiGo", "iata": "6E" }, "flight": { "number": "5321", "iata": "6E5321" } }] }
 * The docs only say "RFC3339"; in practice the clock part is the airport's local time even though the offset reads +00:00,
 * so the wall-clock part is used as local time (not confirmed in the docs).
 */
export function parseAviationstack(json: unknown, ctx: FlightParseContext): FlightLookup | null {
  if (!isObj(json) || !Array.isArray(json.data)) return null;
  const row = json.data
    .filter(isObj)
    .filter((r) => isObj(r.flight) && sameFlight((r.flight as Json).iata, ctx.code, ctx.num))
    .find((r) => {
      const dep = isObj(r.departure) ? wallClock((r.departure as Json).scheduled) : null;
      return str(r.flight_date) === ctx.date || dep?.startsWith(ctx.date);
    });
  if (!row) return null;
  const side = (key: "departure" | "arrival") => {
    const s = isObj(row[key]) ? (row[key] as Json) : {};
    return { airport: airportOf(str(s.iata), ctx, { name: str(s.airport) ?? undefined }), time: wallClock(s.scheduled) };
  };
  const dep = side("departure");
  const arr = side("arrival");
  const airline = isObj(row.airline) ? str((row.airline as Json).name) : null;
  return build(ctx, "aviationstack", { airline, from: dep.airport, to: arr.airport, departAt: dep.time, arriveAt: arr.time });
}

/*
 * RailRadar (Indian Railways). Documented at https://railradar.in/docs/get-train-details
 * GET https://api.railradar.in/v1/trains/{number}?haltsOnly=true   Header: X-Api-Key. 404 TRAIN_NOT_FOUND for unknown trains.
 * Trimmed sample (arrival is absent at the origin, departure at the destination; *Day is the offset from the start of the journey):
 * { "success": true, "data": {
 *     "train": { "number": "12919", "name": "Malwa SF Express" },
 *     "route": [
 *       { "sequence": 1, "station": { "code": "DADN", "name": "Dr. Ambedkar Nagar" }, "isHalt": true, "departure": "11:50", "departureDay": 1 },
 *       { "sequence": 7, "station": { "code": "INDB", "name": "Indore Jn" }, "isHalt": true, "arrival": "12:05", "arrivalDay": 1, "departure": "12:15", "departureDay": 1 } ] } }
 */
export function parseRailRadar(json: unknown, number: string): TrainLookup | null {
  if (!isObj(json) || json.success === false || !isObj(json.data)) return null;
  const data = json.data as Json;
  const train = isObj(data.train) ? (data.train as Json) : null;
  if (!train || !Array.isArray(data.route)) return null;
  const route = data.route.filter(isObj).sort((a, b) => (num(a.sequence) ?? 0) - (num(b.sequence) ?? 0));
  const time = (v: unknown) => (/^\d{2}:\d{2}/.test(str(v) ?? "") ? (str(v) as string).slice(0, 5) : null);
  const stops: TrainStop[] = [];
  for (const r of route) {
    if (r.isHalt === false) continue;
    const st = isObj(r.station) ? (r.station as Json) : {};
    const code = str(st.code);
    if (!code) continue;
    const day = num(r.arrivalDay) ?? num(r.departureDay) ?? 1;
    stops.push({ code, name: str(st.name) ?? code, arrive: time(r.arrival), depart: time(r.departure), day: Math.max(1, Math.round(day)) });
  }
  if (stops.length < 2) return null;
  stops[0] = { ...stops[0], arrive: null };
  stops[stops.length - 1] = { ...stops[stops.length - 1], depart: null };
  return { number: str(train.number) ?? number, name: str(train.name) ?? number, stops, source: "railradar" };
}

/**
 * IRCTC API on RapidAPI (irctc1.p.rapidapi.com, GET /api/v1/getTrainSchedule?trainNo=12951). The documented response is a
 * list of stations, each with `station_code`, `station_name`, `day` (1-based journey day), `stop` (false for pass-through
 * stations) and `std_min` / `sta_min`: minutes since midnight of that day (1420 = 23:40). It is wrapped as
 * `{ status, message, data }`, where `data` is the list itself or `{ train_name, route: [...] }`. Key names and time
 * formats vary between versions, so every field is read tolerantly ("HH:mm" strings are accepted instead of minutes).
 */
export function parseIrctcRapid(json: unknown, number: string): TrainLookup | null {
  if (!isObj(json) || json.status === false || json.success === false) return null;
  const data = json.data;
  const dataObj = isObj(data) ? data : null;
  const rows = Array.isArray(data) ? data : dataObj && Array.isArray(dataObj.route) ? dataObj.route : null;
  if (!rows) return null;
  const name = (dataObj && (str(dataObj.train_name) ?? str(dataObj.trainName) ?? str(dataObj.name))) ?? str(json.train_name) ?? number;

  // Minutes since midnight (number or numeric string) or an "HH:mm" string -> { time: "HH:mm", extraDays }.
  const clock = (v: unknown): { time: string; extraDays: number } | null => {
    const hm = /^(\d{1,2}):(\d{2})/.exec(str(v) ?? "");
    if (hm) {
      const h = Number(hm[1]);
      const m = Number(hm[2]);
      return h < 24 && m < 60 ? { time: `${pad(h)}:${pad(m)}`, extraDays: 0 } : null;
    }
    const n = typeof v === "string" && /^\d+$/.test(v.trim()) ? Number(v) : typeof v === "number" ? v : null;
    if (n === null || !Number.isFinite(n) || n < 0) return null;
    const mins = Math.round(n);
    return { time: `${pad(Math.floor((mins % 1440) / 60))}:${pad(mins % 60)}`, extraDays: Math.floor(mins / 1440) };
  };

  const stops: TrainStop[] = [];
  for (const r of rows) {
    if (!isObj(r)) continue;
    const halt = r.stop ?? r.is_halt ?? r.halt;
    if (halt === false || halt === 0 || halt === "false" || halt === "0") continue;
    const code = str(r.station_code) ?? str(r.stationCode) ?? str(r.code);
    if (!code) continue;
    const arr = clock(r.sta_min ?? r.arrive ?? r.arrival ?? r.sta);
    const dep = clock(r.std_min ?? r.depart ?? r.departure ?? r.std);
    const dayRaw = num(r.day) ?? num(r.day_count);
    const day = Math.max(1, Math.round(dayRaw ?? 1 + (arr?.extraDays ?? dep?.extraDays ?? 0)));
    stops.push({ code, name: str(r.station_name) ?? str(r.stationName) ?? str(r.name) ?? code, arrive: arr?.time ?? null, depart: dep?.time ?? null, day });
  }
  if (stops.length < 2) return null;
  stops[0] = { ...stops[0], arrive: null };
  stops[stops.length - 1] = { ...stops[stops.length - 1], depart: null };
  return { number, name, stops, source: "irctc-rapidapi" };
}
