"use client";

import { useMemo, useRef, useState } from "react";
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
  ArrowUp,
  ChevronDown,
  ListChecks,
  ListPlus,
  Loader2,
  MoreHorizontal,
  MoreVertical,
  Palette,
  Pencil,
  Route,
  StickyNote,
  Trash2,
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
import { api, errorMessage } from "@/lib/client/http";
import { fmtDayHead } from "@/lib/format";
import { formatDuration } from "@/lib/geo";
import { blocksOf, byPosition, positionAt, positionAtEnd, setDatesOps, type Op } from "@/lib/trip/ops";
import { RESERVATION_TYPES, SECTION_COLORS, TRAVEL_MODES, type Block, type BlockType, type ReservationType, type Section, type TravelMode } from "@/lib/trip/types";
import { BlockCard, DayBookings, sectionLabel } from "./blocks";
import { locate, type Marker, type SectionView } from "./derived";
import { PlaceSearch, type PickedPlace } from "./place-search";
import { ReservationDialog } from "./reservation-dialog";
import { bookingsByDay, RESERVATION_META, type DayBooking } from "./reservations";
import { RichText } from "./rich-text";
import { newId, useTrip, useTripStore } from "./store";

const SECTION_DROP = "section:";

export function PlanPanel({ views, markers }: { views: SectionView[]; markers: Marker[] }) {
  const store = useTripStore();
  const dispatch = useTrip((s) => s.dispatch);
  const canEdit = useTrip((s) => s.canEdit);
  const hasDates = useTrip((s) => Boolean(s.trip.startDate));
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  /** While dragging: block ids per section, so an item can visibly move between sections before it is dropped. */
  const [dragOrder, setDragOrder] = useState<Record<string, string[]> | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const dragRef = useRef<Record<string, string[]> | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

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
      ),
    [views],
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
        prev={v.section.kind === "list" ? group[i - 1]?.section : undefined}
        next={v.section.kind === "list" ? group[i + 1]?.section : undefined}
      />
    );
  };

  const active = activeId ? blockById.get(activeId) : null;

  return (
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
      <div className="space-y-5 px-4 pt-4 pb-28 lg:px-5 lg:pt-3 lg:pb-10">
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
      </div>
      <DragOverlay dropAnimation={null}>
        {active ? <DragPreview block={active} /> : null}
      </DragOverlay>
    </DndContext>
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
          : RESERVATION_META[block.type as ReservationType].label;
  return <div className="cursor-grabbing rounded-2xl border bg-card px-3.5 py-3 text-[15px] font-semibold shadow-[0_12px_32px_rgb(27_39_56/0.2)]">{label}</div>;
}

function SectionCard({
  view,
  markers,
  bookings,
  collapsed,
  onToggle,
  prev,
  next,
}: {
  view: SectionView;
  markers: Marker[];
  bookings?: DayBooking[];
  collapsed: boolean;
  onToggle: () => void;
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
    <section ref={setNodeRef} aria-label={sectionLabel(section)}>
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
          <div className={cn("mt-2 rounded-[18px] border bg-card transition-colors", isOver && "border-primary/60")}>
            {bookings?.length ? <DayBookings bookings={bookings} /> : null}
            <SortableContext items={blocks.map((b) => b.id)} strategy={verticalListSortingStrategy}>
              <ul className={cn("overflow-hidden rounded-t-[17px]", bookings?.length && "rounded-t-none", !canContribute && "rounded-b-[17px]", !blocks.length && "hidden")}>
                {blocks.map((b) => (
                  <BlockCard key={b.id} block={b} section={section} number={numbers[b.id]} />
                ))}
              </ul>
            </SortableContext>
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
          onOpenChange={(o) => !o && setAdding(null)}
          onSave={(data) => {
            const clean = Object.fromEntries(Object.entries(data).filter(([, v]) => v !== null));
            addBlock(adding, clean);
          }}
        />
      ) : null}
    </section>
  );
}
