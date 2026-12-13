"use client";

import { useEffect, useState } from "react";
import { addDays, format, parseISO } from "date-fns";
import { Check, ChevronDown, Loader2, MapPin, Plane, Search, X } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { DateTimeField } from "@/components/ui/time-field";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/client/http";
import { useDebounced } from "@/lib/client/hooks";
import { fmtDateTime, fmtTime } from "@/lib/format";
import { parseFlightNumber, type Airline, type FlightLookup, type TrainLookup } from "@/lib/trip/lookup";
import type { Airport, Cost, ReservationType } from "@/lib/trip/types";
import { Attachments, attachWhenSaved, PendingAttachments } from "./attachments";
import { CostFields, parseCost } from "./money";
import { PlaceSearch, type PickedPlace } from "./place-search";
import { RESERVATION_META } from "./reservations";
import { useTrip, useTripStore } from "./store";

type Field =
  | { key: string; label: string; kind: "text" | "date" | "datetime"; placeholder?: string; half?: boolean }
  | { key: string; label: string; kind: "airport"; half?: boolean }
  /** A stop looked up in the place search; `idKey` holds the place it was matched to, if any. */
  | { key: string; label: string; kind: "stop"; idKey: string; placeholder: string; half?: boolean };

const FIELDS: Record<ReservationType, Field[]> = {
  flight: [
    { key: "airline", label: "Airline", kind: "text", placeholder: "e.g. IndiGo", half: true },
    { key: "flightNumber", label: "Flight number", kind: "text", placeholder: "e.g. 6E 5321", half: true },
    { key: "from", label: "From", kind: "airport", half: true },
    { key: "to", label: "To", kind: "airport", half: true },
    { key: "departAt", label: "Departs (local time)", kind: "datetime", half: true },
    { key: "arriveAt", label: "Arrives (local time)", kind: "datetime", half: true },
  ],
  lodging: [
    { key: "name", label: "Name", kind: "text", placeholder: "Hotel or rental name" },
    { key: "address", label: "Address", kind: "text" },
    { key: "checkIn", label: "Check-in", kind: "date", half: true },
    { key: "checkOut", label: "Check-out", kind: "date", half: true },
  ],
  restaurant: [
    { key: "name", label: "Name", kind: "text", placeholder: "Restaurant name" },
    { key: "at", label: "Date and time", kind: "datetime", half: true },
    { key: "partySize", label: "People", kind: "text", placeholder: "e.g. 4", half: true },
    { key: "address", label: "Address", kind: "text" },
  ],
  rentalCar: [
    { key: "company", label: "Company", kind: "text" },
    { key: "pickUpLocation", label: "Pick-up location", kind: "text", half: true },
    { key: "pickUpAt", label: "Pick-up time", kind: "datetime", half: true },
    { key: "dropOffLocation", label: "Drop-off location", kind: "text", half: true },
    { key: "dropOffAt", label: "Drop-off time", kind: "datetime", half: true },
  ],
  train: transit("Train name", "Train number", "station"),
  bus: transit("Operator", "Route or number", "bus stop"),
  ferry: transit("Operator", "Sailing", "port"),
  cruise: transit("Cruise line", "Ship", "port"),
};

/** Where and when first, as on a ticket; who runs it comes last because it is the part people most often skip. */
function transit(carrier: string, number: string, stop: string): Field[] {
  return [
    { key: "from", label: "From", kind: "stop", idKey: "fromPlaceId", placeholder: `Search for the ${stop} or city` },
    { key: "to", label: "To", kind: "stop", idKey: "toPlaceId", placeholder: `Search for the ${stop} or city` },
    { key: "departAt", label: "Departs (local time)", kind: "datetime" },
    { key: "arriveAt", label: "Arrives (local time)", kind: "datetime" },
    { key: "carrier", label: carrier, kind: "text", half: true },
    { key: "number", label: number, kind: "text", half: true },
  ];
}

const TRANSIT_TYPES: readonly ReservationType[] = ["train", "bus", "ferry", "cruise"];

/** Keys saved for every booking besides the type's own fields. */
const EXTRA_KEYS = ["confirmation", "notes"] as const;

const shiftDay = (date: string, days: number) => format(addDays(parseISO(date), days), "yyyy-MM-dd");
const str = (v: unknown) => (typeof v === "string" ? v : "");

/** What a new booking starts with when it is added from a day. */
function startingValues(type: ReservationType, date: string | null): Record<string, unknown> {
  if (!date) return {};
  if (type === "lodging") return { checkIn: date, checkOut: shiftDay(date, 1) };
  if (type === "restaurant") return { at: `${date}T20:00` };
  return {};
}

type Lookup =
  | { state: "idle" | "busy" | "missing" | "off" }
  | { state: "flight"; flight: FlightLookup }
  | { state: "train"; train: TrainLookup; from: number; to: number };

export function ReservationDialog({
  type,
  initial,
  open,
  onOpenChange,
  onSave,
  defaultDate = null,
  bias = null,
  blockId,
}: {
  type: ReservationType;
  initial: Record<string, unknown> | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /**
   * Receives every field; empty ones are null so they clear any previous value.
   * For a new booking it returns the id of the block it made, so files chosen in the form can be attached to it.
   */
  onSave: (data: Record<string, unknown>) => string | void;
  /** The booking being edited. Files attached in the form go straight onto it. */
  blockId?: string;
  /** The day the booking is being added to, used to pre-fill dates. */
  defaultDate?: string | null;
  /** Where to look first when searching for a hotel or restaurant. */
  bias?: { lat: number; lng: number } | null;
}) {
  const tripCurrency = useTrip((s) => s.trip.currency);
  const mergePlaces = useTrip((s) => s.mergePlaces);
  const places = useTrip((s) => s.places);
  const store = useTripStore();
  // Uploading needs edit rights; someone who can only suggest fills in the form without files.
  const canAttach = useTrip((s) => s.canEdit);
  /** Files chosen for a booking that doesn't exist yet. */
  const [pending, setPending] = useState<File[]>([]);
  const [values, setValues] = useState<Record<string, unknown>>(() => initial ?? startingValues(type, defaultDate));
  const initialCost = (initial?.cost as Cost | null | undefined) ?? null;
  const [amount, setAmount] = useState(initialCost ? String(initialCost.amount) : "");
  const [currency, setCurrency] = useState(initialCost?.currency ?? tripCurrency);
  /** The day to look a flight up on, or the day a train is boarded. */
  const [date, setDate] = useState(() => str(initial?.departAt).slice(0, 10) || defaultDate || "");
  const [lookup, setLookup] = useState<Lookup>({ state: "idle" });
  const canLookUp = type === "flight" || type === "train";
  // Flights and trains start as "number, date, look up"; the full form opens when editing or when the lookup has no answer.
  const [detailsOpen, setDetailsOpen] = useState(!canLookUp || Boolean(initial));
  const [extrasOpen, setExtrasOpen] = useState(Boolean(initial && (initial.confirmation || initial.notes || initial.cost)));
  const meta = RESERVATION_META[type];
  const set = (key: string, value: unknown) => setValues((v) => ({ ...v, [key]: value }));
  const patch = (more: Record<string, unknown>) => setValues((v) => ({ ...v, ...more }));

  const numberKey = type === "flight" ? "flightNumber" : "number";
  const number = str(values[numberKey]).trim();

  const lookUp = async () => {
    if (!number || lookup.state === "busy") return;
    setLookup({ state: "busy" });
    try {
      if (type === "flight") {
        const res = await api<{ flight: FlightLookup | null; configured: boolean }>(
          `/api/flights/lookup?number=${encodeURIComponent(number)}&date=${encodeURIComponent(date)}`,
        );
        if (res.flight) {
          const f = res.flight;
          patch({ airline: f.airline, flightNumber: f.flightNumber, from: f.from, to: f.to, departAt: f.departAt, arriveAt: f.arriveAt });
          setLookup({ state: "flight", flight: f });
          return;
        }
        setLookup({ state: res.configured ? "missing" : "off" });
      } else {
        const res = await api<{ train: TrainLookup | null; configured: boolean }>(`/api/trains/lookup?number=${encodeURIComponent(number)}`);
        if (res.train && res.train.stops.length >= 2) {
          applyTrain(res.train, 0, res.train.stops.length - 1, date);
          return;
        }
        setLookup({ state: res.configured ? "missing" : "off" });
      }
    } catch {
      setLookup({ state: "missing" });
    }
    setDetailsOpen(true);
    // Without a lookup, the airline's name can still be read off the flight number.
    if (type === "flight" && !str(values.airline)) {
      const code = parseFlightNumber(number)?.code;
      if (code) {
        api<{ airlines: Airline[] }>(`/api/airlines?q=${code}`)
          .then((r) => {
            const hit = r.airlines.find((a) => a.iata === code);
            if (hit) setValues((v) => (str(v.airline) ? v : { ...v, airline: hit.name }));
          })
          .catch(() => {});
      }
    }
  };

  /** Fills the form from a train's timetable, for a ride between two of its stops that boards on `day`. */
  const applyTrain = (train: TrainLookup, from: number, to: number, day: string) => {
    const a = train.stops[from];
    const b = train.stops[to];
    const leave = a.depart ?? a.arrive;
    const reach = b.arrive ?? b.depart;
    patch({
      carrier: train.name,
      number: train.number,
      from: a.name,
      to: b.name,
      fromPlaceId: null,
      toPlaceId: null,
      departAt: day && leave ? `${day}T${leave}` : null,
      arriveAt: day && reach ? `${shiftDay(day, Math.max(b.day - a.day, 0))}T${reach}` : null,
    });
    setLookup({ state: "train", train, from, to });
  };

  const onPlace = (picked: PickedPlace) => {
    if ("place" in picked) {
      mergePlaces({ [picked.place.id]: picked.place });
      patch({ name: picked.place.name, address: picked.place.address ?? "", placeId: picked.place.id });
    } else {
      patch({ name: picked.customName, placeId: null });
    }
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const data: Record<string, unknown> = {};
    for (const key of [...FIELDS[type].map((f) => f.key), ...EXTRA_KEYS]) {
      const v = values[key];
      data[key] = typeof v === "string" ? v.trim() || null : (v ?? null);
    }
    if (type === "lodging" || type === "restaurant") data.placeId = str(values.placeId) || null;
    if (TRANSIT_TYPES.includes(type)) {
      data.fromPlaceId = (data.from && str(values.fromPlaceId)) || null;
      data.toPlaceId = (data.to && str(values.toPlaceId)) || null;
    }
    data.cost = parseCost(amount, currency);
    const created = onSave(data);
    if (created && pending.length) void attachWhenSaved(store, created, pending);
    onOpenChange(false);
  };

  const fields = FIELDS[type].filter((f) => !(canLookUp && f.key === numberKey));
  const placeName = str(values.name);
  const stops = lookup.state === "train" ? lookup.train.stops.map((s, i) => ({ value: String(i), label: `${s.name}${s.depart || s.arrive ? ` · ${fmtTime(s.depart ?? s.arrive)}` : ""}` })) : [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <meta.icon className="size-6 text-primary-strong" /> {initial ? `Edit ${meta.label.toLowerCase()}` : `Add ${meta.label.toLowerCase()}`}
            </DialogTitle>
            <DialogDescription>
              {type === "flight"
                ? "Enter the flight number and date and the rest is filled in."
                : type === "train"
                  ? "Enter the train number to pick your stations from its route."
                  : type === "lodging" || type === "restaurant"
                    ? "Search for the place, then set the dates."
                    : type === "rentalCar"
                      ? "Fill in what you know. Everything is optional."
                      : "Search for where it leaves from and where it goes, then set the times."}
            </DialogDescription>
          </DialogHeader>

          {canLookUp ? (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div className={cn("space-y-1.5", type === "train" && "col-span-2 sm:col-span-1")}>
                  <Label htmlFor="res-number">{type === "flight" ? "Flight number" : "Train number"}</Label>
                  <Input
                    id="res-number"
                    value={str(values[numberKey])}
                    onChange={(e) => set(numberKey, e.target.value)}
                    placeholder={type === "flight" ? "e.g. 6E 5321" : "e.g. 12134"}
                    autoCapitalize="characters"
                    autoComplete="off"
                    maxLength={20}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        lookUp();
                      }
                    }}
                  />
                </div>
                <div className={cn("space-y-1.5", type === "train" && "col-span-2 sm:col-span-1")}>
                  <Label htmlFor="res-date">{type === "flight" ? "Departure date" : "Travel date"}</Label>
                  <Input
                    id="res-date"
                    type="date"
                    value={date}
                    onChange={(e) => {
                      setDate(e.target.value);
                      if (lookup.state === "train") applyTrain(lookup.train, lookup.from, lookup.to, e.target.value);
                    }}
                  />
                </div>
              </div>
              <Button type="button" variant="secondary" className="h-11 w-full gap-2 font-semibold" disabled={!number || (type === "flight" && !date) || lookup.state === "busy"} onClick={lookUp}>
                {lookup.state === "busy" ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />}
                {type === "flight" ? "Look up flight" : "Look up train"}
              </Button>

              {lookup.state === "flight" ? (
                <div className="rounded-[16px] border border-primary/30 bg-primary-soft/60 p-3.5" role="status">
                  <p className="flex items-center gap-1.5 text-[15px] font-bold">
                    <Check className="size-4 text-primary-strong" />
                    {lookup.flight.airline} {lookup.flight.flightNumber}
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {[
                      lookup.flight.from ? `${lookup.flight.from.city || lookup.flight.from.name} (${lookup.flight.from.iata})` : null,
                      lookup.flight.to ? `${lookup.flight.to.city || lookup.flight.to.name} (${lookup.flight.to.iata})` : null,
                    ]
                      .filter(Boolean)
                      .join(" → ")}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {[lookup.flight.departAt ? `Departs ${fmtDateTime(lookup.flight.departAt)}` : null, lookup.flight.arriveAt ? `arrives ${fmtDateTime(lookup.flight.arriveAt)}` : null]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
              ) : null}

              {lookup.state === "train" ? (
                <div className="space-y-3 rounded-[16px] border border-primary/30 bg-primary-soft/60 p-3.5">
                  <p className="flex items-center gap-1.5 text-[15px] font-bold" role="status">
                    <Check className="size-4 text-primary-strong" />
                    {lookup.train.name} · {lookup.train.number}
                  </p>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {(["from", "to"] as const).map((end) => (
                      <div key={end} className="space-y-1.5">
                        <Label htmlFor={`res-stop-${end}`}>{end === "from" ? "Boarding at" : "Getting off at"}</Label>
                        <Select
                          items={stops}
                          value={String(lookup[end])}
                          onValueChange={(v) => {
                            const i = Number(v);
                            if (end === "from") applyTrain(lookup.train, i, Math.max(lookup.to, Math.min(i + 1, stops.length - 1)), date);
                            else applyTrain(lookup.train, Math.min(lookup.from, Math.max(i - 1, 0)), i, date);
                          }}
                        >
                          <SelectTrigger id={`res-stop-${end}`} className="w-full bg-card">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent className="max-h-72">
                            {stops.map((s) => (
                              <SelectItem key={s.value} value={s.value}>
                                {s.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    ))}
                  </div>
                  {!date ? <p className="text-sm text-muted-foreground">Set the travel date to fill in the times.</p> : null}
                </div>
              ) : null}

              {lookup.state === "missing" || lookup.state === "off" ? (
                <p className="rounded-[14px] bg-secondary px-3.5 py-2.5 text-sm text-muted-foreground" role="status">
                  {lookup.state === "off"
                    ? `${type === "flight" ? "Flight" : "Train"} lookup isn't switched on yet, so fill in the details below.`
                    : `Couldn't find that ${type} for this date. Check the number, or fill in the details below.`}
                </p>
              ) : null}
            </div>
          ) : null}

          {type === "lodging" || type === "restaurant" ? (
            placeName ? (
              <div className="flex items-center gap-2 rounded-[16px] border border-primary/30 bg-primary-soft/60 py-2 pr-1.5 pl-3.5">
                <meta.icon className="size-5 shrink-0 text-primary-strong" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15px] font-bold">{placeName}</p>
                  {str(values.address) ? <p className="truncate text-sm text-muted-foreground">{str(values.address)}</p> : null}
                </div>
                <Button type="button" variant="ghost" size="icon" className="size-10 shrink-0 text-muted-foreground" aria-label="Choose a different place" onClick={() => patch({ name: "", address: "", placeId: null })}>
                  <X className="size-[18px]" />
                </Button>
              </div>
            ) : (
              <div className="rounded-[14px] border-[1.5px] border-input bg-card">
                <PlaceSearch onPick={onPlace} bias={bias} placeholder={type === "lodging" ? "Search for the hotel or stay" : "Search for the restaurant"} />
              </div>
            )
          ) : null}

          {canLookUp ? (
            <Disclosure open={detailsOpen} onToggle={() => setDetailsOpen((o) => !o)} label={detailsOpen ? "Hide details" : lookup.state === "flight" || lookup.state === "train" ? "Check or change the details" : "Enter the details yourself"} />
          ) : null}

          {detailsOpen ? (
            <div className="grid grid-cols-2 gap-4">
              {fields
                .filter((f) => !((type === "lodging" || type === "restaurant") && (f.key === "name" || f.key === "address") && !placeName))
                .map((f) => {
                  const id = `res-${f.key}`;
                  const value = values[f.key];
                  return (
                    <div key={f.key} className={f.half ? "col-span-2 space-y-1.5 sm:col-span-1" : "col-span-2 space-y-1.5"}>
                      <Label htmlFor={id}>{f.label}</Label>
                      {f.kind === "airport" ? (
                        <AirportPicker id={id} value={(value as Airport | null) ?? null} onChange={(a) => set(f.key, a)} />
                      ) : f.kind === "stop" ? (
                        <StopPicker
                          id={id}
                          label={f.label}
                          name={str(value)}
                          address={places[str(values[f.idKey])]?.address ?? null}
                          placeholder={f.placeholder}
                          bias={bias}
                          onPick={(picked) => {
                            if ("place" in picked) {
                              mergePlaces({ [picked.place.id]: picked.place });
                              patch({ [f.key]: picked.place.name, [f.idKey]: picked.place.id });
                            } else {
                              patch({ [f.key]: picked.customName, [f.idKey]: null });
                            }
                          }}
                          onClear={() => patch({ [f.key]: "", [f.idKey]: null })}
                        />
                      ) : f.kind === "datetime" ? (
                        <DateTimeField id={id} value={str(value)} onChange={(v) => set(f.key, v)} />
                      ) : (
                        <Input
                          id={id}
                          type={f.kind}
                          value={(value as string) ?? ""}
                          onChange={(e) => set(f.key, e.target.value)}
                          placeholder={f.kind === "text" ? f.placeholder : undefined}
                          maxLength={f.kind === "text" ? 200 : undefined}
                          inputMode={f.key === "partySize" ? "numeric" : undefined}
                        />
                      )}
                    </div>
                  );
                })}
            </div>
          ) : null}

          <Disclosure open={extrasOpen} onToggle={() => setExtrasOpen((o) => !o)} label={extrasOpen ? "Hide confirmation, cost and notes" : "Add confirmation, cost or notes"} />
          {extrasOpen ? (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="res-confirmation">{type === "train" ? "PNR or confirmation number" : "Confirmation number"}</Label>
                <Input id="res-confirmation" value={str(values.confirmation)} onChange={(e) => set("confirmation", e.target.value)} maxLength={200} autoComplete="off" />
              </div>
              <CostFields idPrefix="res" amount={amount} currency={currency} tripCurrency={tripCurrency} onAmount={setAmount} onCurrency={setCurrency} />
              <div className="space-y-1.5">
                <Label htmlFor="res-notes">Notes</Label>
                <Textarea id="res-notes" rows={2} value={str(values.notes)} onChange={(e) => set("notes", e.target.value)} maxLength={2000} />
              </div>
            </div>
          ) : null}

          {canAttach ? (
            <div className="space-y-1.5">
              <p className="text-sm font-medium">Ticket or confirmation</p>
              {blockId ? <Attachments blockId={blockId} editable /> : <PendingAttachments files={pending} onChange={setPending} />}
            </div>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit">Save</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** A stop on a bus, train or boat ride: a place search until something is picked, then the pick with a way to change it. */
function StopPicker({
  id,
  label,
  name,
  address,
  placeholder,
  bias,
  onPick,
  onClear,
}: {
  id: string;
  label: string;
  name: string;
  address: string | null;
  placeholder: string;
  bias: { lat: number; lng: number } | null;
  onPick: (picked: PickedPlace) => void;
  onClear: () => void;
}) {
  if (!name) {
    return (
      <div className="rounded-[14px] border-[1.5px] border-input bg-card">
        <PlaceSearch label={label} onPick={onPick} bias={bias} placeholder={placeholder} />
      </div>
    );
  }
  return (
    <div className="flex min-h-12 items-center gap-2 rounded-[14px] border border-primary/30 bg-primary-soft/60 py-1 pr-1 pl-3">
      <MapPin className="size-[18px] shrink-0 text-primary-strong" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] font-semibold">{name}</p>
        {address ? <p className="truncate text-[13px] text-muted-foreground">{address}</p> : null}
      </div>
      <Button id={id} type="button" variant="ghost" size="icon" className="size-10 shrink-0 text-muted-foreground" aria-label={`Change ${label.toLowerCase()}`} onClick={onClear}>
        <X className="size-[18px]" />
      </Button>
    </div>
  );
}

function Disclosure({ open, onToggle, label }: { open: boolean; onToggle: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      className="-my-1 flex h-11 w-full items-center gap-1.5 rounded-[12px] text-sm font-semibold text-primary-strong outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <ChevronDown className={cn("size-4 transition-transform", !open && "-rotate-90")} />
      {label}
    </button>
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
          className="absolute inset-x-0 top-full z-50 mt-1 max-h-56 overflow-y-auto rounded-[14px] border bg-popover p-1 text-popover-foreground shadow-lg"
        >
          {results.map((a, i) => (
            <li
              key={a.iata}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onClick={() => choose(a)}
              onMouseEnter={() => setActive(i)}
              className={`flex cursor-default items-center gap-2 min-h-11 rounded-[10px] px-2.5 py-1.5 text-sm ${i === active ? "bg-accent text-accent-foreground" : ""}`}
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
