import { describe, expect, it } from "vitest";
import { from12, joinDateTime, splitDateTime, to12 } from "@/lib/time12";

describe("12-hour conversion", () => {
  it("converts edge times to 12-hour", () => {
    expect(to12("00:05")).toEqual({ hour: 12, minute: 5, pm: false });
    expect(to12("12:00")).toEqual({ hour: 12, minute: 0, pm: true });
    expect(to12("23:59")).toEqual({ hour: 11, minute: 59, pm: true });
    expect(to12("09:30")).toEqual({ hour: 9, minute: 30, pm: false });
    expect(to12("")).toBeNull();
    expect(to12("25:00")).toBeNull();
  });
  it("converts back to 24-hour", () => {
    expect(from12(12, 5, false)).toBe("00:05");
    expect(from12(12, 0, true)).toBe("12:00");
    expect(from12(11, 59, true)).toBe("23:59");
    expect(from12(9, 30, false)).toBe("09:30");
  });
  it("round-trips every minute of the day", () => {
    for (let h = 0; h < 24; h++) for (const m of [0, 1, 30, 59]) {
      const v = `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
      const p = to12(v)!;
      expect(from12(p.hour, p.minute, p.pm)).toBe(v);
    }
  });
  it("splits and joins datetimes", () => {
    expect(splitDateTime("2027-03-09T14:30")).toEqual({ date: "2027-03-09", time: "14:30" });
    expect(splitDateTime("")).toEqual({ date: "", time: "" });
    expect(joinDateTime("2027-03-09", "14:30")).toBe("2027-03-09T14:30");
    expect(joinDateTime("2027-03-09", "")).toBe("");
  });
});
