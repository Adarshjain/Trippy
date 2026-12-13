"use client";

import { createContext, memo, useContext, useState } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  AlertTriangle,
  ArrowRightLeft,
  Banknote,
  Bike,
  Car,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  CornerUpRight,
  Footprints,
  GripVertical,
  ListChecks,
  MapPin,
  MoreVertical,
  Pencil,
  Plus,
  StickyNote,
  TrainFront,
  Trash2,
  X,
} from "lucide-react";
import { cn } from "cn";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { TimeField } from "@/components/ui/time-field";
import { fmtDay, fmtMoney } from "@/lib/format";
import { fmtVisitAt } from "@/lib/trip/zones";
import { formatDistance, formatDuration } from "@/lib/geo";
import { hoursWarning, weekdayOf } from "@/lib/trip/hours";
import { blocksOf, positionAtEnd, sortedSections } from "@/lib/trip/ops";
import { TRAVEL_MODES, type Block, type ChecklistData, type ChecklistItem, type HeadingData, type NoteData, type PlaceData, type ReservationType, type RichDoc, type Section, type TravelMode } from "@/lib/trip/types";
import { Attachments } from "./attachments";
import { canEditBlock, locate, useRoutes, type Leg } from "./derived";
import { CostDialog } from "./money";
import { ReservationDialog } from "./reservation-dialog";
import { costOf, RESERVATION_META, summarize, type DayBooking } from "./reservations";
import { useTimeCtx } from "./zones";
import { RichText } from "./rich-text";
import { newId, useTrip, useTripStore } from "./store";

export const sectionLabel = (s: Section) => (s.kind === "day" && s.date ? `${fmtDay(s.date)}${s.title ? ` · ${s.title}` : ""}` : s.title || "Untitled list");

const MODE_ICON: Record<TravelMode, typeof Car> = { drive: Car, walk: Footprints, bicycle: Bike, transit: TrainFront };

/** While items are being picked for a bulk action: which ones are ticked. null when not picking. */
export const SelectionContext = createContext<{ ids: ReadonlySet<string>; toggle: (id: string) => void } | null>(null);

/**
 * The trip between two stops: how long, how far, and a link to the turn-by-turn directions.
 * With `onMode`, the icon opens a menu to say how this one hop is travelled.
 */
export function LegChip({
  leg,
  mode,
  href,
  label,
  onMode,
}: {
  leg: Leg;
  mode: TravelMode;
  href?: string | null;
  label?: string;
  onMode?: (mode: TravelMode) => void;
}) {
  const Icon = MODE_ICON[mode];
  return (
    <div className="flex h-[26px] items-center gap-2 pl-[27px] text-[12.5px] text-muted-foreground" aria-label={label ?? "Travel from the previous stop"}>
      <span className="h-[22px] border-l-2 border-dotted border-l-(--dotted)" />
      {onMode ? (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <button
                type="button"
                aria-label={`${TRAVEL_MODES.find((m) => m.value === mode)?.label ?? "Travel"} for this hop. Change`}
                className="relative -mx-1 flex h-6 shrink-0 items-center gap-0.5 rounded-full bg-secondary px-1.5 text-foreground outline-none before:absolute before:-inset-x-1 before:-inset-y-2.5 hover:bg-primary-soft focus-visible:ring-2 focus-visible:ring-ring/50"
              />
            }
          >
            <Icon className="size-3.5" />
            <ChevronDown className="size-3 text-muted-foreground" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-48">
            <DropdownMenuGroup>
              <DropdownMenuLabel>This hop</DropdownMenuLabel>
              <DropdownMenuRadioGroup value={mode} onValueChange={(v) => onMode(v as TravelMode)}>
                {TRAVEL_MODES.map((m) => {
                  const ModeIcon = MODE_ICON[m.value];
                  return (
                    <DropdownMenuRadioItem key={m.value} value={m.value}>
                      <ModeIcon /> {m.label}
                    </DropdownMenuRadioItem>
                  );
                })}
              </DropdownMenuRadioGroup>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        <Icon className="size-3.5" />
      )}
      <span className="min-w-0 truncate">
        {label ? `${label} · ` : ""}
        {formatDuration(leg.durationSeconds)} · {formatDistance(leg.distanceMeters)}
      </span>
      {href ? (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="relative inline-flex shrink-0 items-center gap-1 rounded-sm font-semibold text-primary-strong outline-none before:absolute before:-inset-x-2 before:-inset-y-2.5 hover:underline focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <CornerUpRight className="size-3.5" /> Directions
        </a>
      ) : null}
    </div>
  );
}

export function NumberPin({ color, label, selected, className }: { color: string; label: string; selected?: boolean; className?: string }) {
  return (
    <span
      className={cn(
        "grid size-7 shrink-0 place-items-center rounded-full text-[13px] leading-none font-bold text-white tabular-nums",
        selected && "outline-2 outline-offset-2 outline-foreground",
        className,
      )}
      style={{ backgroundColor: color }}
    >
      {label}
    </span>
  );
}

interface CardProps {
  block: Block;
  section: Section;
  number?: number;
}

/** One itinerary item, draggable by its handle. */
export const BlockCard = memo(function BlockCard({ block, section, number }: CardProps) {
  const store = useTripStore();
  const dispatch = useTrip((s) => s.dispatch);
  const editable = useTrip((s) => canEditBlock(s, block));
  const canEditTrip = useTrip((s) => s.canEdit);
  const selected = useTrip((s) => s.selectedBlockId === block.id);
  const route = useRoutes()[section.id];
  const leg = route?.legTo[block.id];
  const tripCurrency = useTrip((s) => s.trip.currency);
  const [noteOpen, setNoteOpen] = useState(false);
  const [costOpen, setCostOpen] = useState(false);
  const cost = costOf(block);
  const visited = block.data.visited === true;
  const isPlace = block.type === "place";
  const selection = useContext(SelectionContext);
  const ticked = selection?.ids.has(block.id) ?? false;
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: block.id,
    data: { sectionId: section.id },
    disabled: !canEditTrip || Boolean(selection),
  });

  const moveTo = (target: Section) => {
    const s = store.getState();
    dispatch([{ t: "block.update", id: block.id, patch: { sectionId: target.id, position: positionAtEnd(blocksOf(s.blocks, target.id)) } }]);
  };
  const remove = () => dispatch([{ t: "block.delete", id: block.id }]);
  const patch = (data: Record<string, unknown>, key?: string) =>
    dispatch([{ t: "block.update", id: block.id, patch: { data } }], key ? { key: `${block.id}:${key}` } : undefined);

  const menu = editable ? (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" className="size-[30px] text-muted-foreground" aria-label="Item options" />}>
        <MoreVertical />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        {isPlace && !block.data.note && !noteOpen ? (
          <DropdownMenuItem onClick={() => setNoteOpen(true)}>
            <StickyNote /> Add a note
          </DropdownMenuItem>
        ) : null}
        {isPlace && canEditTrip ? (
          <>
            <DropdownMenuItem onClick={() => setCostOpen(true)}>
              <Banknote /> {cost ? "Change cost" : "Add cost"}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => patch({ visited: visited ? null : true })}>
              <CheckCircle2 /> {visited ? "Mark as not visited" : "Mark as visited"}
            </DropdownMenuItem>
          </>
        ) : null}
        {canEditTrip ? (
          <>
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <ArrowRightLeft /> Move to
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="max-h-72 w-56 overflow-y-auto">
                {sortedSections(store.getState().sections)
                  .filter((s) => s.id !== section.id)
                  .map((s) => (
                    <DropdownMenuItem key={s.id} onClick={() => moveTo(s)}>
                      <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: s.color }} />
                      <span className="truncate">{sectionLabel(s)}</span>
                    </DropdownMenuItem>
                  ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            <DropdownMenuSeparator />
          </>
        ) : null}
        <DropdownMenuItem variant="destructive" onClick={remove}>
          <Trash2 /> Remove
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  ) : null;

  const handle = canEditTrip ? (
    <button
      ref={setActivatorNodeRef}
      type="button"
      aria-label="Drag to reorder"
      className="grid size-[30px] shrink-0 cursor-grab touch-none place-items-center rounded-full text-muted-foreground/70 outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 active:cursor-grabbing"
      {...attributes}
      {...listeners}
    >
      <GripVertical className="size-4" />
    </button>
  ) : null;

  // Beside a place the two controls stack, so the name keeps its width next to the photo.
  const controls = selection ? (
    <span
      role="checkbox"
      aria-checked={ticked}
      aria-label="Select this item"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === " " || e.key === "Enter") {
          e.preventDefault();
          selection.toggle(block.id);
        }
      }}
      className="mx-1.5 grid size-10 shrink-0 place-items-center rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <span className={cn("grid size-6 place-items-center rounded-full border-2", ticked ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground/50 bg-card")}>
        {ticked ? <Check className="size-4" strokeWidth={3} /> : null}
      </span>
    </span>
  ) : handle || menu ? (
    <div className={cn("flex shrink-0", isPlace ? "flex-col items-center" : "items-start")}>{handle}{menu}</div>
  ) : null;
  const shared = { block, section, editable, patch, controls };
  const suggested = block.data.suggested === true;

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn("scroll-mt-20", !leg && "border-t border-border/70 first:border-t-0", isDragging && "opacity-40", selection && "cursor-pointer")}
      data-block={block.id}
      // While picking, a tap anywhere on the row ticks it instead of opening or editing it.
      onClickCapture={
        selection
          ? (e) => {
              e.preventDefault();
              e.stopPropagation();
              selection.toggle(block.id);
            }
          : undefined
      }
    >
      {leg ? (
        <LegChip
          leg={leg}
          mode={route?.modeTo[block.id] ?? section.travelMode}
          href={route?.linkTo[block.id]}
          label={route?.start && route.firstStopId === block.id ? `From ${route.start.name}` : undefined}
          onMode={canEditTrip && !selection ? (m) => patch({ arriveBy: m === section.travelMode ? null : m }) : undefined}
        />
      ) : null}
      <div className={cn("text-card-foreground transition-colors", ticked ? "bg-primary-soft/60" : selected ? "bg-primary-soft/45" : suggested && "bg-sun-soft/45")}>
        {isPlace ? (
          <PlaceBlock {...shared} number={number ?? 0} selected={selected} noteOpen={noteOpen} />
        ) : block.type === "note" ? (
          <NoteBlock {...shared} />
        ) : block.type === "checklist" ? (
          <ChecklistBlock {...shared} />
        ) : block.type === "heading" ? (
          <HeadingBlock {...shared} />
        ) : (
          <ReservationBlock {...shared} />
        )}
      </div>
      {costOpen ? (
        <CostDialog title={locate(block, store.getState().places).name} cost={cost} tripCurrency={tripCurrency} onSave={(c) => patch({ cost: c })} onClose={() => setCostOpen(false)} />
      ) : null}
    </li>
  );
});

interface InnerProps {
  block: Block;
  section: Section;
  editable: boolean;
  patch: (data: Record<string, unknown>, key?: string) => void;
  controls: React.ReactNode;
}

function SuggestedRow({ block, patch }: Pick<InnerProps, "block" | "patch">) {
  const canEditTrip = useTrip((s) => s.canEdit);
  const author = useTrip((s) => s.members.find((m) => m.userId === block.createdBy)?.name);
  const dispatch = useTrip((s) => s.dispatch);
  if (block.data.suggested !== true) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 px-3.5 pt-2.5">
      <Badge variant="secondary" className="bg-sun-soft text-foreground">Suggestion{author ? ` from ${author}` : ""}</Badge>
      {canEditTrip ? (
        <>
          <Button size="xs" variant="outline" onClick={() => patch({ suggested: null })}>
            <Check /> Accept
          </Button>
          <Button size="xs" variant="ghost" onClick={() => dispatch([{ t: "block.delete", id: block.id }])}>
            <X /> Decline
          </Button>
        </>
      ) : null}
    </div>
  );
}

/** The small photo at the end of a place row. Falls back to a pin tile when the place has no photo or it won't load. */
function PlaceThumb({ src, onSelect }: { src: string | null; onSelect: () => void }) {
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-hidden="true"
      onClick={onSelect}
      className={cn(
        "grid size-13 shrink-0 place-items-center overflow-hidden rounded-xl bg-primary-soft text-primary-strong",
        src && failed !== src && "h-[72px] w-24 group-data-[compact]/plan:size-13",
      )}
    >
      {src && failed !== src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          onError={(e) => {
            // The saved address of a photo can stop working: ask once for a new one before giving up.
            const img = e.currentTarget;
            if (img.dataset.retried) return setFailed(src);
            img.dataset.retried = "1";
            img.src = `${src}&fresh=1`;
          }}
          className="size-full object-cover"
        />
      ) : (
        <MapPin className="size-5" />
      )}
    </button>
  );
}

function PlaceBlock({
  block,
  section,
  editable,
  patch,
  controls,
  number,
  selected,
  noteOpen,
}: InnerProps & { number: number; selected: boolean; noteOpen: boolean }) {
  const places = useTrip((s) => s.places);
  const select = useTrip((s) => s.select);
  const tripId = useTrip((s) => s.trip.id);
  const shareToken = useTrip((s) => s.shareToken);
  const data = block.data as PlaceData;
  const loc = locate(block, places);
  const warning = section.kind === "day" ? hoursWarning(loc.place?.details?.periods, section.date, data.startTime, data.endTime) : null;
  const times = useTimeCtx();
  const time = fmtVisitAt(section.kind === "day" ? section.date : null, data.startTime, data.endTime, loc.lat !== null && loc.lng !== null ? { lat: loc.lat, lng: loc.lng } : null, times);
  const cost = costOf(block);
  const visited = data.visited === true;
  // Google lists Monday first; our weekday numbers start on Sunday.
  const hoursLine = section.kind === "day" && section.date ? loc.place?.details?.weekdayText?.[(weekdayOf(section.date) + 6) % 7] : undefined;
  const hours = hoursLine ? hoursLine.slice(hoursLine.indexOf(":") + 1).trim() : "";
  const ref = loc.place?.details?.photos?.[0]?.ref;
  const photo =
    ref && data.placeId
      ? `/api/places/photo?${new URLSearchParams({ trip: tripId, place: data.placeId, ref, w: "320", ...(shareToken ? { share: shareToken } : {}) })}`
      : null;

  return (
    <>
      <SuggestedRow block={block} patch={patch} />
      <div className={cn("flex min-h-[68px] items-center gap-3 py-2 pl-3.5", controls ? "pr-1" : "pr-2")}>
        <NumberPin color={section.color} label={String(number)} selected={selected} />
        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={() => select(block.id)}
            className={cn(
              "flex w-full items-center gap-1.5 rounded-sm text-left text-base leading-[22px] font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
              visited && "text-muted-foreground",
            )}
          >
            {visited ? <CheckCircle2 className="size-4 shrink-0 text-primary-strong" aria-label="Visited" /> : null}
            <span className="truncate">{loc.name}</span>
          </button>
          <div className="flex min-w-0 items-center gap-1.5 text-[13px] leading-5 text-muted-foreground">
            {editable ? (
              <TimePopover start={data.startTime ?? null} end={data.endTime ?? null} onChange={(s, e) => patch({ startTime: s, endTime: e })}>
                <Clock /> {time || "Add time"}
              </TimePopover>
            ) : time ? (
              <span className="inline-flex shrink-0 items-center gap-1 font-medium text-foreground">
                <Clock className="size-3" /> {time}
              </span>
            ) : null}
            {warning ? (
              <span className="inline-flex shrink-0 items-center gap-1 font-medium text-coral-strong">
                <AlertTriangle className="size-3" />
                {warning.kind === "closedDay" ? "Closed this day" : "Closed then"}
              </span>
            ) : null}
            {cost ? <span className="shrink-0 rounded-full bg-secondary px-1.5 font-semibold text-foreground tabular-nums">{fmtMoney(cost.amount, cost.currency)}</span> : null}
            {loc.address ? <span className="truncate">{loc.address}</span> : loc.lat === null ? <span className="truncate">Not on the map</span> : null}
          </div>
          {hours ? (
            <p className="truncate text-[13px] leading-5 text-muted-foreground group-data-[compact]/plan:hidden">
              {/^(closed|open 24 hours)$/i.test(hours) ? hours : `Open ${hours}`}
            </p>
          ) : null}
          {data.note || (editable && noteOpen) ? (
            <RichText
              doc={data.note}
              editable={editable}
              placeholder="Add a note"
              onChange={(doc: RichDoc | null) => patch({ note: doc }, "note")}
              className="mt-0.5 text-[13px] text-muted-foreground"
            />
          ) : null}
        </div>
        <PlaceThumb src={photo} onSelect={() => select(block.id)} />
        {controls}
      </div>
    </>
  );
}

function TimePopover({
  start,
  end,
  onChange,
  children,
}: {
  start: string | null;
  end: string | null;
  onChange: (start: string | null, end: string | null) => void;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [s, setS] = useState(start ?? "");
  const [e, setE] = useState(end ?? "");
  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        if (o) {
          setS(start ?? "");
          setE(end ?? "");
        }
        setOpen(o);
      }}
    >
      <PopoverTrigger
        render={<Button variant="ghost" size="xs" className={cn("-ml-1.5 h-5 shrink-0 px-1.5 text-[13px] font-normal text-muted-foreground", start && "font-medium text-foreground")} />}
      >
        {children}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 space-y-3">
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <Label htmlFor="time-start">Starts</Label>
            <TimeField id="time-start" value={s} onChange={setS} className="h-9" aria-label="Start time" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="time-end">Ends</Label>
            <TimeField id="time-end" value={e} onChange={setE} className="h-9" disabled={!s} aria-label="End time" />
          </div>
        </div>
        <div className="flex justify-between gap-2">
          <Button
            variant="ghost"
            size="sm"
            disabled={!start}
            onClick={() => {
              onChange(null, null);
              setOpen(false);
            }}
          >
            Clear
          </Button>
          <Button
            size="sm"
            onClick={() => {
              onChange(s || null, s && e ? e : null);
              setOpen(false);
            }}
          >
            Save
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function NoteBlock({ block, editable, patch, controls }: InnerProps) {
  const data = block.data as NoteData;
  return (
    <>
      <SuggestedRow block={block} patch={patch} />
      <div className={cn("flex items-start gap-3 py-2.5 pl-3.5", controls ? "pr-1" : "pr-3.5")}>
        <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-sun-soft">
          <StickyNote className="size-4" />
        </span>
        <div className="min-w-0 flex-1 pt-0.5">
          <RichText doc={data.doc} editable={editable} placeholder="Write a note" onChange={(doc) => patch({ doc }, "doc")} />
        </div>
        {controls}
      </div>
    </>
  );
}

/** A bold line that splits a long day or list into parts: "Morning", "Old town". */
function HeadingBlock({ block, editable, patch, controls }: InnerProps) {
  const data = block.data as HeadingData;
  return (
    <div className={cn("flex items-center gap-2 bg-secondary/50 py-1 pl-3.5", controls ? "pr-1" : "pr-3.5")}>
      <input
        id={`heading-${block.id}`}
        value={data.text ?? ""}
        onChange={(e) => patch({ text: e.target.value }, "text")}
        readOnly={!editable}
        placeholder="Subheading"
        aria-label="Subheading"
        maxLength={200}
        className="h-10 min-w-0 flex-1 truncate rounded-md bg-transparent font-heading text-[17px] font-bold tracking-tight outline-none placeholder:text-muted-foreground/70 focus-visible:ring-3 focus-visible:ring-ring/40"
      />
      {controls}
    </div>
  );
}

function ChecklistBlock({ block, editable, patch, controls }: InnerProps) {
  const data = block.data as ChecklistData;
  const items = data.items ?? [];
  const setItems = (next: ChecklistItem[], key?: string) => patch({ items: next }, key);
  const done = items.filter((i) => i.done).length;

  const focusItem = (id: string) => requestAnimationFrame(() => document.getElementById(`chk-${id}`)?.focus());
  const addAfter = (index: number) => {
    const item = { id: newId(), text: "", done: false };
    setItems([...items.slice(0, index + 1), item, ...items.slice(index + 1)]);
    focusItem(item.id);
  };
  const itemText = "col-start-1 row-start-1 min-w-0 py-[9px] text-base leading-[22px] break-words whitespace-pre-wrap";

  return (
    <div className="pt-2 pb-1.5">
      <div className={cn("flex items-center gap-3 pl-3.5", controls ? "pr-1" : "pr-3.5")}>
        <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-secondary">
          <ListChecks className="size-4" />
        </span>
        <input
          value={data.title ?? ""}
          onChange={(e) => patch({ title: e.target.value }, "title")}
          readOnly={!editable}
          placeholder="Checklist"
          aria-label="Checklist title"
          maxLength={200}
          className="h-10 min-w-0 flex-1 truncate rounded-md bg-transparent text-base font-semibold outline-none placeholder:text-muted-foreground/70 focus-visible:ring-3 focus-visible:ring-ring/40"
        />
        {items.length ? (
          <span
            className={cn(
              "shrink-0 rounded-full px-2 py-0.5 text-[12.5px] font-bold tabular-nums",
              done === items.length ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground",
            )}
            aria-label={`${done} of ${items.length} done`}
          >
            {done}/{items.length}
          </span>
        ) : null}
        {controls}
      </div>
      {/* Items use the card's full width, and long ones wrap instead of being cut off. */}
      <ul className="pr-1 pl-1.5">
        {items.map((item, i) => (
          <li key={item.id} className="flex items-start">
            <label className="grid size-10 shrink-0 place-items-center">
              <Checkbox
                checked={item.done}
                disabled={!editable}
                aria-label={item.text || "Checklist item"}
                onCheckedChange={(v) => setItems(items.map((x) => (x.id === item.id ? { ...x, done: Boolean(v) } : x)))}
                className="size-[22px] rounded-md [&_svg]:size-4"
              />
            </label>
            {editable ? (
              <div className="grid min-w-0 flex-1">
                {/* An invisible copy of the text gives the box its height, so it grows as you type. */}
                <span aria-hidden="true" className={cn(itemText, "invisible")}>
                  {item.text || "To do"}{" "}
                </span>
                <textarea
                  id={`chk-${item.id}`}
                  value={item.text}
                  rows={1}
                  placeholder="To do"
                  aria-label="Checklist item text"
                  maxLength={500}
                  enterKeyHint="next"
                  onChange={(e) => setItems(items.map((x) => (x.id === item.id ? { ...x, text: e.target.value.replace(/\n/g, " ") } : x)), `item:${item.id}`)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addAfter(i);
                    } else if (e.key === "Backspace" && !item.text) {
                      e.preventDefault();
                      setItems(items.filter((x) => x.id !== item.id));
                      if (items[i - 1]) focusItem(items[i - 1].id);
                    }
                  }}
                  className={cn(
                    itemText,
                    "resize-none overflow-hidden rounded-md bg-transparent outline-none placeholder:text-muted-foreground/70 focus-visible:ring-3 focus-visible:ring-ring/40",
                    item.done && "text-muted-foreground line-through",
                  )}
                />
              </div>
            ) : (
              <p className={cn(itemText, "flex-1", item.done && "text-muted-foreground line-through")}>{item.text}</p>
            )}
            {editable ? (
              <Button
                variant="ghost"
                size="icon"
                className="size-10 shrink-0 text-muted-foreground/70"
                aria-label="Remove item"
                onClick={() => setItems(items.filter((x) => x.id !== item.id))}
              >
                <X className="size-4" />
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      {editable ? (
        <button
          type="button"
          onClick={() => addAfter(items.length - 1)}
          className="ml-1.5 flex h-10 items-center rounded-full pr-4 text-[15px] font-semibold text-primary-strong outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <span className="grid size-10 place-items-center">
            <Plus className="size-[18px]" />
          </span>
          Add item
        </button>
      ) : null}
    </div>
  );
}

function ReservationBlock({ block, editable, patch, controls }: InnerProps) {
  const [editing, setEditing] = useState(false);
  const type = block.type as ReservationType;
  const meta = RESERVATION_META[type];
  const times = useTimeCtx();
  const places = useTrip((st) => st.places);
  const s = summarize(block, { ctx: times, places });
  return (
    <div className={cn("flex items-start gap-3 py-2.5 pl-3.5", controls ? "pr-1" : "pr-3.5")}>
      <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary-strong">
        <meta.icon className="size-4" />
      </span>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-start gap-1">
          <p className="min-w-0 flex-1 pt-0.5 text-base leading-snug font-semibold">{s.title}</p>
          {editable ? (
            <Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label={`Edit ${meta.label.toLowerCase()}`} onClick={() => setEditing(true)}>
              <Pencil />
            </Button>
          ) : null}
        </div>
        {s.lines.map((line) => (
          <p key={line} className="text-sm text-muted-foreground">
            {line}
          </p>
        ))}
        {s.confirmation ? (
          <p className="text-sm">
            <span className="text-muted-foreground">Confirmation </span>
            <span className="font-mono select-all">{s.confirmation}</span>
          </p>
        ) : null}
        {s.notes ? <p className="text-sm whitespace-pre-wrap">{s.notes}</p> : null}
        <Attachments blockId={block.id} editable={editable} />
      </div>
      {controls}
      {editing ? <ReservationDialog type={type} initial={block.data} blockId={block.id} open onOpenChange={setEditing} onSave={(data) => patch(data)} /> : null}
    </div>
  );
}

/** The bookings that happen on a day, listed at the top of its card. Tap one for its details and files. */
export function DayBookings({ bookings }: { bookings: DayBooking[] }) {
  const [openKey, setOpenKey] = useState<string | null>(null);
  return (
    <ul aria-label="Bookings on this day" className="overflow-hidden rounded-t-[17px] border-b border-border/70 bg-secondary/45">
      {bookings.map((b) => (
        <DayBookingRow key={b.key} booking={b} open={openKey === b.key} onToggle={() => setOpenKey((k) => (k === b.key ? null : b.key))} />
      ))}
    </ul>
  );
}

function DayBookingRow({ booking, open, onToggle }: { booking: DayBooking; open: boolean; onToggle: () => void }) {
  const { block } = booking;
  const editable = useTrip((s) => canEditBlock(s, block));
  const dispatch = useTrip((s) => s.dispatch);
  const [editing, setEditing] = useState(false);
  const type = block.type as ReservationType;
  const meta = RESERVATION_META[type];
  const times = useTimeCtx();
  const places = useTrip((st) => st.places);
  const s = summarize(block, { ctx: times, places });
  // A time somewhere else comes as "there · here"; the viewer's own time goes on a second line.
  const [there, here] = booking.tag.split(" · ");
  return (
    <li className="border-t border-border/60 first:border-t-0">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex min-h-12 w-full items-center gap-3 py-2 pr-2.5 pl-3.5 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
      >
        <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary-strong">
          <meta.icon className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">{booking.title}</span>
            <span className="shrink-0 text-[13px] font-medium text-muted-foreground">{there}</span>
          </span>
          {here ? <span className="block truncate text-right text-xs text-muted-foreground">{here}</span> : null}
        </span>
        <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>
      {open ? (
        <div className="space-y-1.5 pr-3.5 pb-3 pl-[54px]">
          {s.title !== booking.title ? <p className="text-sm font-medium">{s.title}</p> : null}
          {s.lines.map((line) => (
            <p key={line} className="text-sm text-muted-foreground">
              {line}
            </p>
          ))}
          {s.confirmation ? (
            <p className="text-sm">
              <span className="text-muted-foreground">Confirmation </span>
              <span className="font-mono select-all">{s.confirmation}</span>
            </p>
          ) : null}
          {s.notes ? <p className="text-sm whitespace-pre-wrap">{s.notes}</p> : null}
          <Attachments blockId={block.id} editable={editable} />
          {editable ? (
            <Button variant="ghost" className="-ml-3 h-10 gap-1.5 px-3 text-sm font-semibold text-primary-strong" onClick={() => setEditing(true)}>
              <Pencil className="size-4" /> Edit {meta.label.toLowerCase()}
            </Button>
          ) : null}
        </div>
      ) : null}
      {editing ? (
        <ReservationDialog
          type={type}
          initial={block.data}
          blockId={block.id}
          open
          onOpenChange={setEditing}
          onSave={(data) => dispatch([{ t: "block.update", id: block.id, patch: { data } }])}
        />
      ) : null}
    </li>
  );
}
