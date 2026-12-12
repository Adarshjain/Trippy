"use client";

import { useState } from "react";
import { format, parseISO } from "date-fns";
import { CalendarDays } from "lucide-react";
import type { DateRange } from "react-day-picker";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useIsDesktop } from "@/lib/client/hooks";
import { fmtDateRange } from "@/lib/format";
import { cn } from "cn";

const iso = (d: Date) => format(d, "yyyy-MM-dd");

export function DateRangePicker({
  start,
  end,
  onChange,
  className,
  variant = "outline",
  disabled,
  label,
}: {
  start: string | null;
  end: string | null;
  onChange: (start: string | null, end: string | null) => void;
  className?: string;
  variant?: "outline" | "ghost";
  disabled?: boolean;
  /** Text for the button when dates are set. Defaults to the full date range. */
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<DateRange | undefined>();
  const desktop = useIsDesktop();
  const selected: DateRange | undefined = draft ?? (start ? { from: parseISO(start), to: parseISO(end ?? start) } : undefined);

  const commit = (range: DateRange | undefined) => {
    if (range?.from) onChange(iso(range.from), iso(range.to ?? range.from));
    setDraft(undefined);
    setOpen(false);
  };

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) setDraft(undefined);
      }}
    >
      <PopoverTrigger
        disabled={disabled}
        render={<Button variant={variant} className={cn("justify-start gap-2 font-normal", !start && "text-muted-foreground", className)} />}
      >
        <CalendarDays className="size-4 shrink-0" />
        <span className="truncate">{start ? (label ?? fmtDateRange(start, end)) : "Add dates"}</span>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-0">
        <Calendar
          mode="range"
          numberOfMonths={desktop ? 2 : 1}
          defaultMonth={selected?.from}
          selected={selected}
          onSelect={setDraft}
        />
        <div className="flex items-center justify-between gap-2 border-t p-2">
          <Button
            variant="ghost"
            size="sm"
            disabled={!start}
            onClick={() => {
              onChange(null, null);
              setDraft(undefined);
              setOpen(false);
            }}
          >
            Clear dates
          </Button>
          <Button size="sm" disabled={!draft?.from} onClick={() => commit(draft)}>
            Done
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
