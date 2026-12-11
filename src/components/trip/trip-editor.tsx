"use client";

import { useCallback, useEffect, useState } from "react";
import { List, Map as MapIcon, Maximize2, Wallet } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/client/http";
import { useIsDesktop } from "@/lib/client/hooks";
import type { PlaceInfo, TripSnapshot } from "@/lib/trip/types";
import { BudgetPanel } from "./budget-panel";
import { RoutesContext, useMarkers, useSectionRoutes, useSectionViews } from "./derived";
import { MapPanel, type MapConfig } from "./map-panel";
import { PlaceDetails } from "./place-details";
import { PlanPanel } from "./plan-panel";
import { createTripStore, TripStoreContext, useTrip, useTripStore } from "./store";
import { TripHeader } from "./trip-header";

type Tab = "plan" | "map" | "budget";
const TABS: { id: Tab; label: string; icon: typeof List }[] = [
  { id: "plan", label: "Plan", icon: List },
  { id: "map", label: "Map", icon: MapIcon },
  { id: "budget", label: "Budget", icon: Wallet },
];

export function TripEditor({ initial, userId, shareToken, maps }: { initial: TripSnapshot; userId: string | null; shareToken: string | null; maps: MapConfig }) {
  const [store] = useState(() => createTripStore(initial, userId, shareToken));
  useEffect(() => store.getState().start(), [store]);
  return (
    <TripStoreContext.Provider value={store}>
      <Editor maps={maps} />
    </TripStoreContext.Provider>
  );
}

const isTyping = (el: EventTarget | null) =>
  el instanceof HTMLElement && (el.isContentEditable || el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT");

function Editor({ maps }: { maps: MapConfig }) {
  const store = useTripStore();
  const desktop = useIsDesktop();
  const tripId = useTrip((s) => s.trip.id);
  const isMember = useTrip((s) => !s.shareToken);
  const selectedId = useTrip((s) => s.selectedBlockId);
  const [tab, setTab] = useState<Tab>("plan");
  const views = useSectionViews();
  const markers = useMarkers(views);
  const routes = useSectionRoutes(views, markers);

  const fit = useCallback(() => store.setState((s) => ({ fitRequest: s.fitRequest + 1 })), [store]);
  const show = (next: Tab) => {
    setTab(next);
    if (next === "map") fit();
  };

  // Undo / redo from the keyboard, unless the user is typing (text fields keep their own undo).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || isTyping(e.target)) return;
      const key = e.key.toLowerCase();
      if (key !== "z" && key !== "y") return;
      const s = store.getState();
      if (!s.canContribute) return;
      e.preventDefault();
      if (key === "y" || e.shiftKey) s.redo();
      else s.undo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [store]);

  // Fill in hours, ratings and photos for places that only have a name so far (e.g. after an import).
  useEffect(() => {
    if (!isMember) return;
    let live = true;
    (async () => {
      for (let round = 0; round < 12 && live; round++) {
        try {
          const res = await api<{ places: Record<string, PlaceInfo>; remaining: number }>("/api/places/refresh", { body: { tripId } });
          if (!live) return;
          if (Object.keys(res.places).length) store.getState().mergePlaces(res.places);
          if (!res.remaining) return;
        } catch {
          return;
        }
      }
    })();
    return () => {
      live = false;
    };
  }, [isMember, tripId, store]);

  const numberOf = (blockId: string) => {
    for (const v of views) if (v.numbers[blockId]) return v.numbers[blockId];
    return undefined;
  };

  // Tapping a place in the plan scrolls it into view when it is selected from the map.
  useEffect(() => {
    if (!selectedId || (!desktop && tab !== "plan")) return;
    document.querySelector(`[data-block="${selectedId}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [selectedId, desktop, tab]);

  const mapVisible = desktop || tab === "map";

  return (
    <RoutesContext.Provider value={routes}>
      <div className="flex h-dvh flex-col overflow-hidden">
        <TripHeader />
        <div className="flex min-h-0 flex-1">
          <div className={cn("flex min-w-0 flex-col lg:w-[min(46%,40rem)] lg:shrink-0 lg:border-r", !desktop && tab === "map" ? "hidden" : "flex-1 lg:flex-none")}>
            <div className="hidden gap-1 border-b px-3 py-1.5 lg:flex" role="tablist" aria-label="Trip sections">
              {TABS.filter((t) => t.id !== "map").map((t) => {
                const active = (tab === "budget" ? "budget" : "plan") === t.id;
                return (
                  <Button key={t.id} role="tab" aria-selected={active} variant={active ? "secondary" : "ghost"} size="sm" onClick={() => show(t.id)}>
                    <t.icon /> {t.label}
                  </Button>
                );
              })}
            </div>
            <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              {tab === "budget" ? <BudgetPanel /> : <PlanPanel views={views} markers={markers} />}
            </main>
          </div>

          <div className={cn("relative min-w-0 flex-1", !mapVisible && "hidden")}>
            <MapPanel markers={markers} config={maps} visible={mapVisible} />
            {markers.length > 1 ? (
              <Button variant="secondary" size="icon-lg" className="absolute top-3 right-3 shadow-md" aria-label="Show all places" onClick={fit}>
                <Maximize2 />
              </Button>
            ) : null}
            {desktop ? <PlaceDetails desktop number={numberOf} /> : null}
          </div>
        </div>

        {!desktop ? <PlaceDetails desktop={false} number={numberOf} /> : null}

        <nav className="grid grid-cols-3 border-t bg-background pb-[env(safe-area-inset-bottom)] lg:hidden" aria-label="Trip sections">
          {TABS.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                aria-current={active ? "page" : undefined}
                onClick={() => show(t.id)}
                className={cn(
                  "flex h-14 flex-col items-center justify-center gap-0.5 text-xs outline-none focus-visible:bg-muted",
                  active ? "font-medium text-foreground" : "text-muted-foreground",
                )}
              >
                <t.icon className={cn("size-5", active && "stroke-[2.25]")} />
                {t.label}
              </button>
            );
          })}
        </nav>
      </div>
    </RoutesContext.Provider>
  );
}
