import { describe, expect, it } from "vitest";
import { parseIrctcRapid } from "../trip/lookup-parsers";

// Shaped like the IRCTC API on RapidAPI: minutes since midnight, 1-based day, `stop: false` for pass-through stations.
const row = (station_code: string, station_name: string, day: number, sta_min: number | null, std_min: number | null, stop = true) => ({
  station_code,
  station_name,
  day,
  ...(sta_min === null ? {} : { sta_min }),
  ...(std_min === null ? {} : { std_min }),
  stop,
  platform_number: 1,
});

const OVERNIGHT = {
  status: true,
  message: "Success",
  data: [
    row("MMCT", "MUMBAI CENTRAL", 1, 0, 1050),
    row("BRC", "VADODARA JN", 1, 1290, 1295),
    row("ST", "SURAT", 1, 1200, 1200, false),
    row("NDLS", "NEW DELHI", 2, 495, 0),
  ],
};

describe("parseIrctcRapid", () => {
  it("parses minute-based times, journey days and drops non-halting stations", () => {
    const t = parseIrctcRapid(OVERNIGHT, "12951");
    expect(t).not.toBeNull();
    expect(t?.source).toBe("irctc-rapidapi");
    expect(t?.number).toBe("12951");
    expect(t?.stops.map((s) => s.code)).toEqual(["MMCT", "BRC", "NDLS"]);
    expect(t?.stops[0]).toMatchObject({ arrive: null, depart: "17:30", day: 1 });
    expect(t?.stops[1]).toMatchObject({ arrive: "21:30", depart: "21:35", day: 1 });
    expect(t?.stops[2]).toMatchObject({ arrive: "08:15", depart: null, day: 2 });
  });

  it("accepts a route wrapper, alternative keys and HH:mm strings", () => {
    const t = parseIrctcRapid(
      {
        status: true,
        data: {
          trainName: "Mumbai Rajdhani",
          route: [
            { stationCode: "MMCT", stationName: "Mumbai Central", std_min: "17:30", day: "1" },
            { stationCode: "NDLS", stationName: "New Delhi", arrival: "08:15", day: 2 },
          ],
        },
      },
      "12951",
    );
    expect(t?.name).toBe("Mumbai Rajdhani");
    expect(t?.stops).toEqual([
      { code: "MMCT", name: "Mumbai Central", arrive: null, depart: "17:30", day: 1 },
      { code: "NDLS", name: "New Delhi", arrive: "08:15", depart: null, day: 2 },
    ]);
  });

  it("derives the day from cumulative minutes when no day is given", () => {
    const t = parseIrctcRapid({ data: [{ station_code: "A", sta_min: 0, std_min: 1400 }, { station_code: "B", sta_min: 1500 }] }, "12345");
    expect(t?.stops[1]).toMatchObject({ code: "B", arrive: "01:00", day: 2 });
  });

  it("returns null for garbage, failures and too few stops", () => {
    expect(parseIrctcRapid(null, "12951")).toBeNull();
    expect(parseIrctcRapid("nope", "12951")).toBeNull();
    expect(parseIrctcRapid({ status: false, message: "Invalid train", data: [] }, "12951")).toBeNull();
    expect(parseIrctcRapid({ status: true, data: { foo: 1 } }, "12951")).toBeNull();
    expect(parseIrctcRapid({ status: true, data: [row("MMCT", "MUMBAI", 1, 0, 100), row("X", "Y", 1, 5, 5, false), { junk: true }] }, "12951")).toBeNull();
  });
});
