"use client";

import { useEffect, useState } from "react";
import { Banknote, CheckCircle2, ChevronDown, Circle, Clock, ExternalLink, Globe, MapPin, Phone, Star, Trash2, X } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from "@/components/ui/drawer";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/client/http";
import { fmtMoney } from "@/lib/format";
import { fmtVisitAt } from "@/lib/trip/zones";
import { useTimeCtx } from "./zones";
import { hoursWarning, weekdayOf } from "@/lib/trip/hours";
import type { Block, PlaceData, PlaceInfo, Section } from "@/lib/trip/types";
import { Attachments } from "./attachments";
import { NumberPin } from "./blocks";
import { canEditBlock, locate } from "./derived";
import { CostDialog } from "./money";
import { costOf } from "./reservations";
import { RichText } from "./rich-text";
import { useTrip } from "./store";

function useSelectedPlace() {
  const selectedId = useTrip((s) => s.selectedBlockId);
  const block = useTrip((s) => (selectedId ? s.blocks.find((b) => b.id === selectedId && b.type === "place") : undefined));
  const section = useTrip((s) => (block ? s.sections.find((x) => x.id === block.sectionId) : undefined));
  return block && section ? { block, section } : null;
}

/** Place details: a bottom drawer on phones, a floating card over the map on wide screens. */
export function PlaceDetails({ desktop, number }: { desktop: boolean; number: (blockId: string) => number | undefined }) {
  const selected = useSelectedPlace();
  const select = useTrip((s) => s.select);

  if (desktop) {
    if (!selected) return null;
    return (
      <aside
        aria-label="Place details"
        className="absolute bottom-4 left-4 z-10 flex max-h-[calc(100%-2rem)] w-[22rem] flex-col overflow-hidden rounded-2xl border bg-popover text-popover-foreground shadow-xl"
      >
        <Button variant="secondary" size="icon-sm" className="absolute top-2 right-2 z-10 shadow-sm" aria-label="Close" onClick={() => select(null)}>
          <X />
        </Button>
        <div className="overflow-y-auto">
          <Details key={selected.block.id} {...selected} number={number(selected.block.id)} />
        </div>
      </aside>
    );
  }
  return (
    <Drawer open={Boolean(selected)} onOpenChange={(o) => !o && select(null)} showSwipeHandle>
      <DrawerContent>
        <DrawerTitle className="sr-only">Place details</DrawerTitle>
        <DrawerDescription className="sr-only">Opening hours, contact details and your notes for this place.</DrawerDescription>
        <div className="overflow-y-auto pb-[env(safe-area-inset-bottom)]">
          {selected ? <Details key={selected.block.id} {...selected} number={number(selected.block.id)} /> : null}
        </div>
      </DrawerContent>
    </Drawer>
  );
}

function Details({ block, section, number }: { block: Block; section: Section; number?: number }) {
  const tripId = useTrip((s) => s.trip.id);
  const places = useTrip((s) => s.places);
  const shareToken = useTrip((s) => s.shareToken);
  const mergePlaces = useTrip((s) => s.mergePlaces);
  const dispatch = useTrip((s) => s.dispatch);
  const select = useTrip((s) => s.select);
  const editable = useTrip((s) => canEditBlock(s, block));
  const isMember = useTrip((s) => !s.shareToken);
  const canEditTrip = useTrip((s) => s.canEdit);
  const tripCurrency = useTrip((s) => s.trip.currency);
  const [costOpen, setCostOpen] = useState(false);
  const times = useTimeCtx();
  const cost = costOf(block);
  const visited = block.data.visited === true;
  const data = block.data as PlaceData;
  const loc = locate(block, places);
  const details = loc.place?.details ?? null;
  const placeId = data.placeId ?? null;
  const [failed, setFailed] = useState(false);
  const [showHours, setShowHours] = useState(false);

  // Places brought in by an import only have a name and position until someone opens them.
  // The same goes for places added with only the basics: their hours and rating are fetched when someone looks.
  const incomplete = !details || details.partial === true;
  useEffect(() => {
    if (!placeId || !incomplete || !isMember) return;
    let live = true;
    api<{ place: PlaceInfo }>(`/api/places/${encodeURIComponent(placeId)}`)
      .then((r) => {
        if (!live) return;
        if (r.place.details) mergePlaces({ [r.place.id]: r.place });
        // Still incomplete after asking: the allowance is used up. Asking again on every render would loop.
        if (!r.place.details || r.place.details.partial) setFailed(true);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
    // `failed` is not a dependency: it only stops the effect below from running a second time for this place.
  }, [placeId, incomplete, isMember, mergePlaces]);

  const loading = Boolean(placeId && !details && isMember && !failed);

  const patch = (d: Record<string, unknown>, key?: string) =>
    dispatch([{ t: "block.update", id: block.id, patch: { data: d } }], key ? { key: `${block.id}:${key}` } : undefined);

  const photos = details?.photos?.slice(0, 4) ?? [];
  const share = shareToken ? `&share=${encodeURIComponent(shareToken)}` : "";
  const today = section.kind === "day" && section.date ? weekdayOf(section.date) : new Date().getDay();
  // Google lists Monday first; our weekday numbers start on Sunday.
  const todayText = details?.weekdayText?.[(today + 6) % 7];
  const warning = section.kind === "day" ? hoursWarning(details?.periods, section.date, data.startTime, data.endTime) : null;
  const time = fmtVisitAt(section.kind === "day" ? section.date : null, data.startTime, data.endTime, loc.lat !== null && loc.lng !== null ? { lat: loc.lat, lng: loc.lng } : null, times);
  const mapsUrl =
    details?.mapsUrl ?? (loc.lat !== null && loc.lng !== null ? `https://www.google.com/maps/search/?api=1&query=${loc.lat},${loc.lng}` : null);

  return (
    <div>
      {photos.length ? (
        <div className="flex snap-x gap-1 overflow-x-auto">
          {photos.map((p, i) => (
            <figure key={p.ref} className="relative h-40 w-[85%] shrink-0 snap-start first:rounded-tl-none sm:h-44">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={`/api/places/photo?trip=${tripId}&place=${encodeURIComponent(placeId ?? "")}&ref=${encodeURIComponent(p.ref)}&w=640${share}`}
                alt={`${loc.name}, photo ${i + 1}`}
                loading={i === 0 ? "eager" : "lazy"}
                onError={(e) => {
                  // The saved address of a photo can stop working: ask once for a new one.
                  const img = e.currentTarget;
                  if (img.dataset.retried) return;
                  img.dataset.retried = "1";
                  img.src = `${img.src}&fresh=1`;
                }}
                className="size-full bg-muted object-cover"
              />
              {p.attribution ? (
                <figcaption className="absolute right-1 bottom-1 rounded bg-black/55 px-1.5 py-0.5 text-[0.65rem] text-white">Photo: {p.attribution}</figcaption>
              ) : null}
            </figure>
          ))}
        </div>
      ) : null}

      <div className="space-y-3 p-4">
        <div className="flex items-start gap-2.5 pr-8">
          {number ? <NumberPin color={section.color} label={String(number)} className="mt-0.5" /> : null}
          <div className="min-w-0">
            <h2 className="font-heading text-lg leading-tight font-semibold">{loc.name}</h2>
            {details?.rating ? (
              <p className="mt-0.5 flex items-center gap-1 text-sm text-muted-foreground">
                <Star className="size-3.5 fill-amber-400 text-amber-400" />
                <span className="font-medium text-foreground">{details.rating.toFixed(1)}</span>
                {details.ratingCount ? <span>({details.ratingCount.toLocaleString()})</span> : null}
              </p>
            ) : null}
          </div>
        </div>

        {canEditTrip ? (
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              aria-pressed={visited}
              className={cn("h-10 gap-1.5 rounded-full px-3.5", visited && "border-primary/40 bg-primary-soft text-primary-strong hover:bg-primary-soft")}
              onClick={() => patch({ visited: visited ? null : true })}
            >
              {visited ? <CheckCircle2 /> : <Circle />} {visited ? "Visited" : "Mark as visited"}
            </Button>
            <Button variant="outline" className="h-10 gap-1.5 rounded-full px-3.5" onClick={() => setCostOpen(true)}>
              <Banknote /> {cost ? <span className="tabular-nums">{fmtMoney(cost.amount, cost.currency)}</span> : "Add cost"}
            </Button>
          </div>
        ) : visited || cost ? (
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
            {visited ? (
              <span className="inline-flex items-center gap-1">
                <CheckCircle2 className="size-4 text-primary-strong" /> Visited
              </span>
            ) : null}
            {cost ? <span className="font-medium text-foreground tabular-nums">{fmtMoney(cost.amount, cost.currency)}</span> : null}
          </p>
        ) : null}
        {costOpen ? <CostDialog title={loc.name} cost={cost} tripCurrency={tripCurrency} onSave={(c) => patch({ cost: c })} onClose={() => setCostOpen(false)} /> : null}

        {loading ? <Skeleton className="h-16 w-full" /> : null}

        <dl className="space-y-2 text-sm">
          {loc.address ? (
            <div className="flex gap-2.5">
              <dt className="sr-only">Address</dt>
              <MapPin className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <dd className="min-w-0">{loc.address}</dd>
            </div>
          ) : null}
          {details?.weekdayText?.length ? (
            <div className="flex gap-2.5">
              <dt className="sr-only">Opening hours</dt>
              <Clock className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <dd className="min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => setShowHours((v) => !v)}
                  aria-expanded={showHours}
                  className="flex w-full items-start gap-1 rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                >
                  <span className={cn("flex-1", warning && "text-amber-700 dark:text-amber-400")}>
                    {warning?.kind === "closedDay" ? "Closed on the day you're visiting" : warning ? `Closed at ${time}` : (todayText ?? "Opening hours")}
                  </span>
                  <ChevronDown className={cn("mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform", showHours && "rotate-180")} />
                </button>
                {showHours ? (
                  <ul className="mt-1.5 space-y-0.5 text-muted-foreground">
                    {details.weekdayText.map((line, i) => (
                      <li key={line} className={cn(i === (today + 6) % 7 && "font-medium text-foreground")}>
                        {line}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </dd>
            </div>
          ) : null}
          {details?.website ? (
            <div className="flex gap-2.5">
              <dt className="sr-only">Website</dt>
              <Globe className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <dd className="min-w-0 truncate">
                <a href={details.website} target="_blank" rel="noopener noreferrer nofollow" className="text-primary underline underline-offset-2">
                  {details.website.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")}
                </a>
              </dd>
            </div>
          ) : null}
          {details?.phone ? (
            <div className="flex gap-2.5">
              <dt className="sr-only">Phone</dt>
              <Phone className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <dd>
                <a href={`tel:${details.phone.replace(/[^+\d]/g, "")}`} className="text-primary underline underline-offset-2">
                  {details.phone}
                </a>
              </dd>
            </div>
          ) : null}
        </dl>

        <div className="rounded-xl border bg-background p-3">
          <p className="mb-1 text-xs font-medium text-muted-foreground">
            Your notes{time ? ` · ${time}` : ""}
          </p>
          <RichText doc={data.note} editable={editable} placeholder="Add a note" onChange={(doc) => patch({ note: doc }, "note")} />
          {!editable && !data.note ? <p className="text-sm text-muted-foreground">No notes yet.</p> : null}
        </div>

        <Attachments blockId={block.id} editable={editable} />

        <div className="flex flex-wrap items-center gap-2 pt-1">
          {mapsUrl ? (
            <Button variant="outline" nativeButton={false} render={<a href={mapsUrl} target="_blank" rel="noopener noreferrer" />}>
              <ExternalLink /> Open in Google Maps
            </Button>
          ) : null}
          {editable ? (
            <Button
              variant="ghost"
              className="ml-auto text-destructive hover:text-destructive"
              onClick={() => {
                dispatch([{ t: "block.delete", id: block.id }]);
                select(null);
              }}
            >
              <Trash2 /> Remove
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
