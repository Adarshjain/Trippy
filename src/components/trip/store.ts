"use client";

import { createContext, useContext } from "react";
import { nanoid } from "nanoid";
import { toast } from "sonner";
import { createStore, useStore, type StoreApi } from "zustand";
import { api, ApiError } from "@/lib/client/http";
import { applyOps, invertOps, type Op } from "@/lib/trip/ops";
import { canContribute, canEdit, type AttachmentInfo, type PlaceInfo, type TripCover, type TripDoc, type TripSnapshot } from "@/lib/trip/types";

export const newId = () => nanoid(12);

interface UndoEntry {
  forward: Op[];
  inverse: Op[];
  key?: string;
  at: number;
}

export type SaveState = "saved" | "saving" | "offline";

export interface TripState extends TripSnapshot {
  userId: string | null;
  /** Set when viewing through a public share link. */
  shareToken: string | null;
  canEdit: boolean;
  canContribute: boolean;
  saveState: SaveState;
  undoStack: UndoEntry[];
  redoStack: UndoEntry[];
  selectedBlockId: string | null;
  /** Bumped to ask the map to fit all markers again. */
  fitRequest: number;

  /** Apply edits now, save them in the background. `key` merges rapid edits (typing) into one undo step. */
  dispatch: (ops: Op[], opts?: { undoable?: boolean; key?: string }) => void;
  undo: () => void;
  redo: () => void;
  select: (blockId: string | null) => void;
  mergePlaces: (places: Record<string, PlaceInfo>) => void;
  setAttachments: (fn: (list: AttachmentInfo[]) => AttachmentInfo[]) => void;
  /** The cover is saved through its own request, not the edit queue; this just shows the result. */
  setCover: (cover: TripCover | null) => void;
  refresh: () => Promise<void>;
  /** Start background syncing; returns a stop function. */
  start: () => () => void;
  hasPending: () => boolean;
}

const docOf = (s: TripDoc): TripDoc => ({ trip: s.trip, sections: s.sections, blocks: s.blocks, expenses: s.expenses });
const MAX_UNDO = 100;
const POLL_MS = 4000;

export function createTripStore(initial: TripSnapshot, userId: string | null, shareToken: string | null): StoreApi<TripState> {
  const tripId = initial.trip.id;
  const qs = shareToken ? `?share=${encodeURIComponent(shareToken)}` : "";
  let queue: Op[] = [];
  let inFlight = false;
  let flushTimer: ReturnType<typeof setTimeout> | undefined;
  let retryMs = 1000;
  /** Set when the server's version shows someone else has edited since our last snapshot. */
  let behind = false;

  return createStore<TripState>((set, get) => {
    const scheduleFlush = (ms = 350) => {
      clearTimeout(flushTimer);
      flushTimer = setTimeout(flush, ms);
    };

    async function flush() {
      if (inFlight || !queue.length) return;
      inFlight = true;
      const sending = queue;
      queue = [];
      set({ saveState: "saving" });
      try {
        const res = await api<{ version: number }>(`/api/trips/${tripId}/ops`, { body: { ops: sending } });
        if (res.version !== get().version + 1) behind = true;
        retryMs = 1000;
        set({ version: res.version, saveState: queue.length ? "saving" : "saved" });
      } catch (err) {
        if (err instanceof ApiError && err.status > 0 && err.status < 500) {
          // The server refused these edits (no permission, trip gone...). Drop them and resync.
          queue = [];
          set({ saveState: "saved", undoStack: [], redoStack: [] });
          toast.error(err.message);
          inFlight = false;
          await get().refresh();
          return;
        }
        // Offline or a server hiccup: keep the edits and try again.
        queue = [...sending, ...queue];
        set({ saveState: "offline" });
        retryMs = Math.min(retryMs * 2, 15000);
        inFlight = false;
        scheduleFlush(retryMs);
        return;
      }
      inFlight = false;
      if (queue.length) scheduleFlush(0);
      else if (behind) void get().refresh();
    }

    const apply = (ops: Op[]) => {
      const next = applyOps(docOf(get()), ops);
      set(next);
      queue.push(...ops);
      scheduleFlush();
    };

    return {
      ...initial,
      userId,
      shareToken,
      canEdit: !shareToken && canEdit(initial.role),
      canContribute: !shareToken && canContribute(initial.role),
      saveState: "saved",
      undoStack: [],
      redoStack: [],
      selectedBlockId: null,
      fitRequest: 0,

      dispatch(ops, opts) {
        if (!ops.length || !get().canContribute) return;
        const undoable = opts?.undoable ?? true;
        if (undoable) {
          const inverse = invertOps(docOf(get()), ops);
          const stack = get().undoStack;
          const top = stack[stack.length - 1];
          const now = Date.now();
          if (opts?.key && top?.key === opts.key && now - top.at < 3000) {
            // Same field edited again moments later: extend the previous step instead of adding one.
            set({ undoStack: [...stack.slice(0, -1), { ...top, forward: [...top.forward, ...ops], at: now }], redoStack: [] });
          } else {
            set({ undoStack: [...stack, { forward: ops, inverse, key: opts?.key, at: now }].slice(-MAX_UNDO), redoStack: [] });
          }
        }
        apply(ops);
      },

      undo() {
        const stack = get().undoStack;
        const entry = stack[stack.length - 1];
        if (!entry) return;
        set({ undoStack: stack.slice(0, -1), redoStack: [...get().redoStack, entry] });
        apply(entry.inverse);
      },

      redo() {
        const stack = get().redoStack;
        const entry = stack[stack.length - 1];
        if (!entry) return;
        set({ redoStack: stack.slice(0, -1), undoStack: [...get().undoStack, { ...entry, key: undefined }] });
        apply(entry.forward);
      },

      select: (selectedBlockId) => set({ selectedBlockId }),
      mergePlaces: (places) => set({ places: { ...get().places, ...places } }),
      setAttachments: (fn) => set({ attachments: fn(get().attachments) }),
      setCover: (cover) => set({ cover }),
      hasPending: () => inFlight || queue.length > 0,

      async refresh() {
        try {
          const snap = await api<TripSnapshot>(`/api/trips/${tripId}${qs}`);
          // Edits made while this was loading win; we'll catch up on the next poll.
          if (get().hasPending()) return;
          behind = false;
          set({
            ...snap,
            // Keep details we fetched this session that the snapshot may not have yet.
            places: { ...get().places, ...snap.places },
            canEdit: !shareToken && canEdit(snap.role),
            canContribute: !shareToken && canContribute(snap.role),
          });
        } catch (err) {
          if (err instanceof ApiError && (err.status === 404 || err.status === 401)) {
            toast.error("You no longer have access to this trip");
            set({ canEdit: false, canContribute: false });
          }
        }
      },

      start() {
        const poll = async () => {
          if (document.visibilityState !== "visible" || get().hasPending()) return;
          try {
            const { version } = await api<{ version: number | null }>(`/api/trips/${tripId}/version${qs}`);
            if (version !== null && version !== get().version && !get().hasPending()) await get().refresh();
          } catch {
            /* offline: try again on the next tick */
          }
        };
        const timer = setInterval(poll, POLL_MS);
        // Catch up straight away when the editor is shown again after being in the background.
        void poll();
        const onVisible = () => {
          if (document.visibilityState === "visible") void poll();
          else void flush();
        };
        const onBeforeUnload = (e: BeforeUnloadEvent) => {
          if (get().hasPending()) {
            void flush();
            e.preventDefault();
          }
        };
        const onOnline = () => scheduleFlush(0);
        document.addEventListener("visibilitychange", onVisible);
        window.addEventListener("beforeunload", onBeforeUnload);
        window.addEventListener("online", onOnline);
        return () => {
          clearInterval(timer);
          document.removeEventListener("visibilitychange", onVisible);
          window.removeEventListener("beforeunload", onBeforeUnload);
          window.removeEventListener("online", onOnline);
          void flush();
        };
      },
    };
  });
}

export const TripStoreContext = createContext<StoreApi<TripState> | null>(null);

export function useTrip<T>(selector: (s: TripState) => T): T {
  const store = useContext(TripStoreContext);
  if (!store) throw new Error("useTrip must be used inside a trip page");
  return useStore(store, selector);
}

export function useTripStore() {
  const store = useContext(TripStoreContext);
  if (!store) throw new Error("useTripStore must be used inside a trip page");
  return store;
}
