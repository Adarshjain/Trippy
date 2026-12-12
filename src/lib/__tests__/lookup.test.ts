import { describe, expect, it } from "vitest";
import { parseFlightNumber } from "../trip/lookup";
import { addMinutes, parseAeroDataBox, parseAirLabs, parseAviationstack, parseRailRadar, type FlightParseContext } from "../trip/lookup-parsers";
import type { Airport } from "../trip/types";

const AIRPORTS: Record<string, Airport> = {
  DEL: { iata: "DEL", name: "Indira Gandhi International Airport", city: "New Delhi", country: "IN", lat: 28.5, lng: 77.1 },
  BOM: { iata: "BOM", name: "Chhatrapati Shivaji Maharaj International Airport", city: "Mumbai", country: "IN", lat: 19.1, lng: 72.8 },
  CMB: { iata: "CMB", name: "Bandaranaike International Airport", city: "Colombo", country: "LK", lat: 7.2, lng: 79.9 },
  AUH: { iata: "AUH", name: "Zayed International Airport", city: "Abu Dhabi", country: "AE", lat: 24.4, lng: 54.6 },
};
const ctx = (code: string, num: string, date: string): FlightParseContext => ({
  code,
  num,
  date,
  airportByIata: (i) => AIRPORTS[i] ?? null,
  airlineName: (c) => (c === "6E" ? "IndiGo" : c === "UL" ? "SriLankan Airlines" : null),
});

describe("parseFlightNumber", () => {
  it("accepts the common spellings", () => {
    expect(parseFlightNumber("6e5321")).toEqual({ code: "6E", num: "5321" });
    expect(parseFlightNumber("6E 5321")).toEqual({ code: "6E", num: "5321" });
    expect(parseFlightNumber("AI-101")).toEqual({ code: "AI", num: "101" });
    expect(parseFlightNumber("EK0502")).toEqual({ code: "EK", num: "502" });
    expect(parseFlightNumber(" 9w 7 ")).toEqual({ code: "9W", num: "7" });
    expect(parseFlightNumber("QR1234A")).toEqual({ code: "QR", num: "1234A" });
  });
  it("rejects things that are not flight numbers", () => {
    for (const bad of ["", "12345", "AI", "AI12345", "AI0", "A", "AI 1 2", "12134"]) expect(parseFlightNumber(bad)).toBeNull();
  });
});

describe("addMinutes", () => {
  it("rolls over days and months", () => {
    expect(addMinutes("2026-12-31T23:30", 45)).toBe("2027-01-01T00:15");
    expect(addMinutes("2026-12-24T10:00", -60)).toBe("2026-12-24T09:00");
  });
});

describe("parseAeroDataBox", () => {
  const sample = [
    {
      number: "6E 5321",
      codeshareStatus: "IsOperator",
      airline: { name: "IndiGo", iata: "6E" },
      departure: { airport: { iata: "DEL", name: "Delhi" }, scheduledTime: { utc: "2026-12-24 05:10Z", local: "2026-12-24 10:40+05:30" } },
      arrival: { airport: { iata: "BOM", name: "Mumbai" }, scheduledTime: { utc: "2026-12-24 07:25Z", local: "2026-12-24 12:55+05:30" } },
    },
    {
      number: "6E 5321",
      codeshareStatus: "IsOperator",
      airline: { name: "IndiGo", iata: "6E" },
      departure: { airport: { iata: "DEL" }, scheduledTime: { local: "2026-12-23 10:40+05:30" } },
      arrival: { airport: { iata: "BOM" }, scheduledTime: { local: "2026-12-23 12:55+05:30" } },
    },
  ];
  it("picks the flight departing on the date and uses local times", () => {
    const f = parseAeroDataBox(sample, ctx("6E", "5321", "2026-12-24"));
    expect(f).toMatchObject({ airline: "IndiGo", airlineIata: "6E", flightNumber: "6E 5321", departAt: "2026-12-24T10:40", arriveAt: "2026-12-24T12:55", source: "aerodatabox" });
    expect(f?.from?.city).toBe("New Delhi");
    expect(f?.to?.iata).toBe("BOM");
  });
  it("returns null for another date, another flight or junk", () => {
    expect(parseAeroDataBox(sample, ctx("6E", "5321", "2026-12-25"))).toBeNull();
    expect(parseAeroDataBox(sample, ctx("6E", "100", "2026-12-24"))).toBeNull();
    expect(parseAeroDataBox({ message: "nope" }, ctx("6E", "5321", "2026-12-24"))).toBeNull();
  });
  it("builds an airport from the provider when ours lacks it", () => {
    const data = [
      {
        number: "XX 1",
        departure: { airport: { iata: "ZZZ", name: "Zed Field", municipalityName: "Zedville", countryCode: "ZZ", location: { lat: 1.5, lon: 2.5 } }, scheduledTime: { local: "2026-12-24 08:00+01:00" } },
        arrival: { airport: { iata: "DEL" }, scheduledTime: { local: "2026-12-24 20:00+05:30" } },
      },
    ];
    const f = parseAeroDataBox(data, ctx("XX", "1", "2026-12-24"));
    expect(f?.from).toEqual({ iata: "ZZZ", name: "Zed Field", city: "Zedville", country: "ZZ", lat: 1.5, lng: 2.5 });
    expect(f?.airline).toBe("XX");
  });
});

describe("parseAirLabs", () => {
  // Sample from https://airlabs.co/docs/routes: Mon/Wed/Sat, CMB (+5:30) 02:50 -> AUH (+4) 05:50, 270 minutes.
  const sample = {
    response: [
      { flight_iata: "UL2265", airline_iata: "UL", dep_iata: "CMB", dep_time: "02:50", dep_time_utc: "21:20", arr_iata: "AUH", arr_time: "05:50", arr_time_utc: "01:50", duration: 270, days: ["mon", "wed", "sat"] },
    ],
  };
  it("combines the date with local times", () => {
    // 2026-12-23 is a Wednesday.
    const f = parseAirLabs(sample, ctx("UL", "2265", "2026-12-23"));
    expect(f).toMatchObject({ airline: "SriLankan Airlines", flightNumber: "UL 2265", departAt: "2026-12-23T02:50", arriveAt: "2026-12-23T05:50", source: "airlabs" });
    expect(f?.from?.iata).toBe("CMB");
  });
  it("skips days the flight does not operate", () => {
    expect(parseAirLabs(sample, ctx("UL", "2265", "2026-12-24"))).toBeNull(); // Thursday
  });
  it("rolls the arrival to the next day using the duration and offsets", () => {
    const overnight = [{ flight_iata: "6E1", dep_iata: "DEL", dep_time: "23:30", dep_time_utc: "18:00", arr_iata: "BOM", arr_time: "01:40", arr_time_utc: "20:10", duration: 130, days: ["thu"] }];
    expect(parseAirLabs(overnight, ctx("6E", "1", "2026-12-24"))?.arriveAt).toBe("2026-12-25T01:40");
  });
  it("falls back to clock times when the duration is missing", () => {
    const rows = [{ flight_iata: "6E2", dep_iata: "DEL", dep_time: "22:00", arr_iata: "BOM", arr_time: "00:15", days: [] }];
    expect(parseAirLabs(rows, ctx("6E", "2", "2026-12-24"))).toMatchObject({ departAt: "2026-12-24T22:00", arriveAt: "2026-12-25T00:15" });
  });
  it("handles an error payload", () => {
    expect(parseAirLabs({ error: { message: "Wrong API key", code: "unknown_api_key" } }, ctx("UL", "2265", "2026-12-23"))).toBeNull();
  });
});

describe("parseAviationstack", () => {
  const sample = {
    pagination: { limit: 100, offset: 0, count: 1, total: 1 },
    data: [
      {
        flight_date: "2026-12-24",
        flight_status: "scheduled",
        departure: { airport: "Delhi Indira Gandhi", timezone: "Asia/Kolkata", iata: "DEL", scheduled: "2026-12-24T10:40:00+00:00" },
        arrival: { airport: "Mumbai", timezone: "Asia/Kolkata", iata: "BOM", scheduled: "2026-12-24T12:55:00+00:00" },
        airline: { name: "IndiGo", iata: "6E" },
        flight: { number: "5321", iata: "6E5321" },
      },
    ],
  };
  it("takes the scheduled wall-clock times", () => {
    expect(parseAviationstack(sample, ctx("6E", "5321", "2026-12-24"))).toMatchObject({ airline: "IndiGo", departAt: "2026-12-24T10:40", arriveAt: "2026-12-24T12:55", source: "aviationstack" });
  });
  it("ignores other dates and error payloads", () => {
    expect(parseAviationstack(sample, ctx("6E", "5321", "2026-12-30"))).toBeNull();
    expect(parseAviationstack({ error: { code: "usage_limit_reached", type: "usage_limit_reached", info: "x" } }, ctx("6E", "5321", "2026-12-24"))).toBeNull();
  });
});

describe("parseRailRadar", () => {
  const sample = {
    success: true,
    data: {
      train: { number: "12919", name: "Malwa SF Express" },
      route: [
        { sequence: 7, station: { code: "INDB", name: "Indore Jn" }, isHalt: true, arrival: "12:05", arrivalDay: 1, departure: "12:15", departureDay: 1 },
        { sequence: 1, station: { code: "DADN", name: "Dr. Ambedkar Nagar" }, isHalt: true, departure: "11:50", departureDay: 1 },
        { sequence: 8, station: { code: "XXXX", name: "Pass Through" }, isHalt: false, arrival: "13:00", departure: "13:00", arrivalDay: 1, departureDay: 1 },
        { sequence: 20, station: { code: "SVDK", name: "Shri Mata Vaishno Devi Katra" }, isHalt: true, arrival: "04:10", arrivalDay: 2, departure: "04:20", departureDay: 2 },
      ],
    },
  };
  it("orders stops, drops pass-through stations and trims the ends", () => {
    const t = parseRailRadar(sample, "12919");
    expect(t?.name).toBe("Malwa SF Express");
    expect(t?.stops).toEqual([
      { code: "DADN", name: "Dr. Ambedkar Nagar", arrive: null, depart: "11:50", day: 1 },
      { code: "INDB", name: "Indore Jn", arrive: "12:05", depart: "12:15", day: 1 },
      { code: "SVDK", name: "Shri Mata Vaishno Devi Katra", arrive: "04:10", depart: null, day: 2 },
    ]);
    expect(t?.source).toBe("railradar");
  });
  it("returns null for failures", () => {
    expect(parseRailRadar({ success: false, error: { code: "TRAIN_NOT_FOUND" } }, "12919")).toBeNull();
    expect(parseRailRadar({ success: true, data: { train: { number: "1" }, route: [] } }, "1")).toBeNull();
  });
});
