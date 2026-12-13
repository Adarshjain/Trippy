"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowLeft, Check, ClipboardCopy, FileUp, ListChecks, Loader2, MapPin, MapPinOff, StickyNote } from "lucide-react";
import { toast } from "sonner";
import { UserMenu, type Viewer } from "@/components/app/user-menu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { api, errorMessage } from "@/lib/client/http";
import { RESERVATION_META } from "@/components/trip/reservations";
import { fmtDateRange, fmtDay, fmtShort } from "@/lib/format";
import { AI_IMPORT_PROMPT, ImportError, parseAiItinerary } from "@/lib/import/ai";
import { countPlaces, type ImportItem, type ImportPlan, type ImportResult } from "@/lib/import/plan";
import { parseWanderlogPage } from "@/lib/import/wanderlog";
import { docToText } from "@/lib/rich";

interface Match {
  placeId: string;
  name: string;
  address: string | null;
  lat: number | null;
  lng: number | null;
}
interface Preview extends ImportResult {
  source: "ai" | "wanderlog";
  /** False when place search isn't connected, so nothing could be looked up. */
  searched: boolean;
}

const needsMatch = (i: ImportItem) => i.type === "place" && !i.placeId && (i.lat == null || i.lng == null);
const isLocated = (i: ImportItem) => i.type === "place" && i.lat != null && i.lng != null;

/** One line for a booking row, e.g. "Hotel Aurora · Jun 24 – Jun 25" or "Train · A → B". */
function reservationSummary(item: Extract<ImportItem, { type: "reservation" }>): string {
  const label = RESERVATION_META[item.kind].label;
  if (item.kind === "lodging") {
    const stay = item.checkIn && item.checkOut ? `${fmtShort(item.checkIn)} – ${fmtShort(item.checkOut)}` : item.checkIn ? `Check-in ${fmtShort(item.checkIn)}` : "";
    return [item.name || label, stay].filter(Boolean).join(" · ");
  }
  const from = item.fromCode || item.from;
  const to = item.toCode || item.to;
  const route = from && to ? `${from} → ${to}` : from || to || "";
  const who = [item.carrier, item.number].filter(Boolean).join(" ");
  return [who ? `${label} (${who})` : label, route].filter(Boolean).join(" · ");
}

/** Looks up each named place so it gets a spot on the map. Places that can't be found are kept by name. */
async function matchPlaces(plan: ImportPlan): Promise<{ plan: ImportPlan; searched: boolean }> {
  const queries = [...new Set(plan.sections.flatMap((s) => s.items.filter(needsMatch).map((i) => (i.type === "place" ? i.query || i.name : ""))))].filter(Boolean);
  if (!queries.length) return { plan, searched: true };
  const found = new Map<string, Match | null>();
  let provider = "";
  for (let i = 0; i < queries.length; i += 100) {
    const chunk = queries.slice(i, i + 100);
    const res = await api<{ provider: string; matches: (Match | null)[] }>("/api/import/match", { body: { queries: chunk } });
    provider = res.provider;
    chunk.forEach((q, j) => found.set(q, res.matches[j] ?? null));
  }
  const sections = plan.sections.map((s) => ({
    ...s,
    items: s.items.map((item) => {
      if (item.type !== "place" || !needsMatch(item)) return item;
      const m = found.get(item.query || item.name);
      return m ? { ...item, placeId: m.placeId, name: m.name, address: m.address, lat: m.lat, lng: m.lng } : item;
    }),
  }));
  return { plan: { ...plan, sections }, searched: provider !== "mock" || [...found.values()].some(Boolean) };
}

export function ImportScreen({ user, initialTab }: { user: Viewer; initialTab: "ai" | "wanderlog" }) {
  const [preview, setPreview] = useState<Preview | null>(null);

  const ready = async (result: ImportResult, source: Preview["source"]) => {
    const matched = await matchPlaces(result.plan).catch(() => ({ plan: result.plan, searched: false }));
    setPreview({ plan: matched.plan, warnings: result.warnings, source, searched: matched.searched });
  };

  return (
    <div className="mx-auto w-full max-w-2xl px-4 pb-16">
      <header className="flex items-center gap-2 py-3">
        <Button variant="secondary" size="icon-lg" className="size-11" nativeButton={false} render={<Link href="/" />} aria-label="Back to all trips">
          <ArrowLeft />
        </Button>
        <h1 className="flex-1 font-heading text-xl font-bold tracking-tight">Import a trip</h1>
        <UserMenu user={user} />
      </header>

      {preview ? (
        <PreviewCard preview={preview} onBack={() => setPreview(null)} onChange={(plan) => setPreview({ ...preview, plan })} />
      ) : (
        <Tabs defaultValue={initialTab} className="gap-5">
          <TabsList className="h-12 w-full">
            <TabsTrigger value="ai">From an AI chat</TabsTrigger>
            <TabsTrigger value="wanderlog">From Wanderlog</TabsTrigger>
          </TabsList>
          <TabsContent value="ai">
            <AiImport onReady={(r) => ready(r, "ai")} />
          </TabsContent>
          <TabsContent value="wanderlog">
            <WanderlogImport onReady={(r) => ready(r, "wanderlog")} />
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3 rounded-[22px] border bg-card p-4">
      <h2 className="flex items-center gap-2.5 font-heading text-lg font-bold tracking-tight">
        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">{n}</span>
        {title}
      </h2>
      {children}
    </section>
  );
}

function ErrorNote({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="rounded-[14px] bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive">
      {children}
    </p>
  );
}

function AiImport({ onReady }: { onReady: (r: ImportResult) => Promise<void> }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(AI_IMPORT_PROMPT);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      toast.error("Couldn't copy. Select the text in the box and copy it by hand.");
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await onReady(parseAiItinerary(text));
    } catch (err) {
      setError(err instanceof ImportError ? err.message : errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-5">
      <p className="text-[15px] text-muted-foreground">
        Planned a trip with ChatGPT, Claude, Gemini or another chatbot? Have it write the plan in a format Trippy can read.
      </p>
      <Step n={1} title="Send this message in the same chat">
        <Textarea readOnly value={AI_IMPORT_PROMPT} aria-label="Prompt to copy" onFocus={(e) => e.currentTarget.select()} className="max-h-44 min-h-28 overflow-y-auto font-mono text-xs" />
        <Button type="button" variant="secondary" className="h-11 px-5 text-sm font-semibold" onClick={copyPrompt}>
          {copied ? <Check /> : <ClipboardCopy />} {copied ? "Copied" : "Copy prompt"}
        </Button>
      </Step>
      <Step n={2} title="Paste the chatbot's reply here">
        <Label htmlFor="ai-reply" className="sr-only">
          The chatbot&rsquo;s reply
        </Label>
        <Textarea
          id="ai-reply"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={'{ "trippy": 1, "title": "…", "days": [ … ] }'}
          spellCheck={false}
          className="max-h-72 min-h-36 overflow-y-auto font-mono text-xs"
        />
        {error ? <ErrorNote>{error}</ErrorNote> : null}
        <Button type="submit" className="h-12 px-6 text-base font-semibold" disabled={busy || !text.trim()}>
          {busy ? <Loader2 className="animate-spin" /> : null} {busy ? "Finding places" : "Preview trip"}
        </Button>
      </Step>
    </form>
  );
}

function WanderlogImport({ onReady }: { onReady: (r: ImportResult) => Promise<void> }) {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState<"link" | "file" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const fromLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy("link");
    try {
      await onReady(await api<ImportResult>("/api/import/wanderlog", { body: { url } }));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const fromFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setBusy("file");
    try {
      if (file.size > 25 * 1024 * 1024) throw new ImportError("That file is too large to be a saved trip page.");
      // The saved page is read here in the browser; only the trip plan is sent on.
      await onReady(parseWanderlogPage(await file.text()));
    } catch (err) {
      setError(err instanceof ImportError ? err.message : "Couldn't read a trip from that file. Save the trip page itself, as a web page (HTML).");
    } finally {
      setBusy(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  return (
    <div className="space-y-5">
      <p className="text-[15px] text-muted-foreground">
        Brings over lists, days, places, notes, checklists, expenses, hotels, trains, buses and ferries. Flights, rental cars and cruises aren&rsquo;t copied yet: add those by hand afterwards.
      </p>
      <form onSubmit={fromLink} className="space-y-3 rounded-[22px] border bg-card p-4">
        <h2 className="font-heading text-lg font-bold tracking-tight">Trip you can open with a link</h2>
        <p className="text-[13px] text-muted-foreground">In Wanderlog, open the trip, choose Share, and copy the view link.</p>
        <div className="flex gap-2">
          <Label htmlFor="wl-url" className="sr-only">
            Wanderlog link
          </Label>
          <Input id="wl-url" type="url" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://wanderlog.com/view/…" required className="flex-1" />
          <Button type="submit" className="h-12 px-6 text-base font-semibold" disabled={busy !== null || !url.trim()}>
            {busy === "link" ? <Loader2 className="animate-spin" /> : null} Fetch
          </Button>
        </div>
      </form>
      <div className="space-y-3 rounded-[22px] border bg-card p-4">
        <h2 className="font-heading text-lg font-bold tracking-tight">Private trip</h2>
        <p className="text-[13px] text-muted-foreground">
          Open the trip in your browser while signed in to Wanderlog, save the page (File &rsaquo; Save Page As &rsaquo; Web Page), then choose the saved file here.
        </p>
        <input ref={fileRef} type="file" accept=".html,.htm,text/html" className="sr-only" id="wl-file" onChange={(e) => fromFile(e.target.files?.[0])} />
        <Button type="button" variant="secondary" className="h-11 px-5 text-sm font-semibold" disabled={busy !== null} onClick={() => fileRef.current?.click()}>
          {busy === "file" ? <Loader2 className="animate-spin" /> : <FileUp />} Choose saved page
        </Button>
      </div>
      {error ? <ErrorNote>{error}</ErrorNote> : null}
    </div>
  );
}

function PreviewCard({ preview, onBack, onChange }: { preview: Preview; onBack: () => void; onChange: (plan: ImportPlan) => void }) {
  const router = useRouter();
  const { plan, warnings } = preview;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const places = countPlaces(plan);
  const located = plan.sections.reduce((n, s) => n + s.items.filter(isLocated).length, 0);
  const days = plan.sections.filter((s) => s.kind === "day").length;
  const expenses = plan.expenses?.length ?? 0;

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const { id } = await api<{ id: string }>("/api/import/commit", { body: { plan: { ...plan, title: plan.title.trim() || "Imported trip" } } });
      router.push(`/trip/${id}`);
      // This screen stays alive in the background; leave it ready for the next import.
      onBack();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  const notes: string[] = [...warnings];
  if (places > located) {
    notes.unshift(
      preview.searched
        ? `${places - located} of ${places} places couldn't be found on the map. They'll be added by name; you can replace them from the trip.`
        : "Place search isn't connected on this server, so places will be added by name without a map position.",
    );
  }

  return (
    <div className="space-y-5">
      <div className="space-y-1.5">
        <Label htmlFor="import-title">Trip name</Label>
        <Input id="import-title" value={plan.title} onChange={(e) => onChange({ ...plan, title: e.target.value })} maxLength={200} />
        <p className="text-[13px] text-muted-foreground">
          {[
            plan.startDate ? fmtDateRange(plan.startDate, plan.endDate) : "No dates",
            days ? `${days} ${days === 1 ? "day" : "days"}` : null,
            `${places} ${places === 1 ? "place" : "places"}`,
            expenses ? `${expenses} ${expenses === 1 ? "expense" : "expenses"}` : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      </div>

      {notes.length ? (
        <ul className="space-y-1.5 rounded-[18px] border border-sun/60 bg-sun-soft p-3.5 text-sm text-foreground">
          {notes.map((w) => (
            <li key={w} className="flex gap-2">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-coral-strong" />
              <span>{w}</span>
            </li>
          ))}
        </ul>
      ) : null}

      <ol className="space-y-3">
        {plan.sections.map((s, i) => (
          <li key={i} className="rounded-[18px] border bg-card p-4">
            <h3 className="font-heading text-base font-bold tracking-tight">
              {s.kind === "day" && s.date ? fmtDay(s.date) : s.title || "Untitled list"}
              {s.kind === "day" && s.title ? <span className="font-normal text-muted-foreground"> · {s.title}</span> : null}
            </h3>
            {s.items.length ? (
              <ul className="mt-1.5 space-y-1 text-sm">
                {s.items.map((item, j) => (
                  <li key={j} className="flex items-start gap-2">
                    {item.type === "place" ? (
                      <>
                        {isLocated(item) ? <MapPin className="mt-0.5 size-4 shrink-0 text-muted-foreground" /> : <MapPinOff className="mt-0.5 size-4 shrink-0 text-coral-strong" />}
                        <span className="min-w-0">
                          {item.name}
                          {item.address ? <span className="block truncate text-xs text-muted-foreground">{item.address}</span> : null}
                        </span>
                      </>
                    ) : item.type === "reservation" ? (
                      <>
                        {(() => {
                          const Icon = RESERVATION_META[item.kind].icon;
                          return <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />;
                        })()}
                        <span className="min-w-0">{reservationSummary(item)}</span>
                      </>
                    ) : item.type === "note" ? (
                      <>
                        <StickyNote className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                        <span className="line-clamp-2 text-muted-foreground">{docToText(item.doc) || "Note"}</span>
                      </>
                    ) : (
                      <>
                        <ListChecks className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                        <span className="text-muted-foreground">
                          {item.title || "Checklist"} ({item.items.length})
                        </span>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-sm text-muted-foreground">Nothing planned</p>
            )}
          </li>
        ))}
      </ol>

      {error ? <ErrorNote>{error}</ErrorNote> : null}
      <div className="sticky bottom-0 -mx-4 flex gap-2 glass-blur border-t border-(--glass-line) bg-background/80 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <Button variant="secondary" className="h-12 px-6 text-base font-semibold" onClick={onBack} disabled={busy}>
          Back
        </Button>
        <Button className="h-12 flex-1 text-base font-semibold" onClick={create} disabled={busy}>
          {busy ? <Loader2 className="animate-spin" /> : null} Create trip
        </Button>
      </div>
    </div>
  );
}
