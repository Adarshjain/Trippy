"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  closestCorners,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy } from "@dnd-kit/sortable";
import {
  ArrowDown,
  ArrowRightLeft,
  ArrowUp,
  CalendarMinus,
  CalendarPlus,
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown,
  ExternalLink,
  Heading,
  LayoutList,
  ListChecks,
  ListPlus,
  ListTree,
  Loader2,
  MoreHorizontal,
  MoreVertical,
  Palette,
  Pencil,
  Plus,
  Route,
  SquareCheck,
  StickyNote,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { DateRangePicker } from "@/components/app/date-range-picker";
import { Button } from "@/components/ui/button";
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
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { api, errorMessage } from "@/lib/client/http";
import { useIsDesktop } from "@/lib/client/hooks";
import { fmtDayHead } from "@/lib/format";
import { formatDistance, formatDuration } from "@/lib/geo";
import { blocksOf, byPosition, deleteDayOps, insertDayOps, positionAt, positionAtEnd, setDatesOps, type Op } from "@/lib/trip/ops";
import { RESERVATION_TYPES, SECTION_COLORS, TRAVEL_MODES, type Block, type BlockType, type ReservationType, type Section, type TravelMode } from "@/lib/trip/types";
import { BlockCard, DayBookings, LegChip, sectionLabel, SelectionContext } from "./blocks";
import { directionsUrl, locate, useRoutes, type Marker, type SectionView } from "./derived";
import { PlaceSearch, type PickedPlace } from "./place-search";
import { ReservationDialog } from "./reservation-dialog";
import { useTimeCtx } from "./zones";
import { bookingsByDay, isReservation, RESERVATION_META, type DayBooking } from "./reservations";
import { RichText } from "./rich-text";
import { newId, useTrip, useTripStore } from "./store";

const SECTION_DROP = "section:";
const COMPACT_KEY = "trippy:compact-plan";
const BOOKINGS_LIST = "Bookings";

export function PlanPanel({ views, markers }: { views: SectionView[]; markers: Marker[] }) {
  const store = useTripStore();
  const dispatch = useTrip((s) => s.dispatch);
  const canEdit = useTrip((s) => s.canEdit);
  const hasDates = useTrip((s) => Boolean(s.trip.startDate));
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [booking, setBooking] = useState<ReservationType | null>(null);
  /** Compact view: small photos and no opening-hours line, to fit more of the day on screen. */
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    try {
      // Read after mount, so the server and the first browser render agree.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (localStorage.getItem(COMPACT_KEY) === "1") setCompact(true);
    } catch {}
  }, []);
  const toggleCompact = () =>
    setCompact((c) => {
      try {
        localStorage.setItem(COMPACT_KEY, c ? "0" : "1");
      } catch {}
      return !c;
    });
  /** Items ticked for a bulk action. null when not picking. */
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null);
  const picking = canEdit ? picked : null;
  const selection = useMemo(
    () =>
      picking
        ? {
            ids: picking,
            toggle: (id: string) =>
              setPicked((p) => {
                const next = new Set(p ?? []);
                if (!next.delete(id)) next.add(id);
                return next;
              }),
          }
        : null,
    [picking],
  );
  useEffect(() => {
    if (!picking) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setPicked(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [picking]);
  /** While dragging: block ids per section, so an item can visibly move between sections before it is dropped. */
  const [dragOrder, setDragOrder] = useState<Record<string, string[]> | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const dragRef = useRef<Record<string, string[]> | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const times = useTimeCtx();
  const bookingPlaces = useTrip((s) => s.places);
  const blockById = useMemo(() => {
    const map = new Map<string, Block>();
    for (const v of views) for (const b of v.blocks) map.set(b.id, b);
    return map;
  }, [views]);

  /** Bookings shown on the days they happen, wherever in the plan they are kept. */
  const bookings = useMemo(
    () =>
      bookingsByDay(
        views.map((v) => v.section),
        views.flatMap((v) => v.blocks),
        { ctx: times, places: bookingPlaces },
      ),
    [views, times, bookingPlaces],
  );

  const setOrder = (next: Record<string, string[]> | null) => {
    dragRef.current = next;
    setDragOrder(next);
  };
  const containerOf = (id: string, order: Record<string, string[]>) => {
    if (id.startsWith(SECTION_DROP)) return id.slice(SECTION_DROP.length);
    return Object.keys(order).find((sid) => order[sid].includes(id)) ?? null;
  };

  const onDragStart = (e: DragStartEvent) => {
    setActiveId(String(e.active.id));
    setOrder(Object.fromEntries(views.map((v) => [v.section.id, v.blocks.map((b) => b.id)])));
  };

  const onDragOver = (e: DragOverEvent) => {
    const order = dragRef.current;
    if (!order || !e.over) return;
    const active = String(e.active.id);
    const over = String(e.over.id);
    const from = containerOf(active, order);
    const to = containerOf(over, order);
    if (!from || !to || from === to) return;
    const target = order[to].filter((id) => id !== active);
    const overIndex = over.startsWith(SECTION_DROP) ? target.length : target.indexOf(over);
    const index = overIndex < 0 ? target.length : overIndex;
    setOrder({
      ...order,
      [from]: order[from].filter((id) => id !== active),
      [to]: [...target.slice(0, index), active, ...target.slice(index)],
    });
  };

  const onDragEnd = (e: DragEndEvent) => {
    const order = dragRef.current;
    const active = String(e.active.id);
    setActiveId(null);
    setOrder(null);
    if (!order) return;
    const to = containerOf(active, order);
    const block = blockById.get(active);
    if (!to || !block) return;
    let ids = order[to];
    const over = e.over ? String(e.over.id) : null;
    if (over && !over.startsWith(SECTION_DROP) && ids.includes(over) && over !== active) {
      ids = arrayMove(ids, ids.indexOf(active), ids.indexOf(over));
    }
    const index = ids.indexOf(active);
    const original = blocksOf(store.getState().blocks, to);
    if (block.sectionId === to && original.findIndex((b) => b.id === active) === index) return;
    const others = original.filter((b) => b.id !== active);
    dispatch([{ t: "block.update", id: active, patch: { sectionId: to, position: positionAt(others, index) } }]);
  };

  const lists = views.filter((v) => v.section.kind === "list");
  const days = views.filter((v) => v.section.kind === "day");

  const setDates = (start: string | null, end: string | null) => {
    const s = store.getState();
    dispatch(setDatesOps({ trip: s.trip, sections: s.sections, blocks: s.blocks, expenses: s.expenses }, start, end, newId));
  };

  const addList = () => {
    const s = store.getState();
    const listSections = s.sections.filter((x) => x.kind === "list").sort(byPosition);
    const id = newId();
    dispatch([
      {
        t: "section.create",
        section: {
          id,
          kind: "list",
          title: "",
          date: null,
          position: positionAtEnd(listSections),
          note: null,
          color: SECTION_COLORS[(s.sections.length + 5) % SECTION_COLORS.length],
          travelMode: "drive",
        },
      },
    ]);
    requestAnimationFrame(() => document.getElementById(`section-title-${id}`)?.focus());
  };

  const allCollapsed = views.length > 0 && views.every((v) => collapsed[v.section.id]);
  const toggleAll = () => setCollapsed(allCollapsed ? {} : Object.fromEntries(views.map((v) => [v.section.id, true])));
  const jumpTo = (sectionId: string) => {
    setCollapsed((c) => ({ ...c, [sectionId]: false }));
    setOutlineOpen(false);
    // Wait for the sheet to close and release the page before scrolling.
    setTimeout(() => document.getElementById(`section-${sectionId}`)?.scrollIntoView({ block: "start", behavior: "smooth" }), 250);
  };

  /** Bookings added from the bar live in one list; each still shows up on the days it happens. */
  const addBooking = (type: ReservationType, data: Record<string, unknown>) => {
    const s = store.getState();
    const listSections = s.sections.filter((x) => x.kind === "list").sort(byPosition);
    let sectionId = listSections.find((x) => x.title.trim().toLowerCase() === BOOKINGS_LIST.toLowerCase())?.id;
    const ops: Op[] = [];
    if (!sectionId) {
      sectionId = newId();
      ops.push({
        t: "section.create",
        section: { id: sectionId, kind: "list", title: BOOKINGS_LIST, date: null, position: positionAtEnd(listSections), note: null, color: SECTION_COLORS[7], travelMode: "drive" },
      });
    }
    const id = newId();
    ops.push({
      t: "block.create",
      block: { id, sectionId, type, position: positionAtEnd(blocksOf(s.blocks, sectionId)), data, createdBy: s.userId },
    });
    dispatch(ops);
    toast.success(`${RESERVATION_META[type].label} added`, { description: "It is kept in the Bookings list and shown on its days." });
    return id;
  };
  const bookingCount = useMemo(() => {
    const n: Partial<Record<ReservationType, number>> = {};
    for (const b of blockById.values()) if (isReservation(b.type)) n[b.type] = (n[b.type] ?? 0) + 1;
    return n;
  }, [blockById]);
  const lastMarker = markers[markers.length - 1];
  const startDate = useTrip((s) => s.trip.startDate);

  const undoAction = { label: "Undo", onClick: () => store.getState().undo() };
  const items = (n: number) => `${n} ${n === 1 ? "item" : "items"}`;
  /** The ticked items that still exist, in the order they appear on the plan. */
  const pickedBlocks = () => views.flatMap((v) => v.blocks).filter((b) => picking?.has(b.id));
  const moveAllTo = (target: Section) => {
    const moving = pickedBlocks().filter((b) => b.sectionId !== target.id);
    setPicked(null);
    if (!moving.length) return;
    const tail: { position: string }[] = [...blocksOf(store.getState().blocks, target.id)];
    dispatch(
      moving.map((b): Op => {
        const position = positionAtEnd(tail);
        tail.push({ position });
        return { t: "block.update", id: b.id, patch: { sectionId: target.id, position } };
      }),
    );
    toast.success(`${items(moving.length)} moved to ${sectionLabel(target)}`, { action: undoAction });
  };
  const removeAll = () => {
    const gone = pickedBlocks();
    setPicked(null);
    if (!gone.length) return;
    dispatch(gone.map((b): Op => ({ t: "block.delete", id: b.id })));
    toast(`${items(gone.length)} removed`, { action: undoAction });
  };
  const everyId = useMemo(() => views.flatMap((v) => v.blocks.map((b) => b.id)), [views]);
  const pickedCount = picking ? everyId.filter((id) => picking.has(id)).length : 0;

  const render = (v: SectionView, i: number, group: SectionView[]) => {
    const ids = dragOrder?.[v.section.id];
    const blocks = ids ? ids.flatMap((id) => blockById.get(id) ?? []) : v.blocks;
    return (
      <SectionCard
        key={v.section.id}
        view={{ ...v, blocks }}
        markers={markers}
        bookings={bookings[v.section.id]}
        collapsed={Boolean(collapsed[v.section.id])}
        onToggle={() => setCollapsed((c) => ({ ...c, [v.section.id]: !c[v.section.id] }))}
        dayCount={days.length}
        onSelectAll={canEdit && blocks.length ? () => setPicked((p) => new Set([...(p ?? []), ...blocks.map((b) => b.id)])) : undefined}
        prev={v.section.kind === "list" ? group[i - 1]?.section : undefined}
        next={v.section.kind === "list" ? group[i + 1]?.section : undefined}
      />
    );
  };

  const active = activeId ? blockById.get(activeId) : null;

  return (
    <SelectionContext.Provider value={selection}>
    <DndContext
      // A fixed id keeps the accessibility ids identical on the server and in the browser.
      id="plan-dnd"
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
      onDragCancel={() => {
        setActiveId(null);
        setOrder(null);
      }}
    >
      <div className="group/plan space-y-5 px-4 pt-4 pb-28 lg:px-5 lg:pt-3 lg:pb-10" data-compact={compact ? "" : undefined}>
        <div className="space-y-2.5">
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] lg:-mx-5 lg:px-5 [&::-webkit-scrollbar]:hidden">
            <Button variant="secondary" className="h-10 shrink-0 gap-1.5 px-3.5 text-sm font-semibold" onClick={() => setOutlineOpen(true)}>
              <ListTree className="size-4" /> Outline
            </Button>
            <Button variant="secondary" className="h-10 shrink-0 gap-1.5 px-3.5 text-sm font-semibold" onClick={toggleAll}>
              {allCollapsed ? <ChevronsUpDown className="size-4" /> : <ChevronsDownUp className="size-4" />}
              {allCollapsed ? "Expand all" : "Collapse all"}
            </Button>
            <Button
              variant="secondary"
              aria-pressed={compact}
              className={cn("h-10 shrink-0 gap-1.5 px-3.5 text-sm font-semibold", compact && "bg-primary-soft text-primary-strong hover:bg-primary-soft")}
              onClick={toggleCompact}
            >
              <LayoutList className="size-4" /> Compact
            </Button>
            {canEdit && everyId.length ? (
              <Button
                variant="secondary"
                aria-pressed={Boolean(picking)}
                className={cn("h-10 shrink-0 gap-1.5 px-3.5 text-sm font-semibold", picking && "bg-primary-soft text-primary-strong hover:bg-primary-soft")}
                onClick={() => setPicked((p) => (p ? null : new Set()))}
              >
                <SquareCheck className="size-4" /> Select
              </Button>
            ) : null}
          </div>
          {canEdit ? (
            <div
              className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-0.5 [scrollbar-width:none] lg:-mx-5 lg:px-5 [&::-webkit-scrollbar]:hidden"
              role="group"
              aria-label="Add a booking"
            >
              {RESERVATION_TYPES.map((t) => {
                const meta = RESERVATION_META[t];
                const count = bookingCount[t] ?? 0;
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setBooking(t)}
                    aria-label={`Add ${meta.label.toLowerCase()}${count ? `, ${count} so far` : ""}`}
                    className="flex h-11 shrink-0 items-center gap-2 rounded-full border bg-card pr-2.5 pl-3 text-sm font-semibold outline-none transition-colors hover:bg-secondary focus-visible:ring-3 focus-visible:ring-ring/50"
                  >
                    <meta.icon className="size-[18px] text-primary-strong" />
                    {meta.label}
                    {count ? (
                      <span className="grid h-5 min-w-5 place-items-center rounded-full bg-primary-soft px-1.5 text-xs font-bold text-primary-strong tabular-nums">{count}</span>
                    ) : (
                      <Plus className="size-4 text-muted-foreground" />
                    )}
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
        {days.length ? (
          days.map(render)
        ) : (
          <div className="space-y-3 rounded-[18px] border border-dashed border-dash bg-card p-6 text-center text-[15px] text-muted-foreground">
            <p>
              {hasDates
                ? "No days yet."
                : canEdit
                  ? "Set the trip dates to get a card for each day. Lists hold places you haven't put on a day yet."
                  : "No dates have been set for this trip yet."}
            </p>
            {canEdit && !hasDates ? <DateRangePicker start={null} end={null} onChange={setDates} className="h-11" /> : null}
          </div>
        )}
        {lists.length ? (
          <>
            <h2 className="pt-3 font-heading text-xl font-bold tracking-tight">Lists</h2>
            {lists.map(render)}
          </>
        ) : null}
        {canEdit ? (
          <Button variant="secondary" className="h-11 gap-1.5 px-4 text-sm font-semibold" onClick={addList}>
            <ListPlus className="size-[18px]" /> {lists.length ? "Add a list" : "Add a list for places without a day"}
          </Button>
        ) : null}
        {picking ? (
          // Sticks above the phone's Plan / Map / Budget switcher while the plan scrolls.
          <div className="pointer-events-none sticky bottom-[4.75rem] z-30 flex justify-center lg:bottom-4">
            <div
              role="toolbar"
              aria-label="Selected items"
              className="pointer-events-auto flex max-w-full items-center gap-0.5 rounded-full bg-foreground p-1.5 text-background shadow-[0_8px_28px_rgb(27_39_56/0.35)]"
            >
              <button type="button" aria-label="Stop selecting" onClick={() => setPicked(null)} className={cn(barButton, "w-9 px-0")}>
                <X className="size-[18px]" />
              </button>
              <span className="min-w-0 truncate pr-1.5 pl-0.5 text-sm font-semibold tabular-nums" aria-live="polite">
                {pickedCount} selected
              </span>
              <button type="button" className={barButton} onClick={() => setPicked(pickedCount === everyId.length ? new Set() : new Set(everyId))}>
                {pickedCount === everyId.length ? "None" : "All"}
              </button>
              <DropdownMenu>
                <DropdownMenuTrigger render={<button type="button" disabled={!pickedCount} className={barButton} />}>
                  <ArrowRightLeft className="size-4" /> Move
                </DropdownMenuTrigger>
                <DropdownMenuContent side="top" align="end" className="max-h-72 w-60 overflow-y-auto">
                  <DropdownMenuGroup>
                    <DropdownMenuLabel>Move to</DropdownMenuLabel>
                    {[...days, ...lists].map((v) => (
                      <DropdownMenuItem key={v.section.id} onClick={() => moveAllTo(v.section)}>
                        <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: v.section.color }} />
                        <span className="truncate">{sectionLabel(v.section)}</span>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>
              <button type="button" disabled={!pickedCount} className={barButton} onClick={removeAll}>
                <Trash2 className="size-4" /> Delete
              </button>
            </div>
          </div>
        ) : null}
      </div>
      <DragOverlay dropAnimation={null}>
        {active ? <DragPreview block={active} /> : null}
      </DragOverlay>
      <Outline open={outlineOpen} onOpenChange={setOutlineOpen} views={views} onJump={jumpTo} />
      {booking ? (
        <ReservationDialog
          type={booking}
          initial={null}
          open
          defaultDate={startDate}
          onOpenChange={(o) => !o && setBooking(null)}
          bias={lastMarker ? { lat: lastMarker.lat, lng: lastMarker.lng } : null}
          onSave={(data) => addBooking(booking, Object.fromEntries(Object.entries(data).filter(([, v]) => v !== null)))}
        />
      ) : null}
    </DndContext>
    </SelectionContext.Provider>
  );
}

const barButton =
  "flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm font-semibold outline-none transition-colors hover:bg-background/15 focus-visible:ring-3 focus-visible:ring-background/60 disabled:opacity-40 justify-center";

/** The whole trip at a glance: every day and list with what is on it. Tap one to jump there. */
function Outline({ open, onOpenChange, views, onJump }: { open: boolean; onOpenChange: (o: boolean) => void; views: SectionView[]; onJump: (sectionId: string) => void }) {
  const desktop = useIsDesktop();
  const places = useTrip((s) => s.places);
  const ordered = [...views.filter((v) => v.section.kind === "day"), ...views.filter((v) => v.section.kind === "list")];
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side={desktop ? "left" : "bottom"} className={cn("gap-0 overflow-y-auto", !desktop && "max-h-[82dvh] rounded-t-3xl pb-[max(1rem,env(safe-area-inset-bottom))]")}>
        <SheetHeader>
          <SheetTitle>Outline</SheetTitle>
          <SheetDescription>Jump to a day or a list.</SheetDescription>
        </SheetHeader>
        <ul className="px-2 pb-3">
          {ordered.map((v) => {
            const names = v.blocks.filter((b) => b.type === "place").map((b) => locate(b, places).name);
            const others = v.blocks.length - names.length;
            const summary = names.length ? names.join(" · ") : others ? `${others} ${others === 1 ? "item" : "items"}` : "Nothing yet";
            return (
              <li key={v.section.id}>
                <button
                  type="button"
                  onClick={() => onJump(v.section.id)}
                  className="flex min-h-14 w-full items-center gap-3 rounded-2xl px-3 py-2 text-left outline-none hover:bg-secondary focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: v.section.color }} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold">{sectionLabel(v.section)}</span>
                    <span className="block truncate text-[13px] text-muted-foreground">{summary}</span>
                  </span>
                  {names.length ? <span className="shrink-0 text-[13px] text-muted-foreground tabular-nums">{names.length}</span> : null}
                </button>
              </li>
            );
          })}
        </ul>
      </SheetContent>
    </Sheet>
  );
}

function DragPreview({ block }: { block: Block }) {
  const places = useTrip((s) => s.places);
  const label =
    block.type === "place"
      ? locate(block, places).name
      : block.type === "note"
        ? "Note"
        : block.type === "checklist"
          ? "Checklist"
          : block.type === "heading"
            ? String(block.data.text || "Subheading")
            : RESERVATION_META[block.type as ReservationType].label;
  return <div className="glass-blur cursor-grabbing rounded-2xl border bg-card px-3.5 py-3 text-[15px] font-semibold shadow-[0_12px_32px_rgb(27_39_56/0.2)]">{label}</div>;
}

function SectionCard({
  view,
  markers,
  bookings,
  collapsed,
  onToggle,
  dayCount,
  onSelectAll,
  prev,
  next,
}: {
  view: SectionView;
  markers: Marker[];
  bookings?: DayBooking[];
  collapsed: boolean;
  onToggle: () => void;
  /** How many days the trip has; its only day can't be deleted. */
  dayCount: number;
  /** Starts picking items for a bulk action, with everything here ticked. Absent when there is nothing to pick. */
  onSelectAll?: () => void;
  prev?: Section;
  next?: Section;
}) {
  const { section, blocks, numbers } = view;
  const store = useTripStore();
  const dispatch = useTrip((s) => s.dispatch);
  const canEdit = useTrip((s) => s.canEdit);
  const canContribute = useTrip((s) => s.canContribute);
  const suggesting = useTrip((s) => s.role === "suggest");
  const userId = useTrip((s) => s.userId);
  const mergePlaces = useTrip((s) => s.mergePlaces);
  const [adding, setAdding] = useState<ReservationType | null>(null);
  const [optimizing, setOptimizing] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const route = useRoutes()[section.id];
  const { setNodeRef, isOver } = useDroppable({ id: `${SECTION_DROP}${section.id}` });

  const update = (patch: Partial<Omit<Section, "id" | "kind">>, key?: string) =>
    dispatch([{ t: "section.update", id: section.id, patch }], key ? { key: `${section.id}:${key}` } : undefined);

  const addBlock = (type: BlockType, data: Record<string, unknown>) => {
    const id = newId();
    const current = blocksOf(store.getState().blocks, section.id);
    dispatch([
      {
        t: "block.create",
        block: {
          id,
          sectionId: section.id,
          type,
          position: positionAtEnd(current),
          data: suggesting ? { ...data, suggested: true } : data,
          createdBy: userId,
        },
      },
    ]);
    return id;
  };

  const onPick = (picked: PickedPlace) => {
    if ("place" in picked) {
      mergePlaces({ [picked.place.id]: picked.place });
      addBlock("place", { placeId: picked.place.id });
    } else {
      addBlock("place", { custom: { name: picked.customName } });
    }
  };

  const mine = markers.filter((m) => m.sectionId === section.id);
  const biasMarker = mine[mine.length - 1] ?? markers[markers.length - 1];

  const optimize = async () => {
    if (mine.length < 3) return;
    setOptimizing(true);
    try {
      const stops = mine.slice(0, 20);
      const res = await api<{ order: number[]; beforeSeconds: number; afterSeconds: number }>(`/api/trips/${store.getState().trip.id}/optimize`, {
        body: { points: stops.map((m) => ({ lat: m.lat, lng: m.lng })), mode: section.travelMode, fixStart: true, fixEnd: false },
      });
      if (res.order.every((v, i) => v === i)) {
        toast.info("These stops are already in the quickest order.");
        return;
      }
      // Re-use the stops' existing slots so notes and other items keep their places.
      const current = blocksOf(store.getState().blocks, section.id);
      const slots = stops.map((m) => current.find((b) => b.id === m.blockId)?.position).filter((p): p is string => Boolean(p));
      if (slots.length !== stops.length) return;
      const ops: Op[] = res.order.map((from, i) => ({ t: "block.update", id: stops[from].blockId, patch: { position: slots[i] } }));
      dispatch(ops);
      const saved = res.beforeSeconds - res.afterSeconds;
      toast.success(saved > 60 ? `Route reordered: about ${formatDuration(saved)} less travel.` : "Route reordered.", {
        action: { label: "Undo", onClick: () => store.getState().undo() },
      });
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setOptimizing(false);
    }
  };

  const remove = () => {
    dispatch([{ t: "section.delete", id: section.id }]);
    toast("List removed", { action: { label: "Undo", onClick: () => store.getState().undo() } });
  };
  const docOf = () => {
    const s = store.getState();
    return { trip: s.trip, sections: s.sections, blocks: s.blocks, expenses: s.expenses };
  };
  const insertDayAfter = () => {
    if (!section.date) return;
    dispatch(insertDayOps(docOf(), section.date, newId));
    toast("Day added. Later days moved one day on.", { action: { label: "Undo", onClick: () => store.getState().undo() } });
  };
  const deleteDay = () => {
    const ops = deleteDayOps(docOf(), section.id);
    if (!ops.length) return;
    dispatch(ops);
    toast("Day deleted. Later days moved one day back.", { action: { label: "Undo", onClick: () => store.getState().undo() } });
  };
  const dayLink = route ? directionsUrl(route.points, section.travelMode) : mine.length > 1 ? directionsUrl(mine, section.travelMode) : null;
  const swapWith = (other: Section) =>
    dispatch([
      { t: "section.update", id: section.id, patch: { position: other.position } },
      { t: "section.update", id: other.id, patch: { position: section.position } },
    ]);

  const isDay = section.kind === "day";
  const placeCount = Object.keys(numbers).length;
  const titleId = `section-title-${section.id}`;
  const dot = <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: section.color }} aria-hidden />;
  const chevron = <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition-transform", collapsed && "-rotate-90")} />;
  const toggle = "flex h-9 shrink-0 items-center gap-2 rounded-full pr-1.5 pl-1 outline-none hover:bg-secondary focus-visible:ring-3 focus-visible:ring-ring/50";

  return (
    <section ref={setNodeRef} id={`section-${section.id}`} aria-label={sectionLabel(section)} className="scroll-mt-20">
      <header className="flex min-h-9 items-center gap-1.5">
        {isDay && section.date ? (
          <h3 className="-ml-1 shrink-0">
            <button type="button" onClick={onToggle} aria-expanded={!collapsed} className={toggle}>
              {dot}
              <span className="font-heading text-lg leading-none font-bold tracking-tight lg:text-[19px]">{fmtDayHead(section.date)}</span>
              {chevron}
            </button>
          </h3>
        ) : (
          <button type="button" onClick={onToggle} aria-expanded={!collapsed} aria-label={collapsed ? "Expand" : "Collapse"} className={cn(toggle, "-ml-1")}>
            {dot}
            {chevron}
          </button>
        )}
        {canEdit ? (
          <input
            id={titleId}
            value={section.title}
            onChange={(e) => update({ title: e.target.value }, "title")}
            placeholder={isDay ? "Add a title" : "Name this list"}
            aria-label={isDay ? "Day title" : "List name"}
            maxLength={300}
            className={cn(
              "h-9 min-w-0 flex-1 truncate rounded-md bg-transparent outline-none focus-visible:ring-3 focus-visible:ring-ring/40",
              isDay
                ? "px-1 text-base text-muted-foreground placeholder:text-transparent hover:placeholder:text-muted-foreground/60 focus:text-foreground focus:placeholder:text-muted-foreground/60 lg:text-sm"
                : "font-heading text-lg font-bold tracking-tight placeholder:text-muted-foreground/70 lg:text-[19px]",
            )}
          />
        ) : (
          <span className={cn("min-w-0 flex-1 truncate", isDay ? "px-1 text-sm text-muted-foreground" : "font-heading text-lg font-bold tracking-tight lg:text-[19px]")}>
            {section.title || (isDay ? "" : "Untitled list")}
          </span>
        )}
        {optimizing ? <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" /> : null}
        {placeCount ? (
          <span className="shrink-0 text-[13px] text-muted-foreground">
            {placeCount} {placeCount === 1 ? "place" : "places"}
          </span>
        ) : null}
        {canEdit ? (
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="icon" className="-my-1 -mr-2 size-11 shrink-0 text-muted-foreground lg:-mr-1.5 lg:size-9" aria-label="Section options" />}>
              <MoreVertical className="size-[18px]" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              {isDay ? (
                <>
                  <DropdownMenuItem onClick={() => requestAnimationFrame(() => document.getElementById(titleId)?.focus())}>
                    <Pencil /> {section.title ? "Edit day title" : "Add a day title"}
                  </DropdownMenuItem>
                  {!section.note && !noteOpen ? (
                    <DropdownMenuItem
                      onClick={() => {
                        if (collapsed) onToggle();
                        setNoteOpen(true);
                      }}
                    >
                      <StickyNote /> Add day notes
                    </DropdownMenuItem>
                  ) : null}
                  <DropdownMenuSeparator />
                  <DropdownMenuGroup>
                    <DropdownMenuLabel>Getting around</DropdownMenuLabel>
                    <DropdownMenuRadioGroup value={section.travelMode} onValueChange={(v) => update({ travelMode: v as TravelMode })}>
                      {TRAVEL_MODES.map((m) => (
                        <DropdownMenuRadioItem key={m.value} value={m.value}>
                          {m.label}
                        </DropdownMenuRadioItem>
                      ))}
                    </DropdownMenuRadioGroup>
                  </DropdownMenuGroup>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem disabled={mine.length < 3 || optimizing} onClick={optimize}>
                    <Route /> Optimise stop order
                  </DropdownMenuItem>
                  {dayLink ? (
                    <DropdownMenuItem render={<a href={dayLink} target="_blank" rel="noopener noreferrer" />}>
                      <ExternalLink /> Open day in Google Maps
                    </DropdownMenuItem>
                  ) : null}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={insertDayAfter}>
                    <CalendarPlus /> Add a day after this
                  </DropdownMenuItem>
                  <DropdownMenuItem variant="destructive" disabled={dayCount < 2} onClick={deleteDay}>
                    <CalendarMinus /> Delete this day
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                </>
              ) : !section.note && !noteOpen ? (
                <DropdownMenuItem
                  onClick={() => {
                    if (collapsed) onToggle();
                    setNoteOpen(true);
                  }}
                >
                  <StickyNote /> Add notes
                </DropdownMenuItem>
              ) : null}
              {onSelectAll ? (
                <DropdownMenuItem
                  onClick={() => {
                    if (collapsed) onToggle();
                    onSelectAll();
                  }}
                >
                  <SquareCheck /> Select everything here
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  <Palette /> Colour
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="grid grid-cols-4 gap-1 p-2">
                  {SECTION_COLORS.map((c) => (
                    <DropdownMenuItem
                      key={c}
                      aria-label={`Colour ${c}`}
                      onClick={() => update({ color: c })}
                      className="grid size-10 min-h-0 place-items-center p-0 md:size-8 md:min-h-0 md:p-0"
                    >
                      <span className={cn("size-5 rounded-full", c === section.color && "ring-2 ring-foreground ring-offset-2 ring-offset-popover")} style={{ backgroundColor: c }} />
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              {!isDay ? (
                <>
                  <DropdownMenuItem disabled={!prev} onClick={() => prev && swapWith(prev)}>
                    <ArrowUp /> Move up
                  </DropdownMenuItem>
                  <DropdownMenuItem disabled={!next} onClick={() => next && swapWith(next)}>
                    <ArrowDown /> Move down
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem variant="destructive" onClick={remove}>
                    <Trash2 /> Delete list
                  </DropdownMenuItem>
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </header>

      {!collapsed ? (
        <>
          {section.note || (canEdit && noteOpen) ? (
            <RichText
              doc={section.note}
              editable={canEdit}
              placeholder={isDay ? "Notes for the day" : "Notes for this list"}
              onChange={(note) => update({ note }, "note")}
              className="mt-0.5 px-1 text-sm text-muted-foreground"
            />
          ) : null}
          {route ? (
            <p className="mt-0.5 flex items-center gap-1.5 px-1 text-[13px] text-muted-foreground">
              <Route className="size-3.5 shrink-0" />
              <span className="truncate">
                {formatDuration(route.totalSeconds)} · {formatDistance(route.totalMeters)} of travel
              </span>
              {dayLink ? (
                <a
                  href={dayLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="relative shrink-0 rounded-sm font-semibold text-primary-strong outline-none before:absolute before:-inset-x-2 before:-inset-y-2.5 hover:underline focus-visible:ring-2 focus-visible:ring-ring/50"
                >
                  Open in Maps
                </a>
              ) : null}
            </p>
          ) : null}
          <div className={cn("mt-2 rounded-[18px] border bg-card transition-colors", isOver && "border-primary/60")}>
            {bookings?.length ? <DayBookings bookings={bookings} /> : null}
            <SortableContext items={blocks.map((b) => b.id)} strategy={verticalListSortingStrategy}>
              <ul className={cn("overflow-hidden rounded-t-[17px]", bookings?.length && "rounded-t-none", !canContribute && "rounded-b-[17px]", !blocks.length && "hidden")}>
                {blocks.map((b) => (
                  <BlockCard key={b.id} block={b} section={section} number={numbers[b.id]} />
                ))}
              </ul>
            </SortableContext>
            {route?.end && route.endLeg && blocks.length ? (
              <div className="pb-1.5">
                <LegChip leg={route.endLeg} mode={section.travelMode} href={route.endLink} label={`${route.start?.blockId === route.end.blockId ? "Back to" : "To"} ${route.end.name}`} />
              </div>
            ) : null}
            {!blocks.length && !bookings?.length && !canContribute ? <p className="px-3.5 py-4 text-sm text-muted-foreground">Nothing here yet.</p> : null}
            {canContribute ? (
              <div className={cn("flex items-center", blocks.length > 0 && "border-t border-dashed border-dash")}>
                <PlaceSearch
                  onPick={onPick}
                  bias={biasMarker ? { lat: biasMarker.lat, lng: biasMarker.lng } : null}
                  placeholder={suggesting ? "Suggest a place" : "Add a place"}
                  className="min-w-0 flex-1"
                />
                <DropdownMenu>
                  <DropdownMenuTrigger render={<Button variant="ghost" size="icon" className="mr-1 size-10 shrink-0 text-muted-foreground" aria-label="Add something else" />}>
                    <MoreHorizontal className="size-[18px]" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-48">
                    <DropdownMenuItem onClick={() => addBlock("note", {})}>
                      <StickyNote /> Note
                    </DropdownMenuItem>
                    {canEdit ? (
                      <>
                        <DropdownMenuItem
                          onClick={() => {
                            const itemId = newId();
                            addBlock("checklist", { title: "", items: [{ id: itemId, text: "", done: false }] });
                            requestAnimationFrame(() => document.getElementById(`chk-${itemId}`)?.focus());
                          }}
                        >
                          <ListChecks /> Checklist
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() => {
                            const id = addBlock("heading", { text: "" });
                            requestAnimationFrame(() => document.getElementById(`heading-${id}`)?.focus());
                          }}
                        >
                          <Heading /> Subheading
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        {RESERVATION_TYPES.map((t) => {
                          const meta = RESERVATION_META[t];
                          return (
                            <DropdownMenuItem key={t} onClick={() => setAdding(t)}>
                              <meta.icon /> {meta.label}
                            </DropdownMenuItem>
                          );
                        })}
                      </>
                    ) : null}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            ) : null}
          </div>
        </>
      ) : null}

      {adding ? (
        <ReservationDialog
          type={adding}
          initial={null}
          open
          defaultDate={section.date}
          bias={biasMarker ? { lat: biasMarker.lat, lng: biasMarker.lng } : null}
          onOpenChange={(o) => !o && setAdding(null)}
          onSave={(data) => {
            const clean = Object.fromEntries(Object.entries(data).filter(([, v]) => v !== null));
            return addBlock(adding, clean);
          }}
        />
      ) : null}
    </section>
  );
}
