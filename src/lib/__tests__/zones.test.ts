import { describe, expect, it } from "vitest";
import { commonZone, fmtRangeAt, fmtTimeAt, fmtVisitAt, inDeviceTime, NO_ZONES, offsetMinutes, utcToWall, wallToUtc, type TimeCtx } from "@/lib/trip/zones";

const NYC = { lat: 40.7, lng: -74 };
const LA = { lat: 34, lng: -118.2 };
const DELHI = { lat: 28.6, lng: 77.2 };
const zoneOf: TimeCtx["zoneOf"] = (w) => (!w ? null : w.lng < -100 ? "America/Los_Angeles" : w.lng < 0 ? "America/New_York" : "Asia/Kolkata");
const fromIndia: TimeCtx = { deviceZone: "Asia/Kolkata", zoneOf, tripZone: "America/New_York" };

describe("time zones", () => {
  it("knows how far a zone is from UTC, summer and winter", () => {
    expect(offsetMinutes("Asia/Kolkata", Date.UTC(2027, 0, 1))).toBe(330);
    expect(offsetMinutes("America/New_York", Date.UTC(2027, 0, 1))).toBe(-300);
    expect(offsetMinutes("America/New_York", Date.UTC(2027, 6, 1))).toBe(-240);
  });

  it("turns a clock time somewhere into a moment and back", () => {
    const t = wallToUtc("2027-03-10T14:30", "America/New_York");
    expect(t).toBe(Date.UTC(2027, 2, 10, 19, 30));
    expect(utcToWall(t!, "Asia/Kolkata")).toBe("2027-03-11T01:00");
    // The morning after the clocks go forward in New York.
    expect(wallToUtc("2027-03-14T09:00", "America/New_York")).toBe(Date.UTC(2027, 2, 14, 13, 0));
    expect(wallToUtc("not a time", "Asia/Kolkata")).toBeNull();
  });

  it("shows one time when the viewer's clock agrees with the place", () => {
    expect(inDeviceTime("2027-03-10T14:30", "Asia/Kolkata", "Asia/Kolkata")).toBeNull();
    // Different zone names, same clock.
    expect(inDeviceTime("2027-03-10T14:30", "Asia/Kolkata", "Asia/Colombo")).toBeNull();
    expect(fmtTimeAt("2027-03-10T14:30", DELHI, fromIndia)).toBe("2:30pm");
    expect(fmtTimeAt("2027-03-10T14:30", NYC, NO_ZONES)).toBe("2:30pm");
  });

  it("adds the viewer's time when it differs, with the day when that changes too", () => {
    expect(fmtTimeAt("2027-03-10T14:30", NYC, fromIndia)).toBe("2:30pm EST · Thu 1am IST");
    expect(fmtTimeAt("2027-03-10T09:00", NYC, fromIndia)).toBe("9am EST · 7:30pm IST");
    // No spot of its own: the trip's zone is used.
    expect(fmtTimeAt("2027-03-10T09:00", null, fromIndia)).toBe("9am EST · 7:30pm IST");
  });

  it("formats a ride across zones", () => {
    expect(fmtRangeAt("2027-03-10T08:00", NYC, "2027-03-10T11:00", LA, fromIndia)).toBe("8am EST – 11am PST · 6:30pm – Thu 12:30am IST");
    expect(fmtRangeAt("2027-03-10T08:00", NYC, "2027-03-10T10:00", NYC, fromIndia)).toBe("8am – 10am EST · 6:30pm – 8:30pm IST");
    expect(fmtRangeAt("2027-03-10T08:00", DELHI, "2027-03-10T10:00", DELHI, fromIndia)).toBe("8am – 10am");
    // Both ends on the next day for the viewer: the day is said once.
    expect(fmtRangeAt("2027-03-10T15:00", NYC, "2027-03-10T17:00", NYC, fromIndia)).toBe("3pm – 5pm EST · Thu 1:30am – 3:30am IST");
    // Leaving home for somewhere else: each end is named.
    expect(fmtRangeAt("2027-03-10T02:00", DELHI, "2027-03-10T07:00", NYC, fromIndia)).toBe("2am IST – 7am EST");
  });

  it("formats a visit on a day, and plainly when there is no day", () => {
    expect(fmtVisitAt("2027-03-10", "10:00", "12:00", NYC, fromIndia)).toBe("10am – 12pm EST · 8:30pm – 10:30pm IST");
    expect(fmtVisitAt(null, "10:00", "12:00", NYC, fromIndia)).toBe("10am – 12pm");
    expect(fmtVisitAt("2027-03-10", null, null, NYC, fromIndia)).toBe("");
  });

  it("picks the zone most of the trip is in", () => {
    expect(commonZone([NYC, DELHI, NYC], zoneOf)).toBe("America/New_York");
    expect(commonZone([], zoneOf)).toBeNull();
  });
});
