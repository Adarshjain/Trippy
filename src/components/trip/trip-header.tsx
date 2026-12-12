"use client";

import { createContext, useContext, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, CloudOff, ImageOff, Images, Loader2, LogOut, MoreVertical, Redo2, Trash2, Undo2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { cn } from "cn";
import { DateRangePicker } from "@/components/app/date-range-picker";
import { Logo, LogoMark } from "@/components/app/logo";
import { PeopleStack } from "@/components/app/people-stack";
import { CoverCredit, coverPhoto, TripCover, tripMoment } from "@/components/app/trip-cover";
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
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { api, errorMessage } from "@/lib/client/http";
import { fmtTripDates, tripDays } from "@/lib/format";
import { setDatesOps } from "@/lib/trip/ops";
import { ROLE_LABEL, type TripCover as Cover } from "@/lib/trip/types";
import { ShareDialog } from "./share-dialog";
import { newId, useTrip, useTripStore } from "./store";

/** What the bars and the banner at the top of a trip can ask for. The dialogs themselves live in TripChrome. */
interface Chrome {
  share: () => void;
  ask: (what: "trash" | "leave") => void;
  setDates: (start: string | null, end: string | null) => void;
  changeCover: (action: "next" | "remove") => void;
}
const ChromeContext = createContext<Chrome | null>(null);
function useChrome() {
  const chrome = useContext(ChromeContext);
  if (!chrome) throw new Error("Trip bars must be used inside TripChrome");
  return chrome;
}

export function TripChrome({ children }: { children: React.ReactNode }) {
  const store = useTripStore();
  const router = useRouter();
  const [sharing, setSharing] = useState(false);
  const [confirm, setConfirm] = useState<"trash" | "leave" | null>(null);
  const [busy, setBusy] = useState(false);

  const chrome: Chrome = {
    share: () => setSharing(true),
    ask: setConfirm,
    setDates(start, end) {
      const s = store.getState();
      const removed = s.sections.filter((x) => x.kind === "day" && x.date && start && end && (x.date < start || x.date > end));
      const affected = s.blocks.filter((b) => removed.some((r) => r.id === b.sectionId)).length;
      s.dispatch(setDatesOps({ trip: s.trip, sections: s.sections, blocks: s.blocks, expenses: s.expenses }, start, end, newId));
      if (affected) {
        toast(`Dates changed. ${affected} ${affected === 1 ? "item" : "items"} from removed days ${affected === 1 ? "was" : "were"} affected.`, {
          action: { label: "Undo", onClick: () => store.getState().undo() },
        });
      }
    },
    async changeCover(action) {
      try {
        const { cover } = await api<{ cover: Cover | null }>(`/api/trips/${store.getState().trip.id}/cover`, { body: { action } });
        store.getState().setCover(cover);
      } catch (err) {
        toast.error(errorMessage(err));
      }
    },
  };

  const run = async () => {
    const { trip, userId } = store.getState();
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

  return (
    <ChromeContext.Provider value={chrome}>
      {children}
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
    </ChromeContext.Provider>
  );
}

/** White round buttons that sit on top of the cover photo. */
const ON_PHOTO =
  "border-0 bg-white text-[#1b2738] shadow-[0_2px_8px_rgb(16_24_40/0.18)] hover:bg-white/90 hover:text-[#1b2738] aria-expanded:bg-white aria-expanded:text-[#1b2738] dark:bg-white dark:hover:bg-white/90";

/** "Saving" / "Offline" / "Saved". `quiet` shows nothing once everything is saved. */
function SaveStatus({ quiet, className }: { quiet?: boolean; className?: string }) {
  const state = useTrip((s) => s.saveState);
  const show = useTrip((s) => s.canContribute);
  if (!show) return null;
  return (
    <span className={cn("flex items-center gap-1.5 text-[13px] text-muted-foreground", className)} role="status" aria-live="polite">
      {state === "saving" ? (
        <>
          <Loader2 className="size-3.5 animate-spin" /> Saving
        </>
      ) : state === "offline" ? (
        <>
          <CloudOff className="size-3.5" /> Offline, will retry
        </>
      ) : quiet ? null : (
        <>
          <Check className="size-3.5" /> Saved
        </>
      )}
    </span>
  );
}

function TripMenu({ onPhoto }: { onPhoto?: boolean }) {
  const { ask, changeCover } = useChrome();
  const role = useTrip((s) => s.role);
  const canEdit = useTrip((s) => s.canEdit);
  const canRedo = useTrip((s) => s.redoStack.length > 0);
  const redo = useTrip((s) => s.redo);
  const hasPhoto = useTrip((s) => Boolean(coverPhoto(s.cover)));
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant={onPhoto ? "secondary" : "ghost"} size="icon" className={cn("shrink-0", onPhoto ? cn("size-11", ON_PHOTO) : "size-11 lg:size-10")} aria-label="Trip options" />}
      >
        <MoreVertical className="size-5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        {canEdit ? (
          <>
            <DropdownMenuItem disabled={!canRedo} onClick={redo} className="lg:hidden">
              <Redo2 /> Redo
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => changeCover("next")}>
              <Images /> {hasPhoto ? "Change cover photo" : "Find a cover photo"}
            </DropdownMenuItem>
            {hasPhoto ? (
              <DropdownMenuItem onClick={() => changeCover("remove")}>
                <ImageOff /> Remove cover photo
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuSeparator />
          </>
        ) : null}
        {role === "owner" ? (
          <DropdownMenuItem variant="destructive" onClick={() => ask("trash")}>
            <Trash2 /> Move to trash
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem variant="destructive" onClick={() => ask("leave")}>
            <LogOut /> Leave trip
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function UndoButton({ onPhoto, className }: { onPhoto?: boolean; className?: string }) {
  const canUndo = useTrip((s) => s.undoStack.length > 0);
  const undo = useTrip((s) => s.undo);
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant={onPhoto ? "secondary" : "ghost"}
            size="icon"
            aria-label="Undo"
            disabled={!canUndo}
            onClick={undo}
            className={cn("shrink-0", onPhoto ? cn("size-11", ON_PHOTO) : "size-11 lg:size-10", className)}
          />
        }
      >
        <Undo2 className="size-5" />
      </TooltipTrigger>
      <TooltipContent>Undo</TooltipContent>
    </Tooltip>
  );
}

const CHIP = "inline-flex shrink-0 items-center gap-1.5 rounded-full bg-white py-1 pr-2.5 pl-2 text-[12.5px] leading-4 font-bold text-[#1b2738]";
const DOT = { soon: "bg-coral", now: "bg-lagoon", past: "bg-[#8a94a6]", someday: "bg-sun" } as const;

/**
 * The small bar used on phones wherever the big banner isn't: over the map, on the budget,
 * and sliding in (`floating`) once the plan has been scrolled past the banner.
 */
export function TripTopBar({ floating, shown = true }: { floating?: boolean; shown?: boolean }) {
  const { share } = useChrome();
  const title = useTrip((s) => s.trip.title) || "Untitled trip";
  const canEdit = useTrip((s) => s.canEdit);
  const shareToken = useTrip((s) => s.shareToken);
  const Title = floating ? "p" : "h1";
  return (
    <div
      inert={floating && !shown}
      className={cn(
        "glass-blur z-30 flex items-center gap-1.5 border-b border-(--glass-line) bg-background/55 px-3 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2 lg:hidden",
        floating ? "fixed inset-x-0 top-0 shadow-[0_4px_16px_rgb(27_39_56/0.08)] transition duration-200" : "sticky top-0",
        floating && !shown && "pointer-events-none -translate-y-full opacity-0",
      )}
    >
      {shareToken ? (
        <Link href="/" aria-label="Trippy home" className="grid size-11 shrink-0 place-items-center rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
          <LogoMark />
        </Link>
      ) : (
        <Button variant="secondary" size="icon" className="size-11 shrink-0" nativeButton={false} render={<Link href="/" />} aria-label="Back to all trips">
          <ArrowLeft className="size-5" />
        </Button>
      )}
      <Title className="min-w-0 flex-1 truncate px-1.5 font-heading text-lg leading-tight font-bold tracking-tight">{title}</Title>
      {shareToken ? (
        <span className="shrink-0 rounded-full bg-secondary px-3 py-1.5 text-[13px] font-semibold">View only</span>
      ) : (
        <>
          <SaveStatus quiet className="shrink-0 [&>svg]:size-4" />
          {canEdit ? <UndoButton /> : null}
          <Button variant="secondary" size="icon" className="size-11 shrink-0 bg-primary-soft text-primary-strong hover:bg-primary-soft" aria-label="Invite people" onClick={share}>
            <UserPlus className="size-5" />
          </Button>
          <TripMenu />
        </>
      )}
    </div>
  );
}

/** The row above the banner on wide screens: back, save state, undo/redo, who's on the trip, invite. */
export function TripDesktopBar() {
  const { share } = useChrome();
  const canEdit = useTrip((s) => s.canEdit);
  const members = useTrip((s) => s.members);
  const shareToken = useTrip((s) => s.shareToken);
  const canRedo = useTrip((s) => s.redoStack.length > 0);
  const redo = useTrip((s) => s.redo);
  if (shareToken) {
    return (
      <div className="hidden items-center justify-between gap-3 px-5 pt-4 pb-3 lg:flex">
        <Link href="/" aria-label="Trippy home" className="rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
          <Logo />
        </Link>
        <span className="rounded-full bg-secondary px-3.5 py-2 text-sm font-semibold">View only</span>
      </div>
    );
  }
  return (
    <div className="hidden items-center justify-between gap-2.5 px-5 pt-4 pb-3 lg:flex">
      <Button variant="ghost" nativeButton={false} render={<Link href="/" />} className="-ml-2 h-11 gap-1.5 pr-3.5 pl-2 text-[15px] font-semibold">
        <ArrowLeft className="size-[18px]" /> All trips
      </Button>
      <div className="flex min-w-0 items-center gap-1.5">
        <SaveStatus className="mr-1.5" />
        {canEdit ? (
          <>
            <UndoButton />
            <Tooltip>
              <TooltipTrigger render={<Button variant="ghost" size="icon" className="size-10 shrink-0" aria-label="Redo" disabled={!canRedo} onClick={redo} />}>
                <Redo2 className="size-5" />
              </TooltipTrigger>
              <TooltipContent>Redo</TooltipContent>
            </Tooltip>
          </>
        ) : null}
        <button
          type="button"
          onClick={share}
          aria-label={`${members.length} ${members.length === 1 ? "person" : "people"} on this trip`}
          className="mx-1 shrink-0 rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <PeopleStack people={members.slice(0, 4)} total={members.length} size={30} ring="border-background" />
        </button>
        <Button
          variant={canEdit ? "default" : "secondary"}
          className={cn("h-11 gap-1.5 pr-[18px] pl-3.5 text-[15px] font-semibold", canEdit && "shadow-[0_4px_12px_rgb(10_124_140/0.28)] dark:shadow-none")}
          onClick={share}
        >
          <UserPlus className="size-[18px]" /> Invite
        </Button>
        <TripMenu />
      </div>
    </div>
  );
}

/** The cover photo with the trip's name, countdown and dates on it. On phones it also carries back, undo, invite and the menu. */
export function TripBanner() {
  const { share, setDates } = useChrome();
  const trip = useTrip((s) => s.trip);
  const cover = useTrip((s) => s.cover);
  const role = useTrip((s) => s.role);
  const canEdit = useTrip((s) => s.canEdit);
  const shareToken = useTrip((s) => s.shareToken);
  const deleted = useTrip((s) => s.deleted);
  const places = useTrip((s) => s.blocks.reduce((n, b) => n + Number(b.type === "place"), 0));
  const dispatch = useTrip((s) => s.dispatch);

  const moment = tripMoment(trip.startDate, trip.endDate);
  const days = tripDays(trip.startDate, trip.endDate);
  const dates = fmtTripDates(trip.startDate, trip.endDate);
  const counts = [days > 1 ? `${days} days` : null, `${places} ${places === 1 ? "place" : "places"}`].filter(Boolean).join(" · ");
  const shadow = "[text-shadow:0_1px_4px_rgb(16_24_40/0.5)]";
  const title = "w-full min-w-0 font-heading text-[27px] leading-[1.1] font-bold tracking-[-0.02em] text-white [text-shadow:0_1px_6px_rgb(16_24_40/0.45)] lg:text-[30px]";

  return (
    <div className="relative h-[calc(156px+env(safe-area-inset-top))] shrink-0 overflow-hidden bg-primary lg:mx-5 lg:h-34 lg:rounded-[22px]">
      <TripCover cover={cover} seed={trip.id} title={trip.title} wide className="absolute inset-0" />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_bottom,rgb(16_24_40/0.18)_0%,rgb(16_24_40/0)_34%,rgb(16_24_40/0.82)_100%)]"
      />

      <div className="absolute inset-x-3 top-[max(0.75rem,env(safe-area-inset-top))] flex items-center gap-2 lg:hidden">
        {shareToken ? (
          <Link href="/" aria-label="Trippy home" className={cn("grid size-11 shrink-0 place-items-center rounded-full outline-none focus-visible:ring-3 focus-visible:ring-white/70", ON_PHOTO)}>
            <LogoMark className="size-7" />
          </Link>
        ) : (
          <Button variant="secondary" size="icon" className={cn("size-11 shrink-0", ON_PHOTO)} nativeButton={false} render={<Link href="/" />} aria-label="Back to all trips">
            <ArrowLeft className="size-5" />
          </Button>
        )}
        <span className="flex-1" />
        {shareToken ? null : (
          <>
            {canEdit ? <UndoButton onPhoto /> : null}
            <Button variant="secondary" className={cn("h-11 gap-1.5 pr-4 pl-[13px] text-[15px] font-semibold", ON_PHOTO)} onClick={share}>
              <UserPlus className="size-[18px]" /> Invite
            </Button>
            <TripMenu onPhoto />
          </>
        )}
      </div>

      <div className="absolute inset-x-3 top-[calc(max(0.75rem,env(safe-area-inset-top))+48px)] flex items-start justify-between gap-2 lg:top-2.5">
        <SaveStatus quiet className="rounded-full bg-[rgb(16_24_40/0.72)] px-2 py-[3px] text-[11px] leading-4 font-medium text-white empty:hidden lg:hidden" />
        <CoverCredit cover={cover} className="ml-auto min-w-0" />
      </div>

      <div className="absolute inset-x-4 bottom-3.5 flex flex-col gap-[3px] text-white lg:inset-x-[18px] lg:gap-1">
        {canEdit ? (
          <input
            value={trip.title}
            onChange={(e) => dispatch([{ t: "trip.update", patch: { title: e.target.value } }], { key: "trip:title" })}
            placeholder="Untitled trip"
            aria-label="Trip name"
            maxLength={200}
            className={cn(title, "-mx-1.5 h-9 w-[calc(100%+0.75rem)] rounded-lg bg-transparent px-1.5 outline-none placeholder:text-white/70 focus-visible:bg-white/15 lg:h-10")}
          />
        ) : (
          <h1 className={cn(title, "truncate")}>{trip.title || "Untitled trip"}</h1>
        )}
        <div className="flex min-h-7 flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className={CHIP}>
            <span className={cn("size-2 rounded-full", DOT[moment.tone])} />
            {moment.label}
          </span>
          {deleted ? <span className={cn(CHIP, "bg-coral pl-2.5 text-white")}>In trash</span> : null}
          {shareToken ? (
            <span className={cn(CHIP, "pl-2.5")}>View only</span>
          ) : role !== "owner" && role !== "edit" ? (
            <span className={cn(CHIP, "pl-2.5")}>{ROLE_LABEL[role]}</span>
          ) : null}
          <span className={cn("flex min-w-0 items-center gap-1.5 text-sm font-medium lg:text-[14.5px]", shadow)}>
            {canEdit ? (
              <DateRangePicker
                start={trip.startDate}
                end={trip.endDate}
                onChange={setDates}
                variant="ghost"
                label={dates}
                className={cn(
                  "relative -mx-1.5 h-7 gap-1.5 px-1.5 text-sm font-medium text-white before:absolute before:inset-x-0 before:-inset-y-2 hover:bg-white/20 hover:text-white aria-expanded:bg-white/20 aria-expanded:text-white lg:text-[14.5px] dark:hover:bg-white/20",
                  shadow,
                )}
              />
            ) : (
              <span className="shrink-0">{dates}</span>
            )}
            <span className="truncate">· {counts}</span>
          </span>
        </div>
      </div>
    </div>
  );
}
