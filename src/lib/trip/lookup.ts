import type { Airport } from "./types";

/** What we learn about a flight from its number. */
export interface FlightLookup {
  airline: string; // "IndiGo"
  airlineIata: string; // "6E"
  flightNumber: string; // "6E 5321" (code, space, digits)
  from: Airport | null;
  to: Airport | null;
  departAt: string | null; // LOCAL time at the departure airport, "YYYY-MM-DDTHH:mm"
  arriveAt: string | null; // LOCAL time at the arrival airport, "YYYY-MM-DDTHH:mm"
  source: string; // provider id that answered
}

/** One station on a train's route. Times are "HH:mm"; day is the 1-based day of the journey. */
export interface TrainStop {
  code: string;
  name: string;
  arrive: string | null;
  depart: string | null;
  day: number;
}

export interface TrainLookup {
  number: string;
  name: string;
  stops: TrainStop[];
  source: string;
}

export interface Airline {
  iata: string;
  name: string;
}

/** Splits "6e5321", "6E 5321", "AI-101", "EK0502" into { code: "6E", num: "5321" }; null when it isn't a flight number. */
export function parseFlightNumber(input: string): { code: string; num: string } | null {
  const m = /^([A-Z0-9]{2})[\s-]*(\d{1,4}[A-Z]?)$/.exec(input.trim().toUpperCase());
  if (!m) return null;
  const [, code, rawNum] = m;
  // Airline codes always contain at least one letter ("6E", "AI"), never just digits.
  if (!/[A-Z]/.test(code)) return null;
  const num = rawNum.replace(/^0+(?=\d)/, "");
  if (/^0+[A-Z]?$/.test(num)) return null;
  return { code, num };
}
