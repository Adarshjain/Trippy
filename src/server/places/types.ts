import type { PlaceDetails, TravelMode } from "@/lib/trip/types";

export interface LatLng {
  lat: number;
  lng: number;
}

export interface Suggestion {
  placeId: string;
  primary: string;
  secondary: string;
}

export interface PlaceRecord {
  id: string;
  name: string;
  address: string | null;
  lat: number | null;
  lng: number | null;
  details: PlaceDetails | null;
}

/** How much to ask for about a place: "basic" is enough to put it on the map; "full" adds hours, rating, phone and website. */
export type PlaceLevel = "basic" | "full";

export interface RouteLeg {
  distanceMeters: number;
  durationSeconds: number;
  /** Encoded polyline (Google's algorithm, precision 5). */
  polyline: string | null;
}

/**
 * Everything the app needs from a maps vendor. Google is the real implementation;
 * the mock one lets the app run with no API key. To switch vendors, add another implementation.
 */
export interface MapsProvider {
  readonly id: "google" | "mock";
  autocomplete(query: string, opts: { sessionToken?: string; bias?: LatLng }): Promise<Suggestion[]>;
  /** `name`, when already known from the search suggestion, saves asking for it. Throws when the provider can't be asked. */
  details(placeId: string, opts?: { sessionToken?: string; level?: PlaceLevel; name?: string }): Promise<PlaceRecord | null>;
  /** Best matches for free text, e.g. "Senso-ji, Tokyo". */
  textSearch(query: string, opts?: { bias?: LatLng; limit?: number }): Promise<PlaceRecord[]>;
  /** A short-lived image URL for a stored photo reference, or null. */
  photoUrl(ref: string, maxWidth: number): Promise<string | null>;
  /** One leg per consecutive pair of points. */
  route(points: LatLng[], mode: TravelMode): Promise<RouteLeg[]>;
  /** Travel seconds from every point to every other point; null where no route exists. */
  matrix(points: LatLng[], mode: TravelMode): Promise<(number | null)[][]>;
}
