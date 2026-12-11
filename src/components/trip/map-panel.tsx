"use client";

import { useEffect, useMemo } from "react";
import { AdvancedMarker, APIProvider, ColorScheme, Map as GoogleMap, Polyline, useMap } from "@vis.gl/react-google-maps";
import { useTheme } from "next-themes";
import { cn } from "cn";
import { decodePolyline, type Point } from "@/lib/geo";
import { useRoutes, type Marker } from "./derived";
import { useTrip } from "./store";

export interface MapConfig {
  browserKey: string | null;
  mapId: string | null;
}

interface Line {
  id: string;
  color: string;
  path: Point[];
}

function useLines(markers: Marker[]): Line[] {
  const routes = useRoutes();
  return useMemo(() => {
    const lines: Line[] = [];
    for (const [sectionId, route] of Object.entries(routes)) {
      const stops = markers.filter((m) => m.sectionId === sectionId);
      route.legs.forEach((leg, i) => {
        const path = leg.polyline ? decodePolyline(leg.polyline) : stops[i] && stops[i + 1] ? [stops[i], stops[i + 1]] : [];
        if (path.length > 1) lines.push({ id: `${sectionId}:${i}`, color: route.color, path });
      });
    }
    return lines;
  }, [routes, markers]);
}

/** The trip map: Google Maps when a browser key is configured, otherwise a simple sketch of the stops. */
export function MapPanel({ markers, config, visible }: { markers: Marker[]; config: MapConfig; visible: boolean }) {
  const lines = useLines(markers);
  return config.browserKey ? (
    <APIProvider apiKey={config.browserKey}>
      <GoogleView markers={markers} lines={lines} mapId={config.mapId} visible={visible} />
    </APIProvider>
  ) : (
    <SketchMap markers={markers} lines={lines} />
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

function GoogleView({ markers, lines, mapId, visible }: { markers: Marker[]; lines: Line[]; mapId: string | null; visible: boolean }) {
  const { resolvedTheme } = useTheme();
  const selectedId = useTrip((s) => s.selectedBlockId);
  const select = useTrip((s) => s.select);
  const first = markers[0];
  return (
    <div className="relative size-full">
      <GoogleMap
        // The colour scheme can only be set when the map is created.
        key={resolvedTheme}
        mapId={mapId ?? "DEMO_MAP_ID"}
        colorScheme={resolvedTheme === "dark" ? ColorScheme.DARK : ColorScheme.LIGHT}
        defaultCenter={first ? { lat: first.lat, lng: first.lng } : { lat: 20, lng: 0 }}
        defaultZoom={first ? 12 : 2}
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
        <Camera markers={markers} visible={visible} />
      </GoogleMap>
    </div>
  );
}

/** Keeps the camera useful: fit everything on load and on request, pan to the selected stop. */
function Camera({ markers, visible }: { markers: Marker[]; visible: boolean }) {
  const map = useMap();
  const fitRequest = useTrip((s) => s.fitRequest);
  const selectedId = useTrip((s) => s.selectedBlockId);
  const count = markers.length;

  useEffect(() => {
    if (!map || !visible || !markers.length) return;
    if (markers.length === 1) {
      map.setCenter({ lat: markers[0].lat, lng: markers[0].lng });
      map.setZoom(14);
      return;
    }
    const bounds = new google.maps.LatLngBounds();
    for (const m of markers) bounds.extend({ lat: m.lat, lng: m.lng });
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
function SketchMap({ markers, lines }: { markers: Marker[]; lines: Line[] }) {
  const selectedId = useTrip((s) => s.selectedBlockId);
  const select = useTrip((s) => s.select);

  const project = useMemo(() => {
    const pts: Point[] = [...markers, ...lines.flatMap((l) => l.path)];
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
  }, [markers, lines]);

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
