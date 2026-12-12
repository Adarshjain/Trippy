"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/lib/client/http";
import { blocksOf, sortedSections } from "@/lib/trip/ops";
import type { Point } from "@/lib/geo";
import { travelRuns } from "@/lib/trip/travel";
import { isTravelMode, type Block, type LodgingData, type PlaceData, type PlaceInfo, type Section, type TransitData, type TravelMode } from "@/lib/trip/types";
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
  /** Set when this stop is reached another way than the rest of its day. */
  arriveBy: TravelMode | null;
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
          arriveBy: isTravelMode(b.data.arriveBy) ? b.data.arriveBy : null,
        });
      }
    }
    return out;
  }, [views, places]);
}

// ---------------------------------------------------------------- stays

/** A hotel or other stay that has a spot on the map. Bus, train and boat stops picked from the place search are drawn the same way. */
export interface Stay {
  /** Unique on the map: a ride has two stops on one booking. */
  key: string;
  /** "stay" for somewhere you sleep; otherwise the kind of ride that stops here. */
  kind: "stay" | "train" | "bus" | "ferry" | "cruise";
  blockId: string;
  name: string;
  lat: number;
  lng: number;
  checkIn: string | null;
  checkOut: string | null;
}

export function useStays(): Stay[] {
  const blocks = useTrip((s) => s.blocks);
  const places = useTrip((s) => s.places);
  return useMemo(
    () =>
      blocks.flatMap((b): Stay[] => {
        if (b.type === "train" || b.type === "bus" || b.type === "ferry" || b.type === "cruise") {
          const d = b.data as TransitData;
          const kind = b.type;
          return ([["from", d.fromPlaceId, d.from], ["to", d.toPlaceId, d.to]] as const).flatMap(([end, id, name]): Stay[] => {
            const p = id ? places[id] : null;
            if (!p || p.lat === null || p.lng === null) return [];
            // No dates: a stop never counts as where a day starts or ends.
            return [{ key: `${b.id}:${end}`, kind, blockId: b.id, name: name || p.name, lat: p.lat, lng: p.lng, checkIn: null, checkOut: null }];
          });
        }
        if (b.type !== "lodging") return [];
        const d = b.data as LodgingData;
        const p = d.placeId ? places[d.placeId] : null;
        if (!p || p.lat === null || p.lng === null) return [];
        return [{ key: b.id, kind: "stay", blockId: b.id, name: d.name || p.name, lat: p.lat, lng: p.lng, checkIn: d.checkIn ?? null, checkOut: d.checkOut ?? null }];
      }),
    [blocks, places],
  );
}

/** Where a day starts from (the stay you woke up in) and where it ends (the stay you sleep in that night). */
export function staysForDay(stays: Stay[], date: string | null): { start: Stay | null; end: Stay | null } {
  if (!date) return { start: null, end: null };
  const dated = stays.filter((s): s is Stay & { checkIn: string; checkOut: string } => Boolean(s.checkIn && s.checkOut));
  return {
    start: dated.find((s) => s.checkIn < date && date <= s.checkOut) ?? null,
    end: dated.find((s) => s.checkIn <= date && date < s.checkOut) ?? null,
  };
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
  /** Google Maps directions for that same leg, by block id. */
  linkTo: Record<string, string>;
  /** How that leg is travelled, by block id: the stop's own choice, or the day's. */
  modeTo: Record<string, TravelMode>;
  /** The first stop of the day, which the leg from the starting stay arrives at. */
  firstStopId: string | null;
  legs: Leg[];
  /** Every point the day passes through, in order: the stay it starts from, the stops, the stay it ends at. */
  points: Point[];
  start: Stay | null;
  end: Stay | null;
  /** The last leg, from the final stop to where the night is spent. */
  endLeg: Leg | null;
  endLink: string | null;
  totalSeconds: number;
  totalMeters: number;
  mode: TravelMode;
  color: string;
}
export const RoutesContext = createContext<Record<string, SectionRoute>>({});
export const useRoutes = () => useContext(RoutesContext);

const GOOGLE_MODE: Record<TravelMode, string> = { drive: "driving", walk: "walking", bicycle: "bicycling", transit: "transit" };
const coord = (p: Point) => `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;

/** A Google Maps directions link through the given points (Google accepts up to 9 stops in between). */
export function directionsUrl(points: Point[], mode: TravelMode): string | null {
  if (points.length < 2) return null;
  const params = new URLSearchParams({ api: "1", origin: coord(points[0]), destination: coord(points[points.length - 1]), travelmode: GOOGLE_MODE[mode] });
  const between = points.slice(1, -1).slice(0, 9);
  if (between.length) params.set("waypoints", between.map(coord).join("|"));
  return `https://www.google.com/maps/dir/?${params}`;
}

const routeCache = new Map<string, Leg[] | null>();

/**
 * Travel legs for every day with stops on the map. A day starts from the stay you woke up in and ends at the one
 * you sleep in, when those are known. Fetched lazily and cached per sequence of points.
 */
export function useSectionRoutes(views: SectionView[], markers: Marker[], stays: Stay[]): Record<string, SectionRoute> {
  const tripId = useTrip((s) => s.trip.id);
  const shareToken = useTrip((s) => s.shareToken);
  const [, bump] = useState(0);
  const pending = useRef(new Set<string>());

  const wanted = useMemo(() => {
    const bySection = new Map<string, Marker[]>();
    for (const m of markers) bySection.set(m.sectionId, [...(bySection.get(m.sectionId) ?? []), m]);
    return views.flatMap((v) => {
      const stops = (bySection.get(v.section.id) ?? []).slice(0, 23);
      if (v.section.kind !== "day" || !stops.length) return [];
      const { start, end } = staysForDay(stays, v.section.date);
      const points: Point[] = [...(start ? [start] : []), ...stops, ...(end ? [end] : [])].map((p) => ({ lat: p.lat, lng: p.lng }));
      if (points.length < 2) return [];
      // Leg i arrives at point i + 1. A stop can say how it is reached; the ride back to the stay follows the day.
      const offset = start ? 1 : 0;
      const modes = points.slice(1).map((_, i) => stops[i + 1 - offset]?.arriveBy ?? v.section.travelMode);
      return [{ section: v.section, stops, start, end, points, modes, runs: travelRuns(points, modes) }];
    });
  }, [views, markers, stays]);

  useEffect(() => {
    const missing = [...new Map(wanted.flatMap((w) => w.runs).map((r) => [r.key, r])).values()].filter((r) => !routeCache.has(r.key) && !pending.current.has(r.key));
    if (!missing.length) return;
    // Wait for edits to settle (dragging, typing) before asking for routes.
    const timer = setTimeout(() => {
      for (const w of missing) {
        pending.current.add(w.key);
        api<{ legs: Leg[] | null }>(`/api/trips/${tripId}/route${shareToken ? `?share=${encodeURIComponent(shareToken)}` : ""}`, {
          body: { points: w.points, mode: w.mode },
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
    const parts = w.runs.map((r) => routeCache.get(r.key));
    if (parts.some((p, i) => !p || p.length !== w.runs[i].points.length - 1)) continue;
    const legs = parts.flatMap((p) => p ?? []);
    const mode = w.section.travelMode;
    const offset = w.start ? 1 : 0;
    const legTo: Record<string, Leg> = {};
    const linkTo: Record<string, string> = {};
    const modeTo: Record<string, TravelMode> = {};
    w.stops.forEach((stop, i) => {
      const at = i + offset;
      if (at === 0) return;
      legTo[stop.blockId] = legs[at - 1];
      modeTo[stop.blockId] = w.modes[at - 1];
      const link = directionsUrl([w.points[at - 1], w.points[at]], w.modes[at - 1]);
      if (link) linkTo[stop.blockId] = link;
    });
    result[w.section.id] = {
      legTo,
      linkTo,
      modeTo,
      firstStopId: w.stops[0]?.blockId ?? null,
      legs,
      points: w.points,
      start: w.start,
      end: w.end,
      endLeg: w.end ? legs[legs.length - 1] : null,
      endLink: w.end ? directionsUrl(w.points.slice(-2), mode) : null,
      totalSeconds: legs.reduce((n, l) => n + l.durationSeconds, 0),
      totalMeters: legs.reduce((n, l) => n + l.distanceMeters, 0),
      mode,
      color: w.section.color,
    };
  }
  return result;
}

/** May the current user change this block? Editors always; suggesters only their own pending suggestions. */
export function canEditBlock(s: Pick<TripState, "canEdit" | "role" | "userId" | "shareToken">, block: Block) {
  if (s.canEdit) return true;
  return !s.shareToken && s.role === "suggest" && block.createdBy === s.userId && block.data.suggested === true;
}
