"use client";

import { useEffect, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { cn } from "cn";

/** How far the finger must travel (in px, after damping) before letting go reloads. */
const TRIGGER = 64;
const MAX = 96;

/** Things a downward drag belongs to: sheets, dialogs, menus, the map, drag handles. */
const OWN_GESTURE = "[data-no-pull],[role=dialog],[role=menu],[role=listbox],[aria-roledescription=sortable]";

/**
 * Pull down to reload, for the one place the browser doesn't offer it: a site added to an iPhone's home screen.
 * Everywhere else the page scrolls normally and the browser's own gesture does the job.
 */
export function PullToRefresh() {
  const [pull, setPull] = useState(0);
  const [reloading, setReloading] = useState(false);

  useEffect(() => {
    if ((navigator as { standalone?: boolean }).standalone !== true) return;
    let startY: number | null = null;
    let distance = 0;

    const onStart = (e: TouchEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      const free = e.touches.length === 1 && window.scrollY <= 0 && !target?.closest(OWN_GESTURE);
      startY = free ? e.touches[0].clientY : null;
      distance = 0;
    };
    const onMove = (e: TouchEvent) => {
      if (startY === null) return;
      if (e.touches.length !== 1 || window.scrollY > 0) {
        startY = null;
        setPull(0);
        return;
      }
      distance = Math.min(Math.max(e.touches[0].clientY - startY, 0) * 0.5, MAX);
      setPull(distance);
    };
    const onEnd = () => {
      if (startY !== null && distance >= TRIGGER) {
        setReloading(true);
        window.location.reload();
      } else {
        setPull(0);
      }
      startY = null;
    };

    const opts = { passive: true } as const;
    window.addEventListener("touchstart", onStart, opts);
    window.addEventListener("touchmove", onMove, opts);
    window.addEventListener("touchend", onEnd, opts);
    window.addEventListener("touchcancel", onEnd, opts);
    return () => {
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
      window.removeEventListener("touchcancel", onEnd);
    };
  }, []);

  if (!pull && !reloading) return null;
  const ready = pull >= TRIGGER;
  return (
    <div
      role="status"
      aria-label={reloading ? "Reloading" : ready ? "Let go to reload" : "Pull to reload"}
      className="pointer-events-none fixed inset-x-0 top-[env(safe-area-inset-top)] z-50 flex justify-center"
      style={{ transform: `translateY(${reloading ? TRIGGER : pull}px)` }}
    >
      <span
        className={cn(
          "glass-blur -mt-11 grid size-10 place-items-center rounded-full border bg-card shadow-[0_4px_16px_rgb(27_39_56/0.2)] transition-colors",
          ready || reloading ? "text-primary-strong" : "text-muted-foreground",
        )}
      >
        {reloading ? <Loader2 className="size-5 animate-spin" /> : <RefreshCw className="size-5" style={{ transform: `rotate(${pull * 3}deg)` }} />}
      </span>
    </div>
  );
}
