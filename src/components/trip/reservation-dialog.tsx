"use client";

import { useEffect, useState } from "react";
import { Plane } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/client/http";
import { useDebounced } from "@/lib/client/hooks";
import type { Airport, ReservationType } from "@/lib/trip/types";
import { RESERVATION_META } from "./reservations";

type Field =
  | { key: string; label: string; kind: "text" | "date" | "datetime" | "textarea"; placeholder?: string; half?: boolean }
  | { key: string; label: string; kind: "airport"; half?: boolean };

const COMMON: Field[] = [
  { key: "confirmation", label: "Confirmation number", kind: "text" },
  { key: "notes", label: "Notes", kind: "textarea" },
];

const FIELDS: Record<ReservationType, Field[]> = {
  flight: [
    { key: "airline", label: "Airline", kind: "text", placeholder: "e.g. ANA", half: true },
    { key: "flightNumber", label: "Flight number", kind: "text", placeholder: "e.g. NH 847", half: true },
    { key: "from", label: "From", kind: "airport", half: true },
    { key: "to", label: "To", kind: "airport", half: true },
    { key: "departAt", label: "Departs (local time)", kind: "datetime", half: true },
    { key: "arriveAt", label: "Arrives (local time)", kind: "datetime", half: true },
    ...COMMON,
  ],
  lodging: [
    { key: "name", label: "Name", kind: "text", placeholder: "Hotel or rental name" },
    { key: "address", label: "Address", kind: "text" },
    { key: "checkIn", label: "Check-in", kind: "date", half: true },
    { key: "checkOut", label: "Check-out", kind: "date", half: true },
    ...COMMON,
  ],
  rentalCar: [
    { key: "company", label: "Company", kind: "text" },
    { key: "pickUpLocation", label: "Pick-up location", kind: "text", half: true },
    { key: "pickUpAt", label: "Pick-up time", kind: "datetime", half: true },
    { key: "dropOffLocation", label: "Drop-off location", kind: "text", half: true },
    { key: "dropOffAt", label: "Drop-off time", kind: "datetime", half: true },
    ...COMMON,
  ],
  train: transit("Operator", "Train number"),
  bus: transit("Operator", "Route or number"),
  ferry: transit("Operator", "Sailing"),
  cruise: transit("Cruise line", "Ship"),
};

function transit(carrier: string, number: string): Field[] {
  return [
    { key: "carrier", label: carrier, kind: "text", half: true },
    { key: "number", label: number, kind: "text", half: true },
    { key: "from", label: "From", kind: "text", half: true },
    { key: "to", label: "To", kind: "text", half: true },
    { key: "departAt", label: "Departs (local time)", kind: "datetime", half: true },
    { key: "arriveAt", label: "Arrives (local time)", kind: "datetime", half: true },
    ...COMMON,
  ];
}

export function ReservationDialog({
  type,
  initial,
  open,
  onOpenChange,
  onSave,
}: {
  type: ReservationType;
  initial: Record<string, unknown> | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Receives every field; empty ones are null so they clear any previous value. */
  onSave: (data: Record<string, unknown>) => void;
}) {
  const [values, setValues] = useState<Record<string, unknown>>(initial ?? {});
  const meta = RESERVATION_META[type];
  const set = (key: string, value: unknown) => setValues((v) => ({ ...v, [key]: value }));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const data: Record<string, unknown> = {};
    for (const f of FIELDS[type]) {
      const v = values[f.key];
      data[f.key] = typeof v === "string" ? v.trim() || null : (v ?? null);
    }
    onSave(data);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <meta.icon className="size-4" /> {initial ? `Edit ${meta.label.toLowerCase()}` : `Add ${meta.label.toLowerCase()}`}
            </DialogTitle>
            <DialogDescription>Fill in what you know. Everything is optional.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            {FIELDS[type].map((f) => {
              const id = `res-${f.key}`;
              const value = values[f.key];
              return (
                <div key={f.key} className={f.half ? "col-span-2 space-y-1.5 sm:col-span-1" : "col-span-2 space-y-1.5"}>
                  <Label htmlFor={id}>{f.label}</Label>
                  {f.kind === "airport" ? (
                    <AirportPicker id={id} value={(value as Airport | null) ?? null} onChange={(a) => set(f.key, a)} />
                  ) : f.kind === "textarea" ? (
                    <Textarea id={id} rows={2} value={(value as string) ?? ""} onChange={(e) => set(f.key, e.target.value)} maxLength={2000} />
                  ) : (
                    <Input
                      id={id}
                      type={f.kind === "datetime" ? "datetime-local" : f.kind}
                      value={(value as string) ?? ""}
                      onChange={(e) => set(f.key, e.target.value)}
                      placeholder={f.kind === "text" ? f.placeholder : undefined}
                      maxLength={f.kind === "text" ? 200 : undefined}
                      className="h-10"
                    />
                  )}
                </div>
              );
            })}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" className="h-10" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" className="h-10">
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AirportPicker({ id, value, onChange }: { id: string; value: Airport | null; onChange: (a: Airport | null) => void }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [found, setFound] = useState<Airport[]>([]);
  const [active, setActive] = useState(0);
  const debounced = useDebounced(query.trim(), 150);

  useEffect(() => {
    if (!debounced) return;
    let live = true;
    api<{ airports: Airport[] }>(`/api/airports?q=${encodeURIComponent(debounced)}`)
      .then((r) => {
        if (live) {
          setFound(r.airports);
          setActive(0);
        }
      })
      .catch(() => live && setFound([]));
    return () => {
      live = false;
    };
  }, [debounced]);
  const results = debounced ? found : [];

  const choose = (a: Airport) => {
    onChange(a);
    setQuery("");
    setOpen(false);
  };
  const listId = `${id}-list`;
  const showList = open && results.length > 0;

  return (
    <div className="relative">
      <Input
        id={id}
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showList ? `${listId}-${active}` : undefined}
        autoComplete="off"
        className="h-10"
        placeholder="City or airport code"
        value={open ? query : value ? `${value.iata} · ${value.city || value.name}` : ""}
        onFocus={() => {
          setQuery("");
          setOpen(true);
        }}
        onBlur={() => setOpen(false)}
        onChange={(e) => {
          setQuery(e.target.value);
          if (!e.target.value && value) onChange(null);
        }}
        onKeyDown={(e) => {
          if (!showList) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((i) => Math.min(i + 1, results.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((i) => Math.max(i - 1, 0));
          } else if (e.key === "Enter") {
            e.preventDefault();
            choose(results[active]);
          } else if (e.key === "Escape") {
            e.stopPropagation();
            setOpen(false);
          }
        }}
      />
      {showList ? (
        <ul
          id={listId}
          role="listbox"
          onMouseDown={(e) => e.preventDefault()}
          className="absolute inset-x-0 top-full z-50 mt-1 max-h-56 overflow-y-auto rounded-xl border bg-popover p-1 text-popover-foreground shadow-lg"
        >
          {results.map((a, i) => (
            <li
              key={a.iata}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onClick={() => choose(a)}
              onMouseEnter={() => setActive(i)}
              className={`flex cursor-default items-center gap-2 rounded-lg px-2 py-1.5 text-sm ${i === active ? "bg-accent text-accent-foreground" : ""}`}
            >
              <Plane className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="w-9 shrink-0 font-mono text-xs font-semibold">{a.iata}</span>
              <span className="min-w-0 truncate">
                {a.city ? `${a.city} · ` : ""}
                <span className="text-muted-foreground">{a.name}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
