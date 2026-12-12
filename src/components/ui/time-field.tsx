"use client";

import { useState } from "react";
import { cn } from "cn";
import { Input } from "@/components/ui/input";
import { from12, joinDateTime, splitDateTime, to12 } from "@/lib/time12";

const HOURS = Array.from({ length: 12 }, (_, i) => i + 1);
const MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, "0"));

const selectClass =
  "h-full min-w-0 cursor-pointer appearance-none bg-transparent px-1.5 text-center text-base outline-none disabled:cursor-not-allowed";

type TimeFieldProps = {
  id?: string;
  /** "HH:mm" in 24-hour form, or "". */
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  className?: string;
  "aria-label"?: string;
};

/** A 12-hour time picker built from native selects. Value stays "HH:mm" (24-hour). */
export function TimeField({ id, value, onChange, disabled, className, "aria-label": ariaLabel }: TimeFieldProps) {
  const parsed = to12(value);
  // Minute and AM/PM shown while no hour is chosen yet.
  const [draft, setDraft] = useState({ minute: 0, pm: false });
  const minute = parsed ? parsed.minute : draft.minute;
  const pm = parsed ? parsed.pm : draft.pm;
  const hour = parsed?.hour ?? 0;
  const label = (part: string) => (ariaLabel ? `${ariaLabel} ${part.toLowerCase()}` : part);

  return (
    <div
      className={cn(
        "flex h-12 min-h-9 w-fit items-center rounded-[14px] border-[1.5px] border-input bg-card px-1.5 text-base transition-[border-color,box-shadow] focus-within:border-primary focus-within:ring-4 focus-within:ring-primary/15 dark:bg-input/30",
        disabled && "pointer-events-none cursor-not-allowed bg-muted opacity-60",
        className
      )}
    >
      <select
        id={id}
        aria-label={label("Hour")}
        disabled={disabled}
        value={hour}
        onChange={(ev) => {
          const h = Number(ev.target.value);
          if (h === 0) {
            setDraft({ minute, pm });
            onChange("");
          } else onChange(from12(h, minute, pm));
        }}
        className={selectClass}
      >
        <option value={0}>–</option>
        {HOURS.map((h) => (
          <option key={h} value={h}>
            {h}
          </option>
        ))}
      </select>
      <span aria-hidden className="text-muted-foreground">
        :
      </span>
      <select
        aria-label={label("Minute")}
        disabled={disabled}
        value={minute}
        onChange={(ev) => {
          const m = Number(ev.target.value);
          if (parsed) onChange(from12(parsed.hour, m, parsed.pm));
          else setDraft({ minute: m, pm });
        }}
        className={selectClass}
      >
        {MINUTES.map((m) => (
          <option key={m} value={Number(m)}>
            {m}
          </option>
        ))}
      </select>
      <select
        aria-label={label("AM or PM")}
        disabled={disabled}
        value={pm ? "PM" : "AM"}
        onChange={(ev) => {
          const next = ev.target.value === "PM";
          if (parsed) onChange(from12(parsed.hour, parsed.minute, next));
          else setDraft({ minute, pm: next });
        }}
        className={selectClass}
      >
        <option value="AM">AM</option>
        <option value="PM">PM</option>
      </select>
    </div>
  );
}

type DateTimeFieldProps = {
  id?: string;
  /** "YYYY-MM-DDTHH:mm", or "". */
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  className?: string;
};

/** Date input plus a 12-hour TimeField. Emits "YYYY-MM-DDTHH:mm" once both parts are set. */
export function DateTimeField({ id, value, onChange, disabled, className }: DateTimeFieldProps) {
  const [draft, setDraft] = useState(() => splitDateTime(value));
  const [seen, setSeen] = useState(value);
  let current = draft;
  if (value !== seen) {
    // The value changed. Follow it unless it is just the echo of our own draft.
    if (value !== joinDateTime(draft.date, draft.time)) {
      current = splitDateTime(value);
      setDraft(current);
    }
    setSeen(value);
  }

  const update = (next: { date: string; time: string }) => {
    setDraft(next);
    onChange(joinDateTime(next.date, next.time));
  };

  return (
    <div className={cn("flex flex-wrap items-center gap-2", className)}>
      <Input
        id={id}
        type="date"
        value={current.date}
        disabled={disabled}
        onChange={(ev) => update({ date: ev.target.value, time: current.time })}
        className="h-12 min-h-9 min-w-36 flex-1"
      />
      <TimeField value={current.time} disabled={disabled} onChange={(time) => update({ date: current.date, time })} aria-label="Time" />
    </div>
  );
}
