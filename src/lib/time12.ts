export type Time12 = { hour: number; minute: number; pm: boolean };

/** "HH:mm" (24-hour) -> 12-hour parts, or null when empty/invalid. */
export function to12(value: string): Time12 | null {
  const m = /^(\d{1,2}):(\d{2})/.exec(value);
  if (!m) return null;
  const h = Number(m[1]);
  const minute = Number(m[2]);
  if (h > 23 || minute > 59) return null;
  return { hour: h % 12 === 0 ? 12 : h % 12, minute, pm: h >= 12 };
}

/** 12-hour parts -> "HH:mm" (24-hour). 12 AM is 00:xx, 12 PM is 12:xx. */
export function from12(hour: number, minute: number, pm: boolean): string {
  const h = (hour % 12) + (pm ? 12 : 0);
  return `${String(h).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/** Splits "YYYY-MM-DDTHH:mm" into its date and time parts. */
export function splitDateTime(value: string): { date: string; time: string } {
  const [date = "", time = ""] = value.split("T");
  return { date, time: time.slice(0, 5) };
}

/** The datetime a draft stands for: both parts set, otherwise "". */
export function joinDateTime(date: string, time: string): string {
  return date && time ? `${date}T${time}` : "";
}
