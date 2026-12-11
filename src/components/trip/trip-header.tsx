"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, CloudOff, Loader2, LogOut, MoreVertical, Redo2, Trash2, Undo2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { DateRangePicker } from "@/components/app/date-range-picker";
import { Logo } from "@/components/app/logo";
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
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { api, errorMessage } from "@/lib/client/http";
import { fmtDateRange, initials } from "@/lib/format";
import { setDatesOps } from "@/lib/trip/ops";
import { ROLE_LABEL } from "@/lib/trip/types";
import { ShareDialog } from "./share-dialog";
import { newId, useTrip, useTripStore } from "./store";

function SaveStatus() {
  const state = useTrip((s) => s.saveState);
  return (
    <span className="flex items-center gap-1 text-xs text-muted-foreground" role="status" aria-live="polite">
      {state === "saving" ? (
        <>
          <Loader2 className="size-3.5 animate-spin" /> Saving
        </>
      ) : state === "offline" ? (
        <>
          <CloudOff className="size-3.5 text-amber-600" /> <span className="text-amber-700 dark:text-amber-400">Offline, will retry</span>
        </>
      ) : (
        <>
          <Check className="size-3.5" /> Saved
        </>
      )}
    </span>
  );
}

export function TripHeader() {
  const store = useTripStore();
  const router = useRouter();
  const trip = useTrip((s) => s.trip);
  const role = useTrip((s) => s.role);
  const canEdit = useTrip((s) => s.canEdit);
  const members = useTrip((s) => s.members);
  const userId = useTrip((s) => s.userId);
  const shareToken = useTrip((s) => s.shareToken);
  const deleted = useTrip((s) => s.deleted);
  const canUndo = useTrip((s) => s.undoStack.length > 0);
  const canRedo = useTrip((s) => s.redoStack.length > 0);
  const dispatch = useTrip((s) => s.dispatch);
  const undo = useTrip((s) => s.undo);
  const redo = useTrip((s) => s.redo);
  const [sharing, setSharing] = useState(false);
  const [confirm, setConfirm] = useState<"trash" | "leave" | null>(null);
  const [busy, setBusy] = useState(false);

  if (shareToken) {
    return (
      <header className="flex items-center gap-3 border-b px-4 py-2.5">
        <Link href="/" aria-label="Trippy home">
          <Logo />
        </Link>
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-heading font-semibold">{trip.title || "Untitled trip"}</h1>
          {trip.startDate ? <p className="truncate text-xs text-muted-foreground">{fmtDateRange(trip.startDate, trip.endDate)}</p> : null}
        </div>
        <Badge variant="secondary">View only</Badge>
      </header>
    );
  }

  const setDates = (start: string | null, end: string | null) => {
    const s = store.getState();
    const removed = s.sections.filter((x) => x.kind === "day" && x.date && start && end && (x.date < start || x.date > end));
    const affected = s.blocks.filter((b) => removed.some((r) => r.id === b.sectionId)).length;
    dispatch(setDatesOps({ trip: s.trip, sections: s.sections, blocks: s.blocks, expenses: s.expenses }, start, end, newId));
    if (affected) {
      toast(`Dates changed. ${affected} ${affected === 1 ? "item" : "items"} from removed days ${affected === 1 ? "was" : "were"} affected.`, {
        action: { label: "Undo", onClick: () => store.getState().undo() },
      });
    }
  };

  const run = async () => {
    setBusy(true);
    try {
      if (confirm === "trash") {
        await api(`/api/trips/${trip.id}`, { method: "PATCH", body: { trashed: true } });
        toast.success("Trip moved to trash. You can restore it from the home screen.");
      } else if (confirm === "leave" && userId) {
        await api(`/api/trips/${trip.id}/members`, { method: "PATCH", body: { userId, role: null } });
        toast.success("You left the trip.");
      }
      router.push("/");
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
      setBusy(false);
      setConfirm(null);
    }
  };

  const shown = members.slice(0, 4);

  return (
    <header className="border-b">
      <div className="flex items-center gap-1 px-2 pt-2 lg:px-3">
        <Button variant="ghost" size="icon-lg" nativeButton={false} render={<Link href="/" />} aria-label="Back to all trips">
          <ArrowLeft />
        </Button>
        <input
          value={trip.title}
          onChange={(e) => dispatch([{ t: "trip.update", patch: { title: e.target.value } }], { key: "trip:title" })}
          readOnly={!canEdit}
          placeholder="Untitled trip"
          aria-label="Trip name"
          maxLength={200}
          className="h-10 min-w-0 flex-1 rounded-md bg-transparent px-2 font-heading text-lg font-semibold outline-none placeholder:text-muted-foreground/70 focus-visible:bg-muted/60"
        />
        {canEdit ? (
          <>
            <Tooltip>
              <TooltipTrigger render={<Button variant="ghost" size="icon-lg" aria-label="Undo" disabled={!canUndo} onClick={undo} />}>
                <Undo2 />
              </TooltipTrigger>
              <TooltipContent>Undo</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger render={<Button variant="ghost" size="icon-lg" aria-label="Redo" disabled={!canRedo} onClick={redo} className="max-sm:hidden" />}>
                <Redo2 />
              </TooltipTrigger>
              <TooltipContent>Redo</TooltipContent>
            </Tooltip>
          </>
        ) : null}
        <Button variant={canEdit ? "default" : "outline"} className="h-9 max-sm:px-2.5" onClick={() => setSharing(true)}>
          <UserPlus /> <span className="max-sm:sr-only">Share</span>
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" size="icon-lg" aria-label="Trip options" />}>
            <MoreVertical />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            {canEdit ? (
              <DropdownMenuItem disabled={!canRedo} onClick={redo} className="sm:hidden">
                <Redo2 /> Redo
              </DropdownMenuItem>
            ) : null}
            {role === "owner" ? (
              <DropdownMenuItem variant="destructive" onClick={() => setConfirm("trash")}>
                <Trash2 /> Move to trash
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem variant="destructive" onClick={() => setConfirm("leave")}>
                <LogOut /> Leave trip
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className="flex items-center gap-2 px-2 pb-2 lg:px-3">
        {canEdit ? (
          <DateRangePicker start={trip.startDate} end={trip.endDate} onChange={setDates} variant="ghost" className="h-8 text-muted-foreground" />
        ) : (
          <span className="px-2 text-sm text-muted-foreground">{trip.startDate ? fmtDateRange(trip.startDate, trip.endDate) : "No dates yet"}</span>
        )}
        {deleted ? <Badge variant="destructive">In trash</Badge> : null}
        {role !== "owner" && role !== "edit" ? <Badge variant="secondary">{ROLE_LABEL[role]}</Badge> : null}
        <span className="flex-1" />
        {canEdit || role === "suggest" ? <SaveStatus /> : null}
        <button
          type="button"
          onClick={() => setSharing(true)}
          aria-label={`${members.length} ${members.length === 1 ? "person" : "people"} on this trip`}
          className="flex shrink-0 items-center rounded-full pl-1.5 outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          {shown.map((m) => (
            <Avatar key={m.userId} className="-ml-1.5 size-7 ring-2 ring-background">
              {m.image ? <AvatarImage src={m.image} alt="" /> : null}
              <AvatarFallback className="text-[0.65rem]">{initials(m.name)}</AvatarFallback>
            </Avatar>
          ))}
          {members.length > shown.length ? <span className="ml-1 text-xs text-muted-foreground">+{members.length - shown.length}</span> : null}
        </button>
      </div>

      <ShareDialog open={sharing} onOpenChange={setSharing} />

      <AlertDialog open={confirm !== null} onOpenChange={(o) => !o && !busy && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm === "leave" ? "Leave this trip?" : "Move this trip to the trash?"}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirm === "leave"
                ? "You'll lose access until someone sends you a new invite link."
                : "Tripmates lose access while it's in the trash. You can restore it from the home screen."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={busy} onClick={run}>
              {confirm === "leave" ? "Leave trip" : "Move to trash"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </header>
  );
}
