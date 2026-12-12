"use client";

import { useRef, useState } from "react";
import { FileText, Loader2, Paperclip, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api, errorMessage } from "@/lib/client/http";
import { fmtBytes } from "@/lib/format";
import type { AttachmentInfo } from "@/lib/trip/types";
import { useTrip } from "./store";

const MAX = 4 * 1024 * 1024;

/** Files attached to one block (tickets, confirmations). Only trip members can open them. */
export function Attachments({ blockId, editable }: { blockId: string; editable: boolean }) {
  const tripId = useTrip((s) => s.trip.id);
  const all = useTrip((s) => s.attachments);
  const setAttachments = useTrip((s) => s.setAttachments);
  const shared = useTrip((s) => s.shareToken !== null);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const files = all.filter((a) => a.blockId === blockId);
  if (shared || (!files.length && !editable)) return null;

  const upload = async (file: File) => {
    if (file.size > MAX) {
      toast.error("Files can be up to 4 MB");
      return;
    }
    setBusy(true);
    try {
      const form = new FormData();
      form.set("file", file);
      form.set("blockId", blockId);
      const res = await fetch(`/api/trips/${tripId}/attachments`, { method: "POST", body: form });
      const data = (await res.json().catch(() => null)) as { attachment?: AttachmentInfo; error?: string } | null;
      if (!res.ok || !data?.attachment) throw new Error(data?.error ?? "Upload failed");
      setAttachments((list) => [...list, data.attachment!]);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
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
            <li key={a.id} className="flex items-center gap-2 min-h-11 rounded-[14px] border bg-card py-1 pr-1 pl-3 text-sm">
              <FileText className="size-4 shrink-0 text-primary-strong" />
              <a
                href={`/api/attachments/${a.id}`}
                target="_blank"
                rel="noopener noreferrer"
                className="min-w-0 flex-1 truncate underline-offset-2 hover:underline"
              >
                {a.name}
              </a>
              <span className="shrink-0 text-xs text-muted-foreground">{fmtBytes(a.size)}</span>
              {editable ? (
                <Button variant="ghost" size="icon-sm" className="size-11" aria-label={`Remove ${a.name}`} onClick={() => remove(a)}>
                  <X />
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {editable ? (
        <>
          <input
            ref={input}
            type="file"
            hidden
            accept="application/pdf,image/jpeg,image/png,image/webp,image/heic,text/plain"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void upload(file);
            }}
          />
          <Button variant="secondary" className="h-11 px-4 text-sm font-semibold" disabled={busy} onClick={() => input.current?.click()}>
            {busy ? <Loader2 className="animate-spin" /> : <Paperclip />} {busy ? "Uploading…" : "Attach a PDF or photo"}
          </Button>
        </>
      ) : null}
    </div>
  );
}
