"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { differenceInCalendarDays, parseISO } from "date-fns";
import { ArrowLeft, Download, MapPin, MoreVertical, Plus, RotateCcw, Trash2, Users } from "lucide-react";
import { toast } from "sonner";
import { useLatest } from "@/lib/client/hooks";
import { DateRangePicker } from "@/components/app/date-range-picker";
import { Logo } from "@/components/app/logo";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, errorMessage } from "@/lib/client/http";
import { fmtDateRange } from "@/lib/format";
import { ROLE_LABEL } from "@/lib/trip/types";
import type { TripCard } from "@/server/trips";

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

  const run = async (fn: () => Promise<unknown>, done?: string) => {
    try {
      await fn();
      await reload();
      if (done) toast.success(done);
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

  const card = (t: TripCard) => (
    <li key={t.id} className="group relative">
      <Link
        href={`/trip/${t.id}`}
        className="flex h-full flex-col gap-3 rounded-xl border bg-card p-4 pr-11 text-card-foreground transition-colors outline-none hover:bg-accent/50 focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <div className="min-w-0">
          <h3 className="truncate font-heading text-base font-semibold">{t.title}</h3>
          <p className="truncate text-sm text-muted-foreground">{fmtDateRange(t.startDate, t.endDate)}</p>
        </div>
        <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <MapPin className="size-3.5" /> {t.placeCount} {t.placeCount === 1 ? "place" : "places"}
          </span>
          {t.memberCount > 1 ? (
            <span className="inline-flex items-center gap-1">
              <Users className="size-3.5" /> {t.memberCount}
            </span>
          ) : null}
          {t.role !== "owner" ? <Badge variant="secondary">{ROLE_LABEL[t.role]}</Badge> : null}
        </div>
      </Link>
      {t.role === "owner" ? (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={<Button variant="ghost" size="icon" className="absolute top-2 right-2" aria-label={`Options for ${t.title}`} />}
          >
            <MoreVertical />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem
              variant="destructive"
              onClick={() => run(() => api(`/api/trips/${t.id}`, { method: "PATCH", body: { trashed: true } }), "Moved to trash")}
            >
              <Trash2 /> Move to trash
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </li>
  );

  return (
    <div className="flex flex-1 flex-col">
      <header className="sticky top-0 z-20 border-b bg-background/85 backdrop-blur">
        <div className="mx-auto flex h-14 w-full max-w-5xl items-center justify-between gap-3 px-4">
          <Logo />
          <UserMenu user={user} />
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 space-y-8 px-4 py-6 pb-24">
        {showingTrash ? (
          <section className="space-y-4">
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="icon" onClick={() => setTrash(null)} aria-label="Back to trips">
                <ArrowLeft />
              </Button>
              <h1 className="font-heading text-xl font-semibold">Trash</h1>
            </div>
            {trash.length === 0 ? (
              <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">Nothing in the trash.</p>
            ) : (
              <ul className="space-y-2">
                {trash.map((t) => (
                  <li key={t.id} className="flex items-center gap-3 rounded-xl border bg-card p-3 pl-4">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{t.title}</p>
                      <p className="truncate text-sm text-muted-foreground">{fmtDateRange(t.startDate, t.endDate)}</p>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => run(() => api(`/api/trips/${t.id}`, { method: "PATCH", body: { trashed: false } }), "Trip restored")}
                    >
                      <RotateCcw /> Restore
                    </Button>
                    <Button variant="ghost" size="icon" aria-label={`Delete ${t.title} forever`} onClick={() => setConfirmDelete(t)}>
                      <Trash2 className="text-destructive" />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h1 className="font-heading text-2xl font-semibold tracking-tight">Your trips</h1>
              <div className="flex items-center gap-2">
                <Button variant="outline" nativeButton={false} render={<Link href="/import" />}>
                  <Download /> Import
                </Button>
                <Button onClick={() => setCreating(true)}>
                  <Plus /> New trip
                </Button>
              </div>
            </div>

            {trips.length === 0 ? (
              <div className="rounded-2xl border border-dashed px-6 py-14 text-center">
                <div className="mx-auto mb-4 grid size-12 place-items-center rounded-full bg-muted">
                  <MapPin className="size-5 text-muted-foreground" />
                </div>
                <h2 className="font-heading text-lg font-semibold">Where to next?</h2>
                <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">
                  Start a trip from scratch, or bring one in from an AI chat or Wanderlog.
                </p>
                <div className="mt-5 flex flex-wrap justify-center gap-2">
                  <Button onClick={() => setCreating(true)}>
                    <Plus /> New trip
                  </Button>
                  <Button variant="outline" nativeButton={false} render={<Link href="/import" />}>
                    <Download /> Import a trip
                  </Button>
                </div>
              </div>
            ) : (
              <>
                {upcoming.length ? (
                  <section className="space-y-3">
                    {past.length ? <h2 className="text-sm font-medium text-muted-foreground">Upcoming and undated</h2> : null}
                    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{upcoming.map(card)}</ul>
                  </section>
                ) : null}
                {past.length ? (
                  <section className="space-y-3">
                    <h2 className="text-sm font-medium text-muted-foreground">Past trips</h2>
                    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{past.map(card)}</ul>
                  </section>
                ) : null}
              </>
            )}

            <div className="flex justify-center pt-2">
              <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={openTrash}>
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
        <form onSubmit={submit} className="space-y-5">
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
              placeholder="e.g. Japan in spring"
              maxLength={200}
              autoFocus
              className="h-10"
            />
          </div>
          <div className="space-y-1.5">
            <Label>Dates (optional)</Label>
            <DateRangePicker
              start={start}
              end={end}
              onChange={(s, e2) => {
                setStart(s);
                setEnd(e2);
              }}
              className="h-10 w-full"
            />
            <p className="text-xs text-muted-foreground">With dates, the trip gets a section for each day. You can set them later.</p>
          </div>
          <DialogFooter>
            <Button type="submit" disabled={busy || !title.trim()} className="h-10 w-full sm:w-auto">
              {busy ? "Creating…" : "Create trip"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
