"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { List, Map as MapIcon, Maximize2, Wallet } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/client/http";
import { useIsDesktop } from "@/lib/client/hooks";
import type { PlaceInfo, TripCover, TripSnapshot } from "@/lib/trip/types";
import { BudgetPanel } from "./budget-panel";
import { RoutesContext, useMarkers, useSectionRoutes, useSectionViews, useStays } from "./derived";
import { MapPanel, type MapConfig } from "./map-panel";
import { PlaceDetails } from "./place-details";
import { PlanPanel } from "./plan-panel";
import { createTripStore, TripStoreContext, useTrip, useTripStore } from "./store";
import { TripBanner, TripChrome, TripDesktopBar, TripTopBar } from "./trip-header";
import { TimeProvider, useTripTimeCtx } from "./zones";
import { TripBackdrop } from "@/components/app/trip-cover";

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

/** How far the plan scrolls on a phone before the banner's buttons are out of reach. */
const PAST_BANNER = 100;

const isTyping = (el: EventTarget | null) =>
  el instanceof HTMLElement && (el.isContentEditable || el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT");

function Editor({ maps }: { maps: MapConfig }) {
  const store = useTripStore();
  const desktop = useIsDesktop();
  const tripId = useTrip((s) => s.trip.id);
  const isMember = useTrip((s) => !s.shareToken);
  const selectedId = useTrip((s) => s.selectedBlockId);
  const needsCover = useTrip((s) => s.canEdit && s.cover === null);
  const cover = useTrip((s) => s.cover);
  const [tab, setTab] = useState<Tab>("plan");
  /** On phones: has the plan been scrolled past the banner, so the small bar should slide in? */
  const [scrolled, setScrolled] = useState(false);
  const scroller = useRef<HTMLElement>(null);
  /** Where the page was scrolled to when the phone switched to the map, to come back to the same spot. */
  const leftAt = useRef<{ tab: Tab; y: number } | null>(null);
  const views = useSectionViews();
  const markers = useMarkers(views);
  const stays = useStays();
  const routes = useSectionRoutes(views, markers, stays);
  const times = useTripTimeCtx();

  const fit = useCallback(() => store.setState((s) => ({ fitRequest: s.fitRequest + 1 })), [store]);
  // Phones scroll the page itself (so the browser's pull-to-refresh works); wide screens scroll the plan column.
  const show = (next: Tab) => {
    if (next === tab) return;
    if (desktop) {
      if (next !== "map") scroller.current?.scrollTo({ top: 0 });
    } else if (next === "map") {
      leftAt.current = { tab, y: window.scrollY };
    }
    const back = !desktop && tab === "map" && leftAt.current?.tab === next ? leftAt.current.y : 0;
    setTab(next);
    if (next === "map") fit();
    else if (!desktop) requestAnimationFrame(() => window.scrollTo({ top: back }));
  };

  useEffect(() => {
    if (desktop) return;
    const onScroll = () => setScrolled(window.scrollY > PAST_BANNER);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [desktop]);

  // A trip that has never had a photo looked up gets one from its name.
  useEffect(() => {
    if (!needsCover) return;
    let live = true;
    api<{ cover: TripCover | null }>(`/api/trips/${tripId}/cover`, { body: { action: "auto" } })
      .then((res) => {
        if (live && res.cover) store.getState().setCover(res.cover);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [needsCover, tripId, store]);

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
  const section = tab === "budget" ? "budget" : "plan";

  return (
    <RoutesContext.Provider value={routes}>
      <TimeProvider value={times}>
      <TripChrome>
        <TripBackdrop cover={cover} />
        <div className={cn("flex flex-col lg:h-dvh lg:overflow-hidden", tab === "map" ? "h-dvh overflow-hidden" : "min-h-dvh")}>
          {tab !== "plan" ? <TripTopBar /> : null}
          <div className="flex min-h-0 flex-1">
            <div className={cn("relative flex min-w-0 flex-col lg:w-[min(46%,40rem)] lg:shrink-0", !desktop && tab === "map" ? "hidden" : "flex-1 lg:flex-none")}>
              {tab === "plan" ? <TripTopBar floating shown={scrolled} /> : null}
              <main
                ref={scroller}
                className="min-h-0 flex-1 lg:overflow-y-auto lg:overscroll-contain"
              >
                <TripDesktopBar />
                <div className={cn(tab !== "plan" && "hidden lg:block")}>
                  <TripBanner />
                </div>
                <div className="sticky top-0 z-20 hidden px-5 pt-3.5 pb-2 backdrop-blur-xl lg:flex" role="tablist" aria-label="Trip sections">
                  <div className="flex gap-1 rounded-full bg-card p-[5px]">
                    {TABS.filter((t) => t.id !== "map").map((t) => {
                      const active = section === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => show(t.id)}
                          className={cn(
                            "h-10 rounded-full px-[22px] text-[15px] outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
                            active ? "bg-primary-soft font-bold text-primary-strong" : "font-semibold text-muted-foreground hover:text-foreground",
                          )}
                        >
                          {t.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
                {tab === "budget" ? <BudgetPanel /> : <PlanPanel views={views} markers={markers} />}
              </main>
            </div>

            <div className={cn("min-w-0 flex-1 lg:py-4 lg:pr-4", !mapVisible && "hidden")}>
              <div data-no-pull className="relative size-full overflow-hidden bg-secondary lg:rounded-3xl lg:border">
                <MapPanel markers={markers} stays={stays} config={maps} visible={mapVisible} />
                {markers.length > 1 ? (
                  <Button variant="secondary" size="icon" className="glass-blur absolute top-3 right-3 size-11 bg-card shadow-[0_2px_10px_rgb(27_39_56/0.18)] hover:bg-card" aria-label="Show all places" onClick={fit}>
                    <Maximize2 className="size-[18px]" />
                  </Button>
                ) : null}
                {desktop ? <PlaceDetails desktop number={numberOf} /> : null}
              </div>
            </div>
          </div>

          {!desktop ? <PlaceDetails desktop={false} number={numberOf} /> : null}

          {/* Phones: a small floating switcher, so the plan keeps the whole screen. */}
          <nav
            className="pointer-events-none fixed inset-x-0 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-30 flex justify-center lg:hidden"
            aria-label="Trip sections"
          >
            <div className="pointer-events-auto flex gap-0.5 glass-blur rounded-full border border-(--glass-line) bg-(--popover) p-1 shadow-[0_6px_24px_rgb(27_39_56/0.22)]">
              {TABS.map((t) => {
                const active = tab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    aria-current={active ? "page" : undefined}
                    onClick={() => show(t.id)}
                    className={cn(
                      "relative flex h-9 items-center justify-center gap-1.5 rounded-full px-3.5 text-[13px] outline-none transition-colors before:absolute before:-inset-y-1.5 before:inset-x-0 focus-visible:ring-3 focus-visible:ring-ring/50",
                      active ? "bg-primary font-bold text-primary-foreground" : "font-semibold text-muted-foreground",
                    )}
                  >
                    <t.icon className="size-4" />
                    {t.label}
                  </button>
                );
              })}
            </div>
          </nav>
        </div>
      </TripChrome>
      </TimeProvider>
    </RoutesContext.Provider>
  );
}
