"use client";

import { useEffect, useMemo, useState } from "react";
import { AdvancedMarker, APIProvider, ColorScheme, Map as GoogleMap, Polyline, useMap } from "@vis.gl/react-google-maps";
import { BedDouble, Bus, Layers, Loader2, LocateFixed, MapPin, Plus, Ship, Star, TrainFront, X } from "lucide-react";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { decodePolyline, type Point } from "@/lib/geo";
import { blocksOf, positionAtEnd, sortedSections } from "@/lib/trip/ops";
import type { PlaceInfo, Section } from "@/lib/trip/types";
import { sectionLabel } from "./blocks";
import { useRoutes, type Marker, type Stay } from "./derived";
import { PlaceSearch } from "./place-search";
import { newId, useTrip, useTripStore } from "./store";

export interface MapConfig {
  browserKey: string | null;
  mapId: string | null;
}

interface Line {
  id: string;
  color: string;
  path: Point[];
}

function useLines(): Line[] {
  const routes = useRoutes();
  return useMemo(() => {
    const lines: Line[] = [];
    for (const [sectionId, route] of Object.entries(routes)) {
      const stops = route.points;
      route.legs.forEach((leg, i) => {
        const path = leg.polyline ? decodePolyline(leg.polyline) : stops[i] && stops[i + 1] ? [stops[i], stops[i + 1]] : [];
        if (path.length > 1) lines.push({ id: `${sectionId}:${i}`, color: route.color, path });
      });
    }
    return lines;
  }, [routes]);
}

/** The trip map: Google Maps when a browser key is configured, otherwise a simple sketch of the stops. */
export function MapPanel({ markers, stays, config, visible }: { markers: Marker[]; stays: Stay[]; config: MapConfig; visible: boolean }) {
  const lines = useLines();
  return config.browserKey ? (
    <APIProvider apiKey={config.browserKey}>
      <GoogleView markers={markers} stays={stays} lines={lines} mapId={config.mapId} visible={visible} />
    </APIProvider>
  ) : (
    <SketchMap markers={markers} stays={stays} lines={lines} />
  );
}

/** Where you are staying: a bed in a dark circle, so it reads apart from the numbered stops. */
function StayPin({ kind }: { kind: Stay["kind"] }) {
  const Icon = kind === "stay" ? BedDouble : kind === "bus" ? Bus : kind === "train" ? TrainFront : Ship;
  return (
    <span className="grid size-7 place-items-center rounded-full bg-foreground text-background shadow-md ring-2 ring-white">
      <Icon className="size-4" />
    </span>
  );
}

function Pin({ marker, selected }: { marker: Marker; selected: boolean }) {
  return (
    <span
      className={cn(
        "grid place-items-center rounded-full font-semibold text-white tabular-nums shadow-md ring-2 ring-white transition-transform",
        selected ? "size-9 text-sm" : "size-7 text-xs",
      )}
      style={{ backgroundColor: marker.color }}
    >
      {marker.label}
    </span>
  );
}

function GoogleView({ markers, stays, lines, mapId, visible }: { markers: Marker[]; stays: Stay[]; lines: Line[]; mapId: string | null; visible: boolean }) {
  const { resolvedTheme } = useTheme();
  const selectedId = useTrip((s) => s.selectedBlockId);
  const select = useTrip((s) => s.select);
  const [satellite, setSatellite] = useState(false);
  const [me, setMe] = useState<Point | null>(null);
  /** A place looked up from the map's search box, not on the plan (yet). */
  const [found, setFound] = useState<PlaceInfo | null>(null);
  const canSearch = useTrip((s) => !s.shareToken);
  // Place details take the same corner, so the search result steps aside while a stop is open.
  const result = selectedId ? null : found;
  const first = markers[0] ?? stays[0];
  return (
    <div className="relative size-full">
      <GoogleMap
        // The colour scheme can only be set when the map is created.
        key={resolvedTheme}
        mapId={mapId ?? "DEMO_MAP_ID"}
        colorScheme={resolvedTheme === "dark" ? ColorScheme.DARK : ColorScheme.LIGHT}
        defaultCenter={first ? { lat: first.lat, lng: first.lng } : { lat: 20, lng: 0 }}
        defaultZoom={first ? 12 : 2}
        mapTypeId={satellite ? "hybrid" : "roadmap"}
        gestureHandling="greedy"
        disableDefaultUI
        zoomControl
        clickableIcons={false}
        onClick={() => select(null)}
        className="size-full"
      >
        {lines.map((l) => (
          <Polyline key={l.id} path={l.path} strokeColor={l.color} strokeOpacity={0.85} strokeWeight={4} />
        ))}
        {markers.map((m) => (
          <AdvancedMarker
            key={m.blockId}
            position={{ lat: m.lat, lng: m.lng }}
            title={m.name}
            zIndex={m.blockId === selectedId ? 1000 : undefined}
            onClick={() => select(m.blockId)}
          >
            <Pin marker={m} selected={m.blockId === selectedId} />
          </AdvancedMarker>
        ))}
        {stays.map((s) => (
          <AdvancedMarker key={s.key} position={{ lat: s.lat, lng: s.lng }} title={s.name} zIndex={500}>
            <StayPin kind={s.kind} />
          </AdvancedMarker>
        ))}
        {me ? (
          <AdvancedMarker position={me} title="You are here" zIndex={900}>
            <span className="block size-4 rounded-full bg-[#1a73e8] shadow-[0_0_0_6px_rgb(26_115_232/0.25)] ring-2 ring-white" />
          </AdvancedMarker>
        ) : null}
        {result && result.lat !== null && result.lng !== null ? (
          <AdvancedMarker position={{ lat: result.lat, lng: result.lng }} title={result.name} zIndex={950}>
            <span className="grid size-9 place-items-center rounded-full bg-coral-strong text-white shadow-md ring-2 ring-white">
              <MapPin className="size-5" />
            </span>
          </AdvancedMarker>
        ) : null}
        {canSearch ? (
          <MapSearch
            onFound={(p) => {
              select(null);
              setFound(p);
            }}
          />
        ) : null}
        {result ? <FoundCard place={result} onClose={() => setFound(null)} /> : null}
        <Camera markers={markers} stays={stays} visible={visible} />
        <MapTools satellite={satellite} onSatellite={() => setSatellite((v) => !v)} onLocated={setMe} />
      </GoogleMap>
    </div>
  );
}

/** Look a place up without adding it: the map moves there and offers to put it on a day or a list. */
function MapSearch({ onFound }: { onFound: (place: PlaceInfo) => void }) {
  const map = useMap();
  const [center, setCenter] = useState<Point | null>(null);
  useEffect(() => {
    if (!map) return;
    const listener = map.addListener("idle", () => {
      const c = map.getCenter();
      if (c) setCenter({ lat: c.lat(), lng: c.lng() });
    });
    return () => listener.remove();
  }, [map]);
  return (
    <PlaceSearch
      search
      placeholder="Search the map"
      bias={center}
      className="absolute top-3 right-[68px] left-3 isolate max-w-sm rounded-full bg-(--popover) before:absolute before:inset-0 before:-z-10 before:rounded-full before:backdrop-blur-xl before:backdrop-saturate-150 shadow-[0_2px_10px_rgb(27_39_56/0.18)]"
      onPick={(picked) => {
        if (!("place" in picked)) return;
        const { lat, lng } = picked.place;
        if (lat === null || lng === null) {
          toast.error("That place has no spot on the map.");
          return;
        }
        onFound(picked.place);
        map?.panTo({ lat, lng });
        if ((map?.getZoom() ?? 0) < 14) map?.setZoom(15);
      }}
    />
  );
}

/** What the search found, with a way to put it on the plan. */
function FoundCard({ place, onClose }: { place: PlaceInfo; onClose: () => void }) {
  const store = useTripStore();
  const dispatch = useTrip((s) => s.dispatch);
  const mergePlaces = useTrip((s) => s.mergePlaces);
  const canContribute = useTrip((s) => s.canContribute);
  const suggesting = useTrip((s) => s.role === "suggest");
  const sections = useTrip((s) => s.sections);
  const ordered = useMemo(() => {
    const all = sortedSections(sections);
    return [...all.filter((s) => s.kind === "day"), ...all.filter((s) => s.kind === "list")];
  }, [sections]);
  const rating = place.details?.rating;

  const addTo = (section: Section) => {
    const s = store.getState();
    mergePlaces({ [place.id]: place });
    dispatch([
      {
        t: "block.create",
        block: {
          id: newId(),
          sectionId: section.id,
          type: "place",
          position: positionAtEnd(blocksOf(s.blocks, section.id)),
          data: suggesting ? { placeId: place.id, suggested: true } : { placeId: place.id },
          createdBy: s.userId,
        },
      },
    ]);
    toast.success(`${suggesting ? "Suggested for" : "Added to"} ${sectionLabel(section)}`);
    onClose();
  };

  return (
    <aside
      aria-label="Search result"
      className="absolute inset-x-3 bottom-20 z-10 flex items-center gap-3 rounded-2xl border bg-popover p-3 text-popover-foreground shadow-xl lg:right-auto lg:bottom-4 lg:left-4 lg:w-[22rem]"
    >
      <div className="min-w-0 flex-1">
        <p className="truncate font-heading text-base leading-tight font-semibold">{place.name}</p>
        <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[13px] text-muted-foreground">
          {rating ? (
            <span className="inline-flex shrink-0 items-center gap-0.5 font-medium text-foreground">
              <Star className="size-3 fill-amber-400 text-amber-400" /> {rating.toFixed(1)}
            </span>
          ) : null}
          <span className="truncate">{place.address ?? "No address listed"}</span>
        </p>
      </div>
      {canContribute && ordered.length ? (
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button className="h-10 shrink-0 gap-1 rounded-full px-3.5" />}>
            <Plus className="size-4" /> {suggesting ? "Suggest" : "Add"}
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="end" className="max-h-72 w-60 overflow-y-auto">
            <DropdownMenuGroup>
              <DropdownMenuLabel>{suggesting ? "Suggest for" : "Add to"}</DropdownMenuLabel>
              {ordered.map((s) => (
                <DropdownMenuItem key={s.id} onClick={() => addTo(s)}>
                  <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: s.color }} />
                  <span className="truncate">{sectionLabel(s)}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      <Button variant="ghost" size="icon" className="size-10 shrink-0 text-muted-foreground" aria-label="Close search result" onClick={onClose}>
        <X className="size-[18px]" />
      </Button>
    </aside>
  );
}

const toolButton = "glass-blur size-11 bg-card shadow-[0_2px_10px_rgb(27_39_56/0.18)] hover:bg-card";

/** Satellite view and "where am I", stacked under the fit-all button. */
function MapTools({ satellite, onSatellite, onLocated }: { satellite: boolean; onSatellite: () => void; onLocated: (p: Point) => void }) {
  const map = useMap();
  const [locating, setLocating] = useState(false);
  const locate = () => {
    if (!navigator.geolocation) {
      toast.error("This browser can't share your location.");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const p = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        onLocated(p);
        map?.panTo(p);
        if ((map?.getZoom() ?? 0) < 14) map?.setZoom(15);
        setLocating(false);
      },
      () => {
        toast.error("Couldn't get your location. Check that location access is allowed for this site.");
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 },
    );
  };
  return (
    <div className="absolute top-[68px] right-3 flex flex-col gap-2">
      <Button variant="secondary" size="icon" className={cn(toolButton, satellite && "text-primary-strong")} aria-label="Satellite view" aria-pressed={satellite} onClick={onSatellite}>
        <Layers className="size-[18px]" />
      </Button>
      <Button variant="secondary" size="icon" className={toolButton} aria-label="Show where I am" disabled={locating} onClick={locate}>
        {locating ? <Loader2 className="size-[18px] animate-spin" /> : <LocateFixed className="size-[18px]" />}
      </Button>
    </div>
  );
}

/** Keeps the camera useful: fit everything on load and on request, pan to the selected stop. */
function Camera({ markers, stays, visible }: { markers: Marker[]; stays: Stay[]; visible: boolean }) {
  const map = useMap();
  const fitRequest = useTrip((s) => s.fitRequest);
  const selectedId = useTrip((s) => s.selectedBlockId);
  const count = markers.length + stays.length;

  useEffect(() => {
    const all: Point[] = [...markers, ...stays];
    if (!map || !visible || !all.length) return;
    if (all.length === 1) {
      map.setCenter({ lat: all[0].lat, lng: all[0].lng });
      map.setZoom(14);
      return;
    }
    const bounds = new google.maps.LatLngBounds();
    for (const m of all) bounds.extend({ lat: m.lat, lng: m.lng });
    map.fitBounds(bounds, 56);
    // Re-fit when stops are added or removed, or when asked; not on every re-render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, visible, count, fitRequest]);

  useEffect(() => {
    if (!map || !selectedId) return;
    const m = markers.find((x) => x.blockId === selectedId);
    if (m) map.panTo({ lat: m.lat, lng: m.lng });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, selectedId]);

  return null;
}

const W = 1000;
const H = 1000;
const PAD = 90;

/** A plain drawing of the stops and routes, used when no Google Maps key is set. Not a real map. */
function SketchMap({ markers, stays, lines }: { markers: Marker[]; stays: Stay[]; lines: Line[] }) {
  const selectedId = useTrip((s) => s.selectedBlockId);
  const select = useTrip((s) => s.select);

  const project = useMemo(() => {
    const pts: Point[] = [...markers, ...stays, ...lines.flatMap((l) => l.path)];
    if (!pts.length) return null;
    const midLat = pts.reduce((a, p) => a + p.lat, 0) / pts.length;
    const kx = Math.cos((midLat * Math.PI) / 180);
    const xs = pts.map((p) => p.lng * kx);
    const ys = pts.map((p) => p.lat);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const span = Math.max(maxX - minX, maxY - minY, 0.002);
    const scale = (W - PAD * 2) / span;
    const offX = (W - (maxX - minX) * scale) / 2;
    const offY = (H - (maxY - minY) * scale) / 2;
    return (p: Point) => ({ x: offX + (p.lng * kx - minX) * scale, y: H - offY - (p.lat - minY) * scale });
  }, [markers, stays, lines]);

  return (
    <div className="relative size-full bg-muted/40">
      {project ? (
        <svg viewBox={`0 0 ${W} ${H}`} className="size-full" role="group" aria-label="Sketch of the stops on this trip" onClick={() => select(null)}>
          {lines.map((l) => (
            <polyline
              key={l.id}
              points={l.path.map((p) => { const q = project(p); return `${q.x.toFixed(1)},${q.y.toFixed(1)}`; }).join(" ")}
              fill="none"
              stroke={l.color}
              strokeWidth={5}
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={0.8}
            />
          ))}
          {stays.map((s) => {
            const { x, y } = project(s);
            return (
              <g key={s.key} transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`}>
                <title>{s.name}</title>
                <rect x={-22} y={-22} width={44} height={44} rx={12} className="fill-foreground" stroke="white" strokeWidth={5} />
                <text textAnchor="middle" dominantBaseline="central" className="fill-background" fontSize={20} fontWeight={700}>
                  {s.kind === "stay" ? "H" : s.kind === "bus" ? "B" : s.kind === "train" ? "T" : "F"}
                </text>
              </g>
            );
          })}
          {markers.map((m) => {
            const { x, y } = project(m);
            const selected = m.blockId === selectedId;
            return (
              <g
                key={m.blockId}
                transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`}
                role="button"
                tabIndex={0}
                aria-label={m.name}
                className="cursor-pointer outline-none"
                onClick={(e) => {
                  e.stopPropagation();
                  select(m.blockId);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    select(m.blockId);
                  }
                }}
              >
                <title>{m.name}</title>
                <circle r={selected ? 30 : 23} fill={m.color} stroke="white" strokeWidth={5} />
                <text textAnchor="middle" dominantBaseline="central" fill="white" fontSize={selected ? 26 : 21} fontWeight={600}>
                  {m.label}
                </text>
              </g>
            );
          })}
        </svg>
      ) : (
        <div className="grid size-full place-items-center p-8 text-center text-sm text-muted-foreground">Places you add will appear here.</div>
      )}
      <p className="pointer-events-none absolute inset-x-3 top-3 rounded-lg bg-background/90 px-3 py-2 text-center text-xs text-muted-foreground shadow-sm">
        Preview sketch, not a real map. Add a Google Maps key to see streets and satellite view.
      </p>
    </div>
  );
}
