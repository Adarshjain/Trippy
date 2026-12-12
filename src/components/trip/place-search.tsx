"use client";

import { useEffect, useRef, useState } from "react";
import { Command as CommandPrimitive } from "cmdk";
import { Loader2, MapPin, PenLine, Plus, Search } from "lucide-react";
import { nanoid } from "nanoid";
import { toast } from "sonner";
import { cn } from "cn";
import { api, errorMessage } from "@/lib/client/http";
import { useDebounced } from "@/lib/client/hooks";
import type { PlaceInfo } from "@/lib/trip/types";

const CUSTOM = "__custom__";

interface Suggestion {
  placeId: string;
  primary: string;
  secondary: string;
}

/** Suggestions already fetched in this tab, by what was typed and roughly where. */
const remembered = new Map<string, Suggestion[]>();

export type PickedPlace = { place: PlaceInfo } | { customName: string };

/**
 * Type-ahead place search. Picking a suggestion loads the place's details;
 * the last row adds whatever was typed as a plain entry with no map location.
 * With `search` it only looks places up (used on the map): no "add as typed" row.
 */
export function PlaceSearch({
  onPick,
  bias,
  placeholder = "Add a place",
  className,
  search = false,
  label,
}: {
  onPick: (picked: PickedPlace) => void;
  bias?: { lat: number; lng: number } | null;
  placeholder?: string;
  className?: string;
  search?: boolean;
  /** What the search box is for ("From"), read out instead of the placeholder. */
  label?: string;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  // Results are kept with the query they answer, so "loading" and "empty" follow from the input.
  const [fetched, setFetched] = useState<{ q: string; list: Suggestion[] }>({ q: "", list: [] });
  /** The highlighted row; Enter picks it. */
  const [selected, setSelected] = useState(CUSTOM);
  const [picking, setPicking] = useState(false);
  const debounced = useDebounced(query.trim(), 300);
  // One token per search session groups the keystrokes and the final lookup into one billed session.
  const session = useRef(nanoid());
  const biasRef = useRef(bias);
  useEffect(() => {
    biasRef.current = bias;
  });

  useEffect(() => {
    if (debounced.length < 2) return;
    const ctrl = new AbortController();
    const b = biasRef.current;
    const params = new URLSearchParams({ q: debounced, token: session.current });
    if (b) {
      params.set("lat", String(b.lat));
      params.set("lng", String(b.lng));
    }
    const show = (list: Suggestion[]) => {
      setFetched({ q: debounced, list });
      // Highlight the best match, so Enter adds the real place rather than a bare name.
      setSelected(list[0]?.placeId ?? CUSTOM);
    };
    // Every request for suggestions can be billed, so an answer already seen is reused (deleting a letter, retyping).
    const key = `${debounced.toLowerCase()}|${b ? `${b.lat.toFixed(1)},${b.lng.toFixed(1)}` : ""}`;
    const seen = remembered.get(key);
    if (seen) {
      // Deferred a tick so it lands like a network answer rather than inside the effect.
      const t = setTimeout(() => show(seen));
      return () => clearTimeout(t);
    }
    api<{ suggestions: Suggestion[] }>(`/api/places/autocomplete?${params}`, { signal: ctrl.signal })
      .then((r) => {
        if (remembered.size > 300) remembered.clear();
        remembered.set(key, r.suggestions);
        show(r.suggestions);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setFetched({ q: debounced, list: [] });
      });
    return () => ctrl.abort();
  }, [debounced]);
  const suggestions = debounced.length < 2 ? [] : fetched.list;
  const typed = query.trim();
  // True from the first keystroke until results for exactly this text have arrived.
  const loading = typed.length >= 2 && fetched.q !== typed;

  const reset = () => {
    setQuery("");
    setFetched({ q: "", list: [] });
    setSelected(CUSTOM);
    setOpen(false);
    session.current = nanoid();
  };

  const pick = async (s: Suggestion) => {
    setPicking(true);
    try {
      // What the suggestion showed goes along, so the place can still be added if the lookup itself is refused.
      const params = new URLSearchParams({ token: session.current, name: s.primary, addr: s.secondary });
      const { place, pending } = await api<{ place: PlaceInfo; pending?: boolean }>(`/api/places/${encodeURIComponent(s.placeId)}?${params}`);
      if (pending && search) {
        toast.error("Couldn't find where that is just now. Try again later.");
        return;
      }
      onPick({ place });
      if (pending) toast.message("Added without a map pin for now", { description: "The limit for looking places up is used up. The pin appears once it resets." });
      reset();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setPicking(false);
    }
  };

  const showList = open && typed.length >= 2;

  return (
    <CommandPrimitive
      shouldFilter={false}
      label={label ?? placeholder}
      value={selected}
      onValueChange={setSelected}
      className={cn("relative", className)}
      onKeyDown={(e) => {
        // Don't act on Enter until the matches for what was typed are in.
        if (e.key === "Enter" && loading) e.preventDefault();
        if (e.key === "Escape") {
          setOpen(false);
          (e.target as HTMLElement).blur?.();
        }
      }}
    >
      <div
        className={cn(
          "flex h-11 items-center gap-2 px-3.5 focus-within:ring-3 focus-within:ring-ring/40 focus-within:ring-inset",
          search ? "rounded-full text-muted-foreground" : "rounded-[14px] text-primary-strong",
        )}
      >
        {picking || loading ? <Loader2 className="size-[18px] shrink-0 animate-spin" /> : search ? <Search className="size-[18px] shrink-0" /> : <Plus className="size-[18px] shrink-0" />}
        <CommandPrimitive.Input
          value={query}
          onValueChange={(v) => {
            setQuery(v);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          placeholder={placeholder}
          disabled={picking}
          enterKeyHint="search"
          className={cn(
            "h-full w-full min-w-0 bg-transparent text-base text-foreground outline-none placeholder:text-sm lg:text-sm",
            search ? "placeholder:text-muted-foreground" : "placeholder:font-semibold placeholder:text-primary-strong focus:placeholder:font-normal focus:placeholder:text-muted-foreground",
          )}
        />
      </div>
      <CommandPrimitive.List
        hidden={!showList}
        // Keep focus in the input when a row is pressed, so the press registers before blur closes the list.
        onMouseDown={(e) => e.preventDefault()}
        className="absolute inset-x-1.5 top-full z-30 mt-1 max-h-72 overflow-y-auto rounded-xl border bg-popover p-1 text-popover-foreground shadow-lg"
      >
        {suggestions.map((s) => (
          <CommandPrimitive.Item
            key={s.placeId}
            value={s.placeId}
            onSelect={() => pick(s)}
            className="flex min-h-11 cursor-default items-start gap-2.5 rounded-[10px] px-3 py-2.5 text-base outline-none md:min-h-0 md:px-2.5 md:py-2 md:text-sm data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground"
          >
            <MapPin className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0">
              <span className="block truncate font-medium">{s.primary}</span>
              {s.secondary ? <span className="block truncate text-[13px] text-muted-foreground md:text-xs">{s.secondary}</span> : null}
            </span>
          </CommandPrimitive.Item>
        ))}
        {!loading && suggestions.length === 0 ? (
          <p className="px-2.5 py-2 text-xs text-muted-foreground">No matching places found.</p>
        ) : null}
        {search ? null : (
        <CommandPrimitive.Item
          value={CUSTOM}
          onSelect={() => {
            onPick({ customName: typed });
            reset();
          }}
          className="flex min-h-11 cursor-default items-center gap-2.5 rounded-[10px] px-3 py-2.5 text-base outline-none md:min-h-0 md:px-2.5 md:py-2 md:text-sm data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground"
        >
          <PenLine className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 truncate">
            Add “{typed}” <span className="text-muted-foreground">without a map location</span>
          </span>
        </CommandPrimitive.Item>
        )}
      </CommandPrimitive.List>
    </CommandPrimitive>
  );
}
