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
  CalendarDays,
  ChevronDown,
  ListChecks,
  ListPlus,
  Loader2,
  MoreVertical,
  Palette,
  Plus,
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
import { fmtDay } from "@/lib/format";
import { formatDuration } from "@/lib/geo";
import { blocksOf, byPosition, positionAt, positionAtEnd, setDatesOps, type Op } from "@/lib/trip/ops";
import { RESERVATION_TYPES, SECTION_COLORS, TRAVEL_MODES, type Block, type BlockType, type ReservationType, type Section, type TravelMode } from "@/lib/trip/types";
import { BlockCard, sectionLabel } from "./blocks";
import { locate, type Marker, type SectionView } from "./derived";
import { PlaceSearch, type PickedPlace } from "./place-search";
import { ReservationDialog } from "./reservation-dialog";
import { RESERVATION_META } from "./reservations";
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
      <div className="space-y-6 p-4 pb-28 lg:pb-10">
        <div className="space-y-4">
          {lists.map(render)}
          {canEdit ? (
            <Button variant="outline" size="sm" onClick={addList}>
              <ListPlus /> Add a list
            </Button>
          ) : null}
        </div>
        <div className="space-y-4">
          <h2 className="flex items-center gap-2 font-heading text-lg font-semibold">
            <CalendarDays className="size-4" /> Itinerary
          </h2>
          {days.length ? (
            days.map(render)
          ) : (
            <div className="space-y-3 rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
              <p>
                {hasDates
                  ? "No days yet."
                  : canEdit
                    ? "Set the trip dates to get a section for each day. Lists above are for places you haven't put on a day yet."
                    : "No dates have been set for this trip yet."}
              </p>
              {canEdit && !hasDates ? <DateRangePicker start={null} end={null} onChange={setDates} className="h-10" /> : null}
            </div>
          )}
        </div>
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
  return <div className="cursor-grabbing rounded-xl border bg-card px-3 py-2.5 text-sm font-medium shadow-lg">{label}</div>;
}

function SectionCard({
  view,
  markers,
  collapsed,
  onToggle,
  prev,
  next,
}: {
  view: SectionView;
  markers: Marker[];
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

  return (
    <section ref={setNodeRef} aria-label={sectionLabel(section)} className={cn("rounded-2xl border bg-muted/30 transition-colors", isOver && "border-foreground/30 bg-muted/60")}>
      <header className="flex items-center gap-1.5 p-2 pl-3">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={!collapsed}
          aria-label={collapsed ? "Expand" : "Collapse"}
          className="grid size-7 shrink-0 place-items-center rounded-md outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <ChevronDown className={cn("size-4 transition-transform", collapsed && "-rotate-90")} />
        </button>
        <span className="size-3 shrink-0 rounded-full" style={{ backgroundColor: section.color }} aria-hidden />
        <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2">
          {isDay && section.date ? <h3 className="shrink-0 font-heading font-semibold">{fmtDay(section.date)}</h3> : null}
          {canEdit ? (
            <input
              id={`section-title-${section.id}`}
              value={section.title}
              onChange={(e) => update({ title: e.target.value }, "title")}
              placeholder={isDay ? "Add a title" : "Name this list"}
              aria-label={isDay ? "Day title" : "List name"}
              maxLength={300}
              className={cn(
                "min-w-24 flex-1 rounded-sm bg-transparent outline-none placeholder:text-muted-foreground/70 focus-visible:ring-2 focus-visible:ring-ring/50",
                isDay ? "text-sm text-muted-foreground focus:text-foreground" : "font-heading font-semibold",
              )}
            />
          ) : section.title ? (
            <span className={cn("min-w-0 truncate", isDay ? "text-sm text-muted-foreground" : "font-heading font-semibold")}>{section.title}</span>
          ) : !isDay ? (
            <span className="font-heading font-semibold">Untitled list</span>
          ) : null}
        </div>
        {collapsed && placeCount ? <span className="shrink-0 text-xs text-muted-foreground">{placeCount} {placeCount === 1 ? "place" : "places"}</span> : null}
        {optimizing ? <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" /> : null}
        {canEdit ? (
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="icon" className="shrink-0" aria-label="Section options" />}>
              <MoreVertical />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              {isDay ? (
                <>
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
                      className="grid size-8 place-items-center p-0"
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
        <div className="space-y-2 px-3 pb-3">
          {canEdit || section.note ? (
            <RichText doc={section.note} editable={canEdit} placeholder={isDay ? "Notes for the day" : "Notes for this list"} onChange={(note) => update({ note }, "note")} className="text-muted-foreground" />
          ) : null}
          <SortableContext items={blocks.map((b) => b.id)} strategy={verticalListSortingStrategy}>
            <ul className={cn("space-y-2", !blocks.length && "hidden")}>
              {blocks.map((b) => (
                <BlockCard key={b.id} block={b} section={section} number={numbers[b.id]} />
              ))}
            </ul>
          </SortableContext>
          {!blocks.length && !canContribute ? <p className="py-2 text-sm text-muted-foreground">Nothing here yet.</p> : null}
          {canContribute ? (
            <div className="flex items-center gap-2 pt-1">
              <PlaceSearch
                onPick={onPick}
                bias={biasMarker ? { lat: biasMarker.lat, lng: biasMarker.lng } : null}
                placeholder={suggesting ? "Suggest a place" : "Add a place"}
                className="min-w-0 flex-1"
              />
              <DropdownMenu>
                <DropdownMenuTrigger render={<Button variant="outline" size="icon-lg" className="size-10 shrink-0" aria-label="Add something else" />}>
                  <Plus />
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
