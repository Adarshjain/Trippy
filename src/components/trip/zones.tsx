"use client";

import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { commonZone, NO_ZONES, type TimeCtx, type Where } from "@/lib/trip/zones";
import { useTrip } from "./store";

const TimeContext = createContext<TimeCtx>(NO_ZONES);
export const TimeProvider = TimeContext.Provider;
/** What is needed to show a trip time in the viewer's own time as well. */
export const useTimeCtx = () => useContext(TimeContext);

const never = () => () => {};
const deviceZoneNow = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    return null;
  }
};

type Lookup = (lat: number, lng: number) => string;

/**
 * Works out the viewer's zone and the zones of the trip's places. The table that maps a spot on the map to a zone
 * is only fetched after the page is up, so until then (and on the server) every time is shown once, as entered.
 */
export function useTripTimeCtx(): TimeCtx {
  const places = useTrip((s) => s.places);
  const deviceZone = useSyncExternalStore(never, deviceZoneNow, () => null);
  const [lookup, setLookup] = useState<Lookup | null>(null);

  useEffect(() => {
    let live = true;
    import("@photostructure/tz-lookup")
      .then((m) => {
        const fn = ((m as { default?: Lookup }).default ?? m) as Lookup;
        if (live) setLookup(() => fn);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  return useMemo(() => {
    if (!lookup || !deviceZone) return { ...NO_ZONES, deviceZone };
    const seen = new Map<string, string | null>();
    const zoneOf = (where: Where | null | undefined) => {
      if (!where) return null;
      const key = `${where.lat.toFixed(2)},${where.lng.toFixed(2)}`;
      if (!seen.has(key)) {
        try {
          seen.set(key, lookup(where.lat, where.lng));
        } catch {
          seen.set(key, null);
        }
      }
      return seen.get(key) ?? null;
    };
    const spots = Object.values(places).flatMap((p): Where[] => (p.lat !== null && p.lng !== null ? [{ lat: p.lat, lng: p.lng }] : []));
    return { deviceZone, zoneOf, tripZone: commonZone(spots, zoneOf) };
  }, [lookup, deviceZone, places]);
}
