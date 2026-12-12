"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { differenceInCalendarDays, parseISO } from "date-fns";
import { ArrowLeft, Download, ImageOff, Images, MoreVertical, Plus, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { useLatest } from "@/lib/client/hooks";
import { DateRangePicker } from "@/components/app/date-range-picker";
import { Logo } from "@/components/app/logo";
import { PeopleStack } from "@/components/app/people-stack";
import { CoverCredit, coverPhoto, sceneFor, TripCover, tripMoment } from "@/components/app/trip-cover";
import { UserMenu, type Viewer } from "@/components/app/user-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, errorMessage } from "@/lib/client/http";
import { fmtTripDates, tripDays } from "@/lib/format";
import { canEdit, ROLE_LABEL, type TripCover as Cover } from "@/lib/trip/types";
import type { TripCard } from "@/server/trips";

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const DOT = { soon: "bg-coral", now: "bg-lagoon", past: "bg-muted-foreground/60", someday: "bg-sun" } as const;
const SCENE_NAME = { beach: "Beach", mountains: "Mountain", city: "City", hills: "Hills", desert: "Desert", night: "Night sky" } as const;

export function TripFeed({ user, initialTrips }: { user: Viewer; initialTrips: TripCard[] }) {
  const router = useRouter();
  const [trips, setTrips] = useState(initialTrips);
  const [trash, setTrash] = useState<TripCard[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<TripCard | null>(null);
  const showingTrash = trash !== null;

  const reload = async () => {
    const [a, b] = await Promise.all([
      api<{ trips: TripCard[] }>("/api/trips"),
      showingTrash ? api<{ trips: TripCard[] }>("/api/trips?trashed=1") : null,
    ]);
    setTrips(a.trips);
    if (b) setTrash(b.trips);
  };
  // The list is kept while you are inside a trip; bring it up to date whenever this screen is shown again.
  const reloadRef = useLatest(reload);
  useEffect(() => {
    reloadRef.current().catch(() => null);
  }, [reloadRef]);

  const setCover = (id: string, cover: Cover | null) => setTrips((list) => list.map((t) => (t.id === id ? { ...t, cover } : t)));

  // Trips made before cover photos existed get one looked up the first time their card is shown.
  const lookedUp = useRef(false);
  useEffect(() => {
    if (lookedUp.current) return;
    const missing = initialTrips.filter((t) => t.cover === null && canEdit(t.role)).slice(0, 8);
    if (!missing.length) return;
    lookedUp.current = true;
    void (async () => {
      for (const t of missing) {
        try {
          const { cover } = await api<{ cover: Cover | null }>(`/api/trips/${t.id}/cover`, { body: { action: "auto" } });
          // null = photo lookups are switched off on this server; no point asking for the rest.
          if (!cover) return;
          setCover(t.id, cover);
        } catch {
          return;
        }
      }
    })();
  }, [initialTrips]);

  const run = async (fn: () => Promise<unknown>, done?: string) => {
    try {
      await fn();
      await reload();
      if (done) toast.success(done);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
  const changeCover = async (t: TripCard, action: "next" | "remove") => {
    try {
      const { cover } = await api<{ cover: Cover | null }>(`/api/trips/${t.id}/cover`, { body: { action } });
      setCover(t.id, cover);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
  const openTrash = async () => {
    try {
      setTrash((await api<{ trips: TripCard[] }>("/api/trips?trashed=1")).trips);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const today = new Date();
  const isPast = (t: TripCard) => Boolean(t.endDate && differenceInCalendarDays(parseISO(t.endDate), today) < 0);
  const upcoming = trips.filter((t) => !isPast(t));
  const past = trips.filter(isPast);
  const firstName = user.name.trim().split(/\s+/)[0];

  const card = (t: TripCard) => {
    const moment = tripMoment(t.startDate, t.endDate, today);
    const days = tripDays(t.startDate, t.endDate);
    const facts = [fmtTripDates(t.startDate, t.endDate, today), days > 1 ? `${days} days` : null, plural(t.placeCount, "place")].filter(Boolean);
    return (
      <li
        key={t.id}
        className="relative isolate flex h-56 flex-col justify-between overflow-hidden rounded-[22px] border bg-card p-2.5 shadow-[0_6px_20px_rgb(27_39_56/0.06)] transition-shadow hover:shadow-[0_10px_28px_rgb(27_39_56/0.12)] has-[h3>a:focus-visible]:ring-3 has-[h3>a:focus-visible]:ring-ring/60 lg:h-64 lg:rounded-3xl dark:shadow-none"
      >
        {/* The photo fills the whole card; the details sit on a frosted panel over its lower edge. */}
        <div className="absolute inset-0 -z-10">
          <TripCover cover={t.cover} seed={t.id} title={t.title} />
          <div className="absolute inset-x-0 bottom-0 h-2/3 bg-linear-to-t from-[rgb(12_18_30/0.55)] to-transparent" />
        </div>
        <div className="flex max-w-[calc(100%-3rem)] flex-wrap gap-1.5">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white py-[5px] pr-[11px] pl-[9px] text-[12.5px] leading-4 font-bold text-[#1b2738]">
            <span className={cn("size-2 rounded-full", DOT[moment.tone])} />
            {moment.label}
          </span>
          {t.role !== "owner" ? (
            <span className="inline-flex items-center rounded-full bg-[rgb(16_24_40/0.72)] px-2.5 py-[5px] text-[12px] leading-4 font-semibold text-white">
              {ROLE_LABEL[t.role]}
            </span>
          ) : null}
        </div>
        <div className="flex flex-col items-end gap-1.5">
          <CoverCredit cover={t.cover} className="relative z-10 max-w-full" />
          <div className="flex w-full flex-col gap-1 rounded-[16px] border border-white/20 bg-[rgb(16_24_40/0.42)] px-3.5 pt-2.5 pb-3 text-white shadow-[0_4px_18px_rgb(0_0_0/0.18)] backdrop-blur-md backdrop-saturate-150 lg:rounded-[18px] lg:px-4">
            <h3 className="font-heading text-xl leading-tight font-bold tracking-tight lg:text-[22px]">
              <Link href={`/trip/${t.id}`} className="line-clamp-2 outline-none">
                {t.title}
              </Link>
            </h3>
            <div className="flex items-center justify-between gap-3">
              <span className="min-w-0 truncate text-sm text-white/85">{facts.join(" · ")}</span>
              <PeopleStack people={t.people} total={t.memberCount} ring="border-white/80" />
            </div>
          </div>
        </div>
        {/* Makes the whole card open the trip. It can't be stretched from the title: the frosted panel would clip it. The credit and menu sit above it. */}
        <Link href={`/trip/${t.id}`} aria-hidden tabIndex={-1} className="absolute inset-0 z-[5]" />
        {canEdit(t.role) ? (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon"
                  className="absolute top-1.5 right-1.5 z-10 size-11 text-white hover:bg-transparent hover:text-white aria-expanded:bg-transparent aria-expanded:text-white dark:hover:bg-transparent"
                  aria-label={`Options for ${t.title}`}
                />
              }
            >
              <span className="grid size-8 place-items-center rounded-full bg-[rgb(16_24_40/0.55)] transition-colors group-hover/button:bg-[rgb(16_24_40/0.75)]">
                <MoreVertical />
              </span>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuItem onClick={() => changeCover(t, "next")}>
                <Images /> {coverPhoto(t.cover) ? "Change cover photo" : "Find a cover photo"}
              </DropdownMenuItem>
              {coverPhoto(t.cover) ? (
                <DropdownMenuItem onClick={() => changeCover(t, "remove")}>
                  <ImageOff /> Remove cover photo
                </DropdownMenuItem>
              ) : null}
              {t.role === "owner" ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    variant="destructive"
                    onClick={() => run(() => api(`/api/trips/${t.id}`, { method: "PATCH", body: { trashed: true } }), "Moved to trash")}
                  >
                    <Trash2 /> Move to trash
                  </DropdownMenuItem>
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </li>
    );
  };

  const grid = "grid gap-3.5 sm:grid-cols-[repeat(auto-fill,minmax(300px,1fr))] sm:gap-6";
  const newTripButton = (
    <Button onClick={() => setCreating(true)} className="h-11 gap-1.5 pr-4 pl-3 text-[15px] font-semibold shadow-[0_4px_12px_rgb(10_124_140/0.28)] dark:shadow-none">
      <Plus className="size-[18px]" strokeWidth={2.4} /> New trip
    </Button>
  );

  return (
    <div className="flex flex-1 flex-col">
      <header className="mx-auto flex w-full max-w-[1184px] items-center justify-between gap-3 px-5 pt-4 sm:px-8 sm:pt-6">
        <Logo />
        <div className="flex items-center gap-2.5">
          {showingTrash ? null : (
            <>
              <Button variant="secondary" nativeButton={false} render={<Link href="/import" />} className="hidden h-11 px-4 text-[15px] font-semibold sm:inline-flex">
                <Download /> Import
              </Button>
              {newTripButton}
            </>
          )}
          <UserMenu user={user} />
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1184px] flex-1 px-5 pt-5 pb-24 sm:px-8 sm:pt-8">
        {showingTrash ? (
          <section className="mx-auto max-w-2xl space-y-4">
            <div className="flex items-center gap-2.5">
              <Button variant="secondary" size="icon" className="size-11" onClick={() => setTrash(null)} aria-label="Back to trips">
                <ArrowLeft className="size-5" />
              </Button>
              <h1 className="font-heading text-[28px] leading-tight font-bold tracking-tight">Trash</h1>
            </div>
            {trash.length === 0 ? (
              <p className="rounded-[22px] border border-dashed border-dash p-10 text-center text-[15px] text-muted-foreground">Nothing in the trash.</p>
            ) : (
              <ul className="overflow-hidden rounded-[18px] border bg-card">
                {trash.map((t) => (
                  <li key={t.id} className="flex min-h-16 items-center gap-2 border-t border-border/70 py-2 pr-2 pl-4 first:border-t-0">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold">{t.title}</p>
                      <p className="truncate text-sm text-muted-foreground">{fmtTripDates(t.startDate, t.endDate, today)}</p>
                    </div>
                    <Button
                      variant="secondary"
                      className="h-11 px-4 font-semibold"
                      onClick={() => run(() => api(`/api/trips/${t.id}`, { method: "PATCH", body: { trashed: false } }), "Trip restored")}
                    >
                      <RotateCcw /> Restore
                    </Button>
                    <Button variant="ghost" size="icon" className="size-11" aria-label={`Delete ${t.title} forever`} onClick={() => setConfirmDelete(t)}>
                      <Trash2 className="size-[18px] text-destructive" />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : (
          <>
            <div className="flex flex-col gap-0.5">
              <span className="text-[15px] font-medium text-muted-foreground sm:text-[17px]">Hey {firstName || "there"}</span>
              <h1 className="font-heading text-[34px] leading-[1.1] font-bold tracking-[-0.02em] sm:text-[52px] sm:leading-[1.05]">Where to next?</h1>
            </div>

            {trips.length === 0 ? (
              <div className="mt-5 overflow-hidden rounded-[22px] border bg-card sm:mt-8 sm:max-w-md">
                <div className="h-36">
                  <TripCover seed="empty" title="beach" />
                </div>
                <div className="p-5">
                  <h2 className="font-heading text-xl font-bold tracking-tight">No trips yet</h2>
                  <p className="mt-1 text-[15px] leading-snug text-muted-foreground">
                    Start one from scratch, or bring one in from an AI chat or Wanderlog.
                  </p>
                  <div className="mt-4 flex flex-wrap gap-2.5">
                    <Button onClick={() => setCreating(true)} className="h-12 px-5 text-base font-semibold">
                      <Plus /> New trip
                    </Button>
                    <Button variant="secondary" nativeButton={false} render={<Link href="/import" />} className="h-12 px-5 text-base font-semibold">
                      <Download /> Import a trip
                    </Button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="mt-4 space-y-8 sm:mt-7">
                {upcoming.length ? (
                  <section className="space-y-3">
                    {past.length ? <h2 className="text-sm font-semibold text-muted-foreground">Coming up</h2> : null}
                    <ul className={grid}>{upcoming.map(card)}</ul>
                  </section>
                ) : null}
                {past.length ? (
                  <section className="space-y-3">
                    <h2 className="text-sm font-semibold text-muted-foreground">Past trips</h2>
                    <ul className={grid}>{past.map(card)}</ul>
                  </section>
                ) : null}
              </div>
            )}

            <div className="mt-8 flex flex-wrap justify-center gap-1">
              <Button variant="ghost" nativeButton={false} render={<Link href="/import" />} className="h-11 px-4 text-muted-foreground sm:hidden">
                <Download /> Import a trip
              </Button>
              <Button variant="ghost" className="h-11 px-4 text-muted-foreground" onClick={openTrash}>
                <Trash2 /> Trash
              </Button>
            </div>
          </>
        )}
      </main>

      {creating ? (
        <NewTripDialog
          open
          onOpenChange={setCreating}
          onCreated={(id) => {
            // This screen stays alive in the background after navigating, so close the dialog first.
            setCreating(false);
            router.push(`/trip/${id}`);
          }}
        />
      ) : null}

      <AlertDialog open={confirmDelete !== null} onOpenChange={(o) => !o && setConfirmDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{confirmDelete?.title}” forever?</AlertDialogTitle>
            <AlertDialogDescription>
              The trip, its places, notes, expenses and attached files will be permanently removed for everyone. This can&apos;t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                const t = confirmDelete;
                setConfirmDelete(null);
                if (t) void run(() => api(`/api/trips/${t.id}`, { method: "DELETE" }), "Trip deleted");
              }}
            >
              Delete forever
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function NewTripDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (id: string) => void;
}) {
  const [title, setTitle] = useState("");
  const [start, setStart] = useState<string | null>(null);
  const [end, setEnd] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setBusy(true);
    try {
      const { id } = await api<{ id: string }>("/api/trips", { body: { title, startDate: start, endDate: end } });
      onCreated(id);
    } catch (err) {
      toast.error(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="space-y-[18px]">
          <DialogHeader>
            <DialogTitle>New trip</DialogTitle>
            <DialogDescription>You can change all of this later.</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="trip-title">Where are you going?</Label>
            <Input
              id="trip-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Goa long weekend"
              maxLength={200}
              autoFocus
            />
            {title.trim() ? (
              <div className="flex items-center gap-2.5 pt-1">
                <div className="h-10 w-15 shrink-0 overflow-hidden rounded-[10px]">
                  <TripCover seed={title.trim().toLowerCase()} title={title} />
                </div>
                <span className="text-[13px] leading-snug text-muted-foreground">
                  {SCENE_NAME[sceneFor(title.trim().toLowerCase(), title)]} cover for now. A photo is picked from the name when one is found.
                </span>
              </div>
            ) : null}
          </div>
          <div className="space-y-1.5">
            <Label id="trip-dates-label">Dates (optional)</Label>
            <DateRangePicker
              start={start}
              end={end}
              onChange={(s, e2) => {
                setStart(s);
                setEnd(e2);
              }}
              className="h-12 w-full rounded-[14px] border-[1.5px] border-input bg-card px-3.5 text-base dark:bg-input/30"
            />
            <p className="text-[13px] leading-snug text-muted-foreground">With dates, the trip gets a section for each day. You can set them later.</p>
          </div>
          <DialogFooter className="flex-row pt-1 [&>*:first-child]:flex-1 [&>*:last-child]:flex-[2] sm:[&>*]:flex-none">
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !title.trim()}>
              {busy ? "Creating…" : "Create trip"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
