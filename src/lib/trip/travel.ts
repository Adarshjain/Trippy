import type { Point } from "@/lib/geo";
import type { TravelMode } from "./types";

export interface TravelRun {
  mode: TravelMode;
  points: Point[];
  /** The same for any two runs that would get the same answer, so a run is only looked up once. */
  key: string;
}

/**
 * Splits a day into stretches travelled the same way, so each stretch is one directions request.
 * `modes[i]` is how you get from `points[i]` to `points[i + 1]`.
 */
export function travelRuns(points: Point[], modes: TravelMode[]): TravelRun[] {
  const runs: TravelRun[] = [];
  for (let i = 0; i < modes.length && i + 1 < points.length; i++) {
    const last = runs[runs.length - 1];
    if (last && last.mode === modes[i]) last.points.push(points[i + 1]);
    else runs.push({ mode: modes[i], points: [points[i], points[i + 1]], key: "" });
  }
  for (const r of runs) r.key = `${r.mode}|${r.points.map((p) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`).join(";")}`;
  return runs;
}
