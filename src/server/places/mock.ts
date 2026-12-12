import "server-only";
import { encodePolyline, haversineMeters } from "@/lib/geo";
import type { OpeningPeriod, TravelMode } from "@/lib/trip/types";
import type { MapsProvider, PlaceRecord } from "./types";

/**
 * Demo data so the app runs with no API key. A small fixed set of well-known places,
 * straight-line routes and rough travel times. Not for real trip planning.
 */
const daily = (openH: number, closeH: number, closedDays: number[] = []): OpeningPeriod[] =>
  [0, 1, 2, 3, 4, 5, 6]
    .filter((d) => !closedDays.includes(d))
    .map((d) => ({ open: { day: d, hour: openH, minute: 0 }, close: { day: d, hour: closeH, minute: 0 } }));

type Seed = [id: string, name: string, address: string, lat: number, lng: number, rating: number, periods?: OpeningPeriod[]];

const SEEDS: Seed[] = [
  ["eiffel", "Eiffel Tower", "Av. Gustave Eiffel, 75007 Paris, France", 48.8584, 2.2945, 4.7, daily(9, 23)],
  ["louvre", "Louvre Museum", "75001 Paris, France", 48.8606, 2.3376, 4.7, daily(9, 18, [2])],
  ["orsay", "Musée d'Orsay", "Esplanade Valéry Giscard d'Estaing, 75007 Paris, France", 48.86, 2.3266, 4.8, daily(9, 18, [1])],
  ["notredame", "Notre-Dame Cathedral", "6 Parvis Notre-Dame, 75004 Paris, France", 48.853, 2.3499, 4.7, daily(8, 19)],
  ["sacrecoeur", "Sacré-Cœur Basilica", "35 Rue du Chevalier de la Barre, 75018 Paris, France", 48.8867, 2.3431, 4.8, daily(6, 22)],
  ["arc", "Arc de Triomphe", "Pl. Charles de Gaulle, 75008 Paris, France", 48.8738, 2.295, 4.7, daily(10, 22)],
  ["luxembourg", "Luxembourg Gardens", "75006 Paris, France", 48.8462, 2.3372, 4.7, daily(8, 20)],
  ["versailles", "Palace of Versailles", "Place d'Armes, 78000 Versailles, France", 48.8049, 2.1204, 4.6, daily(9, 18, [1])],
  ["marais", "Le Marais", "75004 Paris, France", 48.8592, 2.3622, 4.6],
  ["saintechapelle", "Sainte-Chapelle", "10 Bd du Palais, 75001 Paris, France", 48.8554, 2.345, 4.7, daily(9, 17)],
  ["sensoji", "Sensō-ji", "2 Chome-3-1 Asakusa, Taito City, Tokyo, Japan", 35.7148, 139.7967, 4.5, daily(6, 17)],
  ["shibuya", "Shibuya Crossing", "Shibuya City, Tokyo, Japan", 35.6595, 139.7005, 4.5],
  ["meiji", "Meiji Jingu", "1-1 Yoyogikamizonocho, Shibuya City, Tokyo, Japan", 35.6764, 139.6993, 4.6, daily(6, 17)],
  ["skytree", "Tokyo Skytree", "1 Chome-1-2 Oshiage, Sumida City, Tokyo, Japan", 35.7101, 139.8107, 4.4, daily(10, 21)],
  ["tsukiji", "Tsukiji Outer Market", "4 Chome-16-2 Tsukiji, Chuo City, Tokyo, Japan", 35.6655, 139.7707, 4.2, daily(5, 14, [0, 3])],
  ["teamlab", "teamLab Planets", "6 Chome-1-16 Toyosu, Koto City, Tokyo, Japan", 35.6491, 139.7898, 4.6, daily(9, 22)],
  ["uenopark", "Ueno Park", "Uenokoen, Taito City, Tokyo, Japan", 35.7148, 139.7745, 4.3, daily(5, 23)],
  ["shinjukugyoen", "Shinjuku Gyoen National Garden", "11 Naitomachi, Shinjuku City, Tokyo, Japan", 35.6852, 139.71, 4.6, daily(9, 16, [1])],
  ["britishmuseum", "British Museum", "Great Russell St, London WC1B 3DG, UK", 51.5194, -0.127, 4.7, daily(10, 17)],
  ["towerbridge", "Tower Bridge", "Tower Bridge Rd, London SE1 2UP, UK", 51.5055, -0.0754, 4.8, daily(9, 18)],
  ["borough", "Borough Market", "8 Southwark St, London SE1 1TL, UK", 51.5055, -0.091, 4.6, daily(10, 17, [1])],
  ["hydepark", "Hyde Park", "London W2 2UH, UK", 51.5073, -0.1657, 4.7, daily(5, 23)],
  ["gateway", "Gateway of India", "Apollo Bandar, Colaba, Mumbai, Maharashtra, India", 18.922, 72.8347, 4.6],
  ["tajmahal", "Taj Mahal", "Dharmapuri, Forest Colony, Tajganj, Agra, Uttar Pradesh, India", 27.1751, 78.0421, 4.6, daily(6, 18, [5])],
];

const RECORDS: PlaceRecord[] = SEEDS.map(([id, name, address, lat, lng, rating, periods]) => ({
  id: `mock:${id}`,
  name,
  address,
  lat,
  lng,
  details: {
    rating,
    ratingCount: 1000,
    mapsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(name)}`,
    periods,
    types: ["tourist_attraction"],
  },
}));

const SPEED_KMH: Record<TravelMode, number> = { drive: 32, walk: 4.8, bicycle: 14, transit: 20 };
const norm = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

export function mockProvider(): MapsProvider {
  const search = (query: string) => {
    const q = norm(query.split(",")[0].trim());
    if (!q) return [];
    return RECORDS.filter((r) => norm(r.name).includes(q) || norm(r.address ?? "").includes(q));
  };
  const travel = (a: { lat: number; lng: number }, b: { lat: number; lng: number }, mode: TravelMode) => {
    const meters = haversineMeters(a, b) * 1.3;
    return { meters, secs: (meters / 1000 / SPEED_KMH[mode]) * 3600 };
  };
  return {
    id: "mock",
    async autocomplete(query) {
      return search(query)
        .slice(0, 6)
        .map((r) => ({ placeId: r.id, primary: r.name, secondary: r.address ?? "" }));
    },
    async details(placeId) {
      const rec = RECORDS.find((r) => r.id === placeId);
      return rec ? { ...rec, details: { ...rec.details, fullAt: new Date().toISOString() } } : null;
    },
    async textSearch(query, opts) {
      return search(query).slice(0, opts?.limit ?? 3);
    },
    async photoUrl() {
      return null;
    },
    async route(points, mode) {
      return points.slice(1).map((p, i) => {
        const t = travel(points[i], p, mode);
        return { distanceMeters: t.meters, durationSeconds: t.secs, polyline: encodePolyline([points[i], p]) };
      });
    },
    async matrix(points, mode) {
      return points.map((a) => points.map((b) => (a === b ? 0 : travel(a, b, mode).secs)));
    },
  };
}
