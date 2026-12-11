import "server-only";
import type { OpeningPeriod, PlaceDetails, TravelMode } from "@/lib/trip/types";
import type { LatLng, MapsProvider, PlaceRecord, RouteLeg, Suggestion } from "./types";

/**
 * Google Maps Platform: Places API (New) and Routes API, called server-side so the key never
 * reaches the browser. Field masks are kept as narrow as each feature needs, because the
 * fields requested decide which billing tier a call lands in.
 */
const PLACES = "https://places.googleapis.com/v1";
const ROUTES = "https://routes.googleapis.com";

const DETAIL_FIELDS = [
  "id",
  "displayName",
  "formattedAddress",
  "location",
  "types",
  "rating",
  "userRatingCount",
  "websiteUri",
  "internationalPhoneNumber",
  "googleMapsUri",
  "regularOpeningHours",
  "photos",
].join(",");
const SEARCH_FIELDS = ["id", "displayName", "formattedAddress", "location", "types"].map((f) => `places.${f}`).join(",");

const MODE: Record<TravelMode, string> = { drive: "DRIVE", walk: "WALK", bicycle: "BICYCLE", transit: "TRANSIT" };

type GPlace = {
  id: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  location?: { latitude: number; longitude: number };
  types?: string[];
  rating?: number;
  userRatingCount?: number;
  websiteUri?: string;
  internationalPhoneNumber?: string;
  googleMapsUri?: string;
  regularOpeningHours?: { periods?: OpeningPeriod[]; weekdayDescriptions?: string[] };
  photos?: { name: string; authorAttributions?: { displayName?: string }[] }[];
};

function toRecord(p: GPlace, full: boolean): PlaceRecord {
  const details: PlaceDetails | null = full
    ? {
        rating: p.rating,
        ratingCount: p.userRatingCount,
        website: p.websiteUri,
        phone: p.internationalPhoneNumber,
        mapsUrl: p.googleMapsUri,
        types: p.types,
        periods: p.regularOpeningHours?.periods,
        weekdayText: p.regularOpeningHours?.weekdayDescriptions,
        photos: p.photos?.slice(0, 5).map((ph) => ({
          ref: ph.name,
          attribution: ph.authorAttributions?.[0]?.displayName,
        })),
      }
    : null;
  return {
    id: p.id,
    name: p.displayName?.text ?? "Unnamed place",
    address: p.formattedAddress ?? null,
    lat: p.location?.latitude ?? null,
    lng: p.location?.longitude ?? null,
    details,
  };
}

const waypoint = (p: LatLng) => ({ location: { latLng: { latitude: p.lat, longitude: p.lng } } });
const seconds = (d?: string) => (d ? Number.parseFloat(d) : 0);

export function googleProvider(key: string): MapsProvider {
  async function call<T>(url: string, init: { method?: string; body?: unknown; fieldMask?: string }): Promise<T> {
    const res = await fetch(url, {
      method: init.method ?? "GET",
      headers: {
        "X-Goog-Api-Key": key,
        ...(init.fieldMask ? { "X-Goog-FieldMask": init.fieldMask } : null),
        ...(init.body ? { "Content-Type": "application/json" } : null),
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`Google Maps request failed (${res.status}): ${text.slice(0, 300)}`);
    }
    return (await res.json()) as T;
  }

  async function routeOnce(points: LatLng[], mode: TravelMode): Promise<RouteLeg[]> {
    const data = await call<{
      routes?: { legs?: { distanceMeters?: number; duration?: string; polyline?: { encodedPolyline?: string } }[] }[];
    }>(`${ROUTES}/directions/v2:computeRoutes`, {
      method: "POST",
      fieldMask: "routes.legs.distanceMeters,routes.legs.duration,routes.legs.polyline.encodedPolyline",
      body: {
        origin: waypoint(points[0]),
        destination: waypoint(points[points.length - 1]),
        intermediates: points.slice(1, -1).map(waypoint),
        travelMode: MODE[mode],
      },
    });
    const legs = data.routes?.[0]?.legs;
    if (!legs || legs.length !== points.length - 1) throw new Error("No route found");
    return legs.map((l) => ({
      distanceMeters: l.distanceMeters ?? 0,
      durationSeconds: seconds(l.duration),
      polyline: l.polyline?.encodedPolyline ?? null,
    }));
  }

  return {
    id: "google",

    async autocomplete(query, { sessionToken, bias }): Promise<Suggestion[]> {
      const data = await call<{
        suggestions?: {
          placePrediction?: {
            placeId: string;
            text?: { text?: string };
            structuredFormat?: { mainText?: { text?: string }; secondaryText?: { text?: string } };
          };
        }[];
      }>(`${PLACES}/places:autocomplete`, {
        method: "POST",
        body: {
          input: query,
          sessionToken,
          ...(bias
            ? { locationBias: { circle: { center: { latitude: bias.lat, longitude: bias.lng }, radius: 50000 } } }
            : null),
        },
      });
      return (data.suggestions ?? []).flatMap((s) => {
        const p = s.placePrediction;
        if (!p) return [];
        return [
          {
            placeId: p.placeId,
            primary: p.structuredFormat?.mainText?.text ?? p.text?.text ?? "",
            secondary: p.structuredFormat?.secondaryText?.text ?? "",
          },
        ];
      });
    },

    async details(placeId, opts) {
      const qs = opts?.sessionToken ? `?sessionToken=${encodeURIComponent(opts.sessionToken)}` : "";
      try {
        const p = await call<GPlace>(`${PLACES}/places/${encodeURIComponent(placeId)}${qs}`, {
          fieldMask: DETAIL_FIELDS,
        });
        return toRecord(p, true);
      } catch (err) {
        if (String(err).includes("(404)")) return null;
        throw err;
      }
    },

    async textSearch(query, opts) {
      const data = await call<{ places?: GPlace[] }>(`${PLACES}/places:searchText`, {
        method: "POST",
        fieldMask: SEARCH_FIELDS,
        body: {
          textQuery: query,
          pageSize: opts?.limit ?? 3,
          ...(opts?.bias
            ? {
                locationBias: {
                  circle: { center: { latitude: opts.bias.lat, longitude: opts.bias.lng }, radius: 50000 },
                },
              }
            : null),
        },
      });
      return (data.places ?? []).map((p) => toRecord(p, false));
    },

    async photoUrl(ref, maxWidth) {
      if (!/^places\/[^/]+\/photos\/[^/]+$/.test(ref)) return null;
      try {
        const data = await call<{ photoUri?: string }>(
          `${PLACES}/${ref}/media?maxWidthPx=${Math.round(maxWidth)}&skipHttpRedirect=true`,
          {},
        );
        return data.photoUri ?? null;
      } catch {
        return null;
      }
    },

    async route(points, mode) {
      if (points.length < 2) return [];
      // Transit routing does not accept intermediate stops, so it is requested leg by leg.
      if (mode === "transit") {
        const legs: RouteLeg[] = [];
        for (let i = 0; i < points.length - 1; i++) legs.push(...(await routeOnce([points[i], points[i + 1]], mode)));
        return legs;
      }
      return routeOnce(points, mode);
    },

    async matrix(points, mode) {
      const data = await call<
        { originIndex: number; destinationIndex: number; duration?: string; condition?: string }[]
      >(`${ROUTES}/distanceMatrix/v2:computeRouteMatrix`, {
        method: "POST",
        fieldMask: "originIndex,destinationIndex,duration,condition",
        body: {
          origins: points.map((p) => ({ waypoint: waypoint(p) })),
          destinations: points.map((p) => ({ waypoint: waypoint(p) })),
          travelMode: MODE[mode],
        },
      });
      const m: (number | null)[][] = points.map(() => points.map(() => null));
      for (const el of data) {
        if (el.condition && el.condition !== "ROUTE_EXISTS") continue;
        m[el.originIndex][el.destinationIndex] = seconds(el.duration);
      }
      points.forEach((_, i) => (m[i][i] = 0));
      return m;
    },
  };
}
