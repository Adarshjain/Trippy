"use client";

import { useRef, useState } from "react";
import type { StoreApi } from "zustand";
import { FileText, Loader2, Paperclip, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api, errorMessage } from "@/lib/client/http";
import { fmtBytes } from "@/lib/format";
import type { AttachmentInfo } from "@/lib/trip/types";
import { useTrip, type TripState } from "./store";

const MAX = 4 * 1024 * 1024;
const ACCEPT = "application/pdf,image/jpeg,image/png,image/webp,image/heic,text/plain";

async function uploadAttachment(tripId: string, blockId: string, file: File): Promise<AttachmentInfo> {
  const form = new FormData();
  form.set("file", file);
  form.set("blockId", blockId);
  const res = await fetch(`/api/trips/${tripId}/attachments`, { method: "POST", body: form });
  const data = (await res.json().catch(() => null)) as { attachment?: AttachmentInfo; error?: string } | null;
  if (!res.ok || !data?.attachment) throw new Error(data?.error ?? "Upload failed");
  return data.attachment;
}

/** Opens the file picker and hands back the files that are small enough to attach. */
function AttachButton({ busy = false, onFiles }: { busy?: boolean; onFiles: (files: File[]) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        hidden
        multiple
        accept={ACCEPT}
        onChange={(e) => {
          const picked = [...(e.target.files ?? [])];
          e.target.value = "";
          const ok = picked.filter((f) => f.size <= MAX);
          if (ok.length < picked.length) toast.error("Files can be up to 4 MB");
          if (ok.length) onFiles(ok);
        }}
      />
      <Button type="button" variant="secondary" className="h-11 px-4 text-sm font-semibold" disabled={busy} onClick={() => input.current?.click()}>
        {busy ? <Loader2 className="animate-spin" /> : <Paperclip />} {busy ? "Uploading…" : "Attach a PDF or photo"}
      </Button>
    </>
  );
}

function FileRow({ name, size, href, onRemove }: { name: string; size: number; href?: string; onRemove?: () => void }) {
  return (
    <li className="flex min-h-11 items-center gap-2 rounded-[14px] border bg-card py-1 pr-1 pl-3 text-sm">
      <FileText className="size-4 shrink-0 text-primary-strong" />
      {href ? (
        <a href={href} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 truncate underline-offset-2 hover:underline">
          {name}
        </a>
      ) : (
        <span className="min-w-0 flex-1 truncate">{name}</span>
      )}
      <span className={onRemove ? "shrink-0 text-xs text-muted-foreground" : "shrink-0 pr-2 text-xs text-muted-foreground"}>{fmtBytes(size)}</span>
      {onRemove ? (
        <Button type="button" variant="ghost" size="icon-sm" className="size-11" aria-label={`Remove ${name}`} onClick={onRemove}>
          <X />
        </Button>
      ) : null}
    </li>
  );
}

/** Files attached to one block (tickets, confirmations). Only trip members can open them. */
export function Attachments({ blockId, editable }: { blockId: string; editable: boolean }) {
  const tripId = useTrip((s) => s.trip.id);
  const all = useTrip((s) => s.attachments);
  const setAttachments = useTrip((s) => s.setAttachments);
  const shared = useTrip((s) => s.shareToken !== null);
  const [busy, setBusy] = useState(false);
  const files = all.filter((a) => a.blockId === blockId);
  if (shared || (!files.length && !editable)) return null;

  const upload = async (picked: File[]) => {
    setBusy(true);
    for (const file of picked) {
      try {
        const added = await uploadAttachment(tripId, blockId, file);
        setAttachments((list) => [...list, added]);
      } catch (err) {
        toast.error(errorMessage(err));
      }
    }
    setBusy(false);
  };

  const remove = async (a: AttachmentInfo) => {
    try {
      await api(`/api/attachments/${a.id}`, { method: "DELETE" });
      setAttachments((list) => list.filter((x) => x.id !== a.id));
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <div className="space-y-1.5">
      {files.length ? (
        <ul className="space-y-1">
          {files.map((a) => (
            <FileRow key={a.id} name={a.name} size={a.size} href={`/api/attachments/${a.id}`} onRemove={editable ? () => remove(a) : undefined} />
          ))}
        </ul>
      ) : null}
      {editable ? <AttachButton busy={busy} onFiles={upload} /> : null}
    </div>
  );
}

/** Files chosen for a booking that is still being filled in. They are uploaded once the booking itself is saved. */
export function PendingAttachments({ files, onChange }: { files: File[]; onChange: (files: File[]) => void }) {
  return (
    <div className="space-y-1.5">
      {files.length ? (
        <ul className="space-y-1">
          {files.map((f, i) => (
            <FileRow key={`${f.name}:${f.size}:${i}`} name={f.name} size={f.size} onRemove={() => onChange(files.filter((_, j) => j !== i))} />
          ))}
        </ul>
      ) : null}
      <AttachButton onFiles={(more) => onChange([...files, ...more])} />
    </div>
  );
}

const SAVE_WAIT_MS = 30000;

/**
 * Uploads files for a block that was only just created. An upload is refused until the server knows
 * the block, so this waits for the edit queue to drain first.
 */
export async function attachWhenSaved(store: StoreApi<TripState>, blockId: string, files: File[]) {
  if (!files.length) return;
  const label = files.length === 1 ? files[0].name : `${files.length} files`;
  const id = toast.loading(`Attaching ${label}…`);
  const fail = (why: string) => toast.error(`Couldn't attach ${label}`, { id, description: `${why} The booking is saved: open it to attach the file again.` });
  const until = Date.now() + SAVE_WAIT_MS;
  while (store.getState().hasPending()) {
    if (Date.now() > until) return void fail("The trip hasn't finished saving.");
    await new Promise((r) => setTimeout(r, 150));
  }
  const tripId = store.getState().trip.id;
  const failed: string[] = [];
  let why = "";
  for (const file of files) {
    try {
      const added = await uploadAttachment(tripId, blockId, file);
      store.getState().setAttachments((list) => [...list, added]);
    } catch (err) {
      failed.push(file.name);
      why = errorMessage(err);
    }
  }
  if (!failed.length) toast.success(`Attached ${label}`, { id });
  else toast.error(`Couldn't attach ${failed.join(", ")}`, { id, description: `${why}. The booking is saved: open it to attach the file again.` });
}
