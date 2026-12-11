"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/lib/client/http";
import { blocksOf, sortedSections } from "@/lib/trip/ops";
import type { Block, PlaceData, PlaceInfo, Section, TravelMode } from "@/lib/trip/types";
import { useTrip, type TripState } from "./store";

export interface Located {
  name: string;
  address: string | null;
  lat: number | null;
  lng: number | null;
  place: PlaceInfo | null;
}

/** Display data for a place block: from the places cache when it has a provider id, else what the user typed. */
export function locate(block: Block, places: Record<string, PlaceInfo>): Located {
  const data = block.data as PlaceData;
  const place = data.placeId ? (places[data.placeId] ?? null) : null;
  if (place) return { name: place.name, address: place.address, lat: place.lat, lng: place.lng, place };
  const c = data.custom;
  return { name: c?.name ?? "Unknown place", address: c?.address ?? null, lat: c?.lat ?? null, lng: c?.lng ?? null, place: null };
}

export interface Marker {
  blockId: string;
  sectionId: string;
  color: string;
  label: string;
  name: string;
  lat: number;
  lng: number;
}

export interface SectionView {
  section: Section;
  blocks: Block[];
  /** Number shown on each place block's pin, by block id. */
  numbers: Record<string, number>;
}

export function useSectionViews(): SectionView[] {
  const sections = useTrip((s) => s.sections);
  const blocks = useTrip((s) => s.blocks);
  return useMemo(
    () =>
      sortedSections(sections).map((section) => {
        const list = blocksOf(blocks, section.id);
        const numbers: Record<string, number> = {};
        let n = 0;
        for (const b of list) if (b.type === "place") numbers[b.id] = ++n;
        return { section, blocks: list, numbers };
      }),
    [sections, blocks],
  );
}

export function useMarkers(views: SectionView[]): Marker[] {
  const places = useTrip((s) => s.places);
  return useMemo(() => {
    const out: Marker[] = [];
    for (const { section, blocks, numbers } of views) {
      for (const b of blocks) {
        if (b.type !== "place") continue;
        const loc = locate(b, places);
        if (loc.lat === null || loc.lng === null) continue;
        out.push({
          blockId: b.id,
          sectionId: section.id,
          color: section.color,
          label: String(numbers[b.id]),
          name: loc.name,
          lat: loc.lat,
          lng: loc.lng,
        });
      }
    }
    return out;
  }, [views, places]);
}

// ---------------------------------------------------------------- routes

export interface Leg {
  distanceMeters: number;
  durationSeconds: number;
  polyline: string | null;
}
export interface SectionRoute {
  /** Leg that arrives at a block, by that block's id. */
  legTo: Record<string, Leg>;
  legs: Leg[];
  mode: TravelMode;
  color: string;
}
export const RoutesContext = createContext<Record<string, SectionRoute>>({});
export const useRoutes = () => useContext(RoutesContext);

const routeCache = new Map<string, Leg[] | null>();

/** Travel legs for every day section with two or more located stops. Fetched lazily and cached per stop sequence. */
export function useSectionRoutes(views: SectionView[], markers: Marker[]): Record<string, SectionRoute> {
  const tripId = useTrip((s) => s.trip.id);
  const shareToken = useTrip((s) => s.shareToken);
  const [, bump] = useState(0);
  const pending = useRef(new Set<string>());

  const wanted = useMemo(() => {
    const bySection = new Map<string, Marker[]>();
    for (const m of markers) bySection.set(m.sectionId, [...(bySection.get(m.sectionId) ?? []), m]);
    return views
      .filter((v) => v.section.kind === "day" && (bySection.get(v.section.id)?.length ?? 0) >= 2)
      .map((v) => {
        const stops = bySection.get(v.section.id)!.slice(0, 25);
        const key = `${v.section.travelMode}|${stops.map((s) => `${s.lat.toFixed(5)},${s.lng.toFixed(5)}`).join(";")}`;
        return { section: v.section, stops, key };
      });
  }, [views, markers]);

  useEffect(() => {
    const missing = wanted.filter((w) => !routeCache.has(w.key) && !pending.current.has(w.key));
    if (!missing.length) return;
    // Wait for edits to settle (dragging, typing) before asking for routes.
    const timer = setTimeout(() => {
      for (const w of missing) {
        pending.current.add(w.key);
        api<{ legs: Leg[] | null }>(`/api/trips/${tripId}/route${shareToken ? `?share=${encodeURIComponent(shareToken)}` : ""}`, {
          body: { points: w.stops.map((s) => ({ lat: s.lat, lng: s.lng })), mode: w.section.travelMode },
        })
          .then((r) => routeCache.set(w.key, r.legs))
          .catch(() => routeCache.set(w.key, null))
          .finally(() => {
            pending.current.delete(w.key);
            bump((n) => n + 1);
          });
      }
    }, 700);
    return () => clearTimeout(timer);
  }, [wanted, tripId, shareToken]);

  const result: Record<string, SectionRoute> = {};
  for (const w of wanted) {
    const legs = routeCache.get(w.key);
    if (!legs || legs.length !== w.stops.length - 1) continue;
    const legTo: Record<string, Leg> = {};
    legs.forEach((leg, i) => (legTo[w.stops[i + 1].blockId] = leg));
    result[w.section.id] = { legTo, legs, mode: w.section.travelMode, color: w.section.color };
  }
  return result;
}

/** May the current user change this block? Editors always; suggesters only their own pending suggestions. */
export function canEditBlock(s: Pick<TripState, "canEdit" | "role" | "userId" | "shareToken">, block: Block) {
  if (s.canEdit) return true;
  return !s.shareToken && s.role === "suggest" && block.createdBy === s.userId && block.data.suggested === true;
}
