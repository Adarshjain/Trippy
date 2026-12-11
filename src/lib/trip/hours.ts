import type { OpeningPeriod } from "./types";

const DAY_MINUTES = 24 * 60;
const WEEK_MINUTES = 7 * DAY_MINUTES;
const at = (p: { day: number; hour: number; minute: number }) => p.day * DAY_MINUTES + p.hour * 60 + p.minute;

/** Opening intervals as [start, end) minutes from Sunday 00:00, with wrap-around past Saturday handled by the caller. */
function intervals(periods: OpeningPeriod[]): [number, number][] {
  return periods.map((p) => {
    const start = at(p.open);
    if (!p.close) return [0, WEEK_MINUTES]; // open 24/7
    let end = at(p.close);
    if (end <= start) end += WEEK_MINUTES;
    return [start, end];
  });
}

function overlaps(periods: OpeningPeriod[], from: number, to: number) {
  for (const [s, e] of intervals(periods)) {
    for (const shift of [-WEEK_MINUTES, 0, WEEK_MINUTES]) {
      if (s + shift < to && e + shift > from) return true;
    }
  }
  return false;
}

export const weekdayOf = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();
const minutesOf = (time: string) => {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + (m || 0);
};

export type HoursWarning = { kind: "closedDay" } | { kind: "closedAtTime" } | null;

/**
 * Is a visit on `date` (optionally at a time) outside the place's opening hours?
 * Returns null when the hours are unknown or the visit fits.
 */
export function hoursWarning(
  periods: OpeningPeriod[] | undefined,
  date: string | null,
  startTime?: string | null,
  endTime?: string | null,
): HoursWarning {
  if (!periods || !date) return null;
  const day = weekdayOf(date);
  const dayStart = day * DAY_MINUTES;
  // Late-night spill-over from the previous day (e.g. a bar open until 2am) doesn't count as "open today".
  const openToday = intervals(periods).some(([s, e]) =>
    [-WEEK_MINUTES, 0, WEEK_MINUTES].some((shift) => {
      const start = s + shift;
      const end = e + shift;
      return (start >= dayStart && start < dayStart + DAY_MINUTES) || (start < dayStart && end >= dayStart + DAY_MINUTES);
    }),
  );
  if (!openToday) return { kind: "closedDay" };
  if (startTime) {
    const from = dayStart + minutesOf(startTime);
    const to = endTime && minutesOf(endTime) > minutesOf(startTime) ? dayStart + minutesOf(endTime) : from + 1;
    if (!overlaps(periods, from, to)) return { kind: "closedAtTime" };
  }
  return null;
}
