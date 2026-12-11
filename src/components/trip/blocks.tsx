"use client";

import { memo, useState } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  AlertTriangle,
  ArrowRightLeft,
  Bike,
  Car,
  Check,
  Clock,
  Footprints,
  GripVertical,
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
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { fmtDay, fmtTimeRange } from "@/lib/format";
import { formatDistance, formatDuration } from "@/lib/geo";
import { hoursWarning } from "@/lib/trip/hours";
import { blocksOf, positionAtEnd, sortedSections } from "@/lib/trip/ops";
import type { Block, ChecklistData, ChecklistItem, NoteData, PlaceData, ReservationType, RichDoc, Section, TravelMode } from "@/lib/trip/types";
import { Attachments } from "./attachments";
import { canEditBlock, locate, useRoutes, type Leg } from "./derived";
import { ReservationDialog } from "./reservation-dialog";
import { RESERVATION_META, summarize } from "./reservations";
import { RichText } from "./rich-text";
import { newId, useTrip, useTripStore } from "./store";

export const sectionLabel = (s: Section) => (s.kind === "day" && s.date ? `${fmtDay(s.date)}${s.title ? ` · ${s.title}` : ""}` : s.title || "Untitled list");

const MODE_ICON: Record<TravelMode, typeof Car> = { drive: Car, walk: Footprints, bicycle: Bike, transit: TrainFront };

function LegChip({ leg, mode }: { leg: Leg; mode: TravelMode }) {
  const Icon = MODE_ICON[mode];
  return (
    <div className="flex items-center gap-2 py-1 pl-4 text-xs text-muted-foreground" aria-label="Travel from the previous stop">
      <span className="h-4 border-l border-dashed border-muted-foreground/50" />
      <Icon className="size-3.5" />
      <span>
        {formatDuration(leg.durationSeconds)} · {formatDistance(leg.distanceMeters)}
      </span>
    </div>
  );
}

export function NumberPin({ color, label, selected, className }: { color: string; label: string; selected?: boolean; className?: string }) {
  return (
    <span
      className={cn(
        "grid size-6 shrink-0 place-items-center rounded-full text-[0.7rem] font-semibold text-white tabular-nums ring-2 ring-background",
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
  const leg = useRoutes()[section.id]?.legTo[block.id];
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: block.id,
    data: { sectionId: section.id },
    disabled: !canEditTrip,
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
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label="Item options" />}>
        <MoreVertical />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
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
      className="grid size-7 shrink-0 cursor-grab touch-none place-items-center rounded-md text-muted-foreground/70 outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 active:cursor-grabbing"
      {...attributes}
      {...listeners}
    >
      <GripVertical className="size-4" />
    </button>
  ) : null;

  const shared = { block, section, editable, patch, controls: <div className="flex shrink-0 items-start">{handle}{menu}</div> };

  return (
    <li ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }} className={cn(isDragging && "opacity-40")} data-block={block.id}>
      {leg ? <LegChip leg={leg} mode={section.travelMode} /> : null}
      <div
        className={cn(
          "rounded-xl border bg-card p-3 text-card-foreground transition-shadow",
          selected && "border-foreground/40 shadow-sm",
          block.data.suggested === true && "border-dashed",
        )}
      >
        {block.type === "place" ? (
          <PlaceBlock {...shared} number={number ?? 0} selected={selected} />
        ) : block.type === "note" ? (
          <NoteBlock {...shared} />
        ) : block.type === "checklist" ? (
          <ChecklistBlock {...shared} />
        ) : (
          <ReservationBlock {...shared} />
        )}
      </div>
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
    <div className="mb-2 flex flex-wrap items-center gap-2">
      <Badge variant="secondary">Suggestion{author ? ` from ${author}` : ""}</Badge>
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

function PlaceBlock({ block, section, editable, patch, controls, number, selected }: InnerProps & { number: number; selected: boolean }) {
  const places = useTrip((s) => s.places);
  const select = useTrip((s) => s.select);
  const data = block.data as PlaceData;
  const loc = locate(block, places);
  const warning = section.kind === "day" ? hoursWarning(loc.place?.details?.periods, section.date, data.startTime, data.endTime) : null;
  const time = fmtTimeRange(data.startTime, data.endTime);

  return (
    <>
      <SuggestedRow block={block} patch={patch} />
      <div className="flex items-start gap-2.5">
        <NumberPin color={section.color} label={String(number)} selected={selected} className="mt-0.5" />
        <div className="min-w-0 flex-1 space-y-1">
          <button
            type="button"
            onClick={() => select(block.id)}
            className="block w-full rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <span className="block font-medium leading-snug">{loc.name}</span>
            {loc.address ? <span className="block truncate text-xs text-muted-foreground">{loc.address}</span> : null}
          </button>
          <div className="flex flex-wrap items-center gap-1.5">
            {editable ? (
              <TimePopover start={data.startTime ?? null} end={data.endTime ?? null} onChange={(s, e) => patch({ startTime: s, endTime: e })}>
                <Clock /> {time || "Add time"}
              </TimePopover>
            ) : time ? (
              <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                <Clock className="size-3" /> {time}
              </span>
            ) : null}
            {warning ? (
              <Badge variant="outline" className="gap-1 border-amber-500/50 text-amber-700 dark:text-amber-400">
                <AlertTriangle className="size-3" />
                {warning.kind === "closedDay" ? "Closed on this day" : "Closed at this time"}
              </Badge>
            ) : null}
            {loc.lat === null ? <span className="text-xs text-muted-foreground">Not on map</span> : null}
          </div>
          <RichText
            doc={data.note}
            editable={editable}
            placeholder="Add a note"
            onChange={(doc: RichDoc | null) => patch({ note: doc }, "note")}
          />
        </div>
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
      <PopoverTrigger render={<Button variant="ghost" size="xs" className={cn("-ml-1.5 text-muted-foreground", start && "text-foreground")} />}>
        {children}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 space-y-3">
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <Label htmlFor="time-start">Starts</Label>
            <Input id="time-start" type="time" value={s} onChange={(ev) => setS(ev.target.value)} className="h-9" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="time-end">Ends</Label>
            <Input id="time-end" type="time" value={e} onChange={(ev) => setE(ev.target.value)} className="h-9" disabled={!s} />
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
      <div className="flex items-start gap-2.5">
        <StickyNote className="mt-1 size-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <RichText doc={data.doc} editable={editable} placeholder="Write a note" onChange={(doc) => patch({ doc }, "doc")} />
        </div>
        {controls}
      </div>
    </>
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

  return (
    <div className="flex items-start gap-2.5">
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex items-center gap-2">
          <Input
            value={data.title ?? ""}
            onChange={(e) => patch({ title: e.target.value }, "title")}
            readOnly={!editable}
            placeholder="Checklist"
            aria-label="Checklist title"
            maxLength={200}
            className="h-7 border-transparent bg-transparent px-1 font-medium shadow-none focus-visible:border-input dark:bg-transparent"
          />
          {items.length ? (
            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
              {done}/{items.length}
            </span>
          ) : null}
        </div>
        <ul className="space-y-0.5">
          {items.map((item, i) => (
            <li key={item.id} className="flex items-center gap-2">
              <Checkbox
                checked={item.done}
                disabled={!editable}
                aria-label={item.text || "Checklist item"}
                onCheckedChange={(v) => setItems(items.map((x) => (x.id === item.id ? { ...x, done: Boolean(v) } : x)))}
              />
              <Input
                id={`chk-${item.id}`}
                value={item.text}
                readOnly={!editable}
                placeholder="To do"
                aria-label="Checklist item text"
                maxLength={500}
                onChange={(e) => setItems(items.map((x) => (x.id === item.id ? { ...x, text: e.target.value } : x)), `item:${item.id}`)}
                onKeyDown={(e) => {
                  if (!editable) return;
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
                  "h-7 flex-1 border-transparent bg-transparent px-1 shadow-none focus-visible:border-input dark:bg-transparent",
                  item.done && "text-muted-foreground line-through",
                )}
              />
              {editable ? (
                <Button
                  variant="ghost"
                  size="icon-xs"
                  className="text-muted-foreground"
                  aria-label="Remove item"
                  onClick={() => setItems(items.filter((x) => x.id !== item.id))}
                >
                  <X />
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
        {editable ? (
          <Button variant="ghost" size="xs" className="text-muted-foreground" onClick={() => addAfter(items.length - 1)}>
            <Plus /> Add item
          </Button>
        ) : null}
      </div>
      {controls}
    </div>
  );
}

function ReservationBlock({ block, editable, patch, controls }: InnerProps) {
  const [editing, setEditing] = useState(false);
  const type = block.type as ReservationType;
  const meta = RESERVATION_META[type];
  const s = summarize(block);
  return (
    <div className="flex items-start gap-2.5">
      <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-md bg-muted">
        <meta.icon className="size-3.5" />
      </span>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-start gap-1">
          <p className="min-w-0 flex-1 font-medium leading-snug">{s.title}</p>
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
      {editing ? <ReservationDialog type={type} initial={block.data} open onOpenChange={setEditing} onSave={(data) => patch(data)} /> : null}
    </div>
  );
}
