"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Globe, Link2, Loader2, UserMinus } from "lucide-react";
import { toast } from "sonner";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { api, errorMessage } from "@/lib/client/http";
import { initials } from "@/lib/format";
import { ROLE_LABEL, type Role } from "@/lib/trip/types";
import { useTrip } from "./store";

interface LinkInfo {
  token: string;
  kind: "invite" | "public";
  role: Role;
}
type InviteRole = "edit" | "suggest" | "view";

const INVITE_ROLES: { value: InviteRole; label: string; help: string }[] = [
  { value: "edit", label: "Can edit", help: "Change anything in the trip" },
  { value: "suggest", label: "Can suggest", help: "Propose places and notes for you to accept" },
  { value: "view", label: "Can view", help: "See the trip, change nothing" },
];
const ROLE_ITEMS = INVITE_ROLES.map((r) => ({ value: r.value, label: r.label }));

async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`${what} copied`);
  } catch {
    toast.error("Couldn't copy. Select the link and copy it by hand.");
  }
}

export function ShareDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const tripId = useTrip((s) => s.trip.id);
  const members = useTrip((s) => s.members);
  const role = useTrip((s) => s.role);
  const userId = useTrip((s) => s.userId);
  const canEdit = useTrip((s) => s.canEdit);
  const refresh = useTrip((s) => s.refresh);
  const [links, setLinks] = useState<LinkInfo[] | null>(null);
  const [inviteRole, setInviteRole] = useState<InviteRole>("edit");
  const [busy, setBusy] = useState<string | null>(null);
  const origin = typeof window === "undefined" ? "" : window.location.origin;

  useEffect(() => {
    if (!open || !canEdit) return;
    let live = true;
    api<{ links: LinkInfo[] }>(`/api/trips/${tripId}/share`)
      .then((r) => live && setLinks(r.links))
      .catch((err) => toast.error(errorMessage(err)));
    return () => {
      live = false;
    };
  }, [open, canEdit, tripId]);

  const publicLink = links?.find((l) => l.kind === "public") ?? null;
  const publicUrl = publicLink ? `${origin}/s/${publicLink.token}` : "";

  const guard = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try {
      await fn();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const copyInvite = () =>
    guard("invite", async () => {
      const existing = links?.find((l) => l.kind === "invite" && l.role === inviteRole);
      const token = existing?.token ?? (await api<{ token: string }>(`/api/trips/${tripId}/share`, { body: { kind: "invite", role: inviteRole } })).token;
      if (!existing) setLinks((l) => [...(l ?? []), { token, kind: "invite", role: inviteRole }]);
      await copy(`${origin}/join/${token}`, "Invite link");
    });

  const resetInvites = () =>
    guard("reset", async () => {
      for (const l of links?.filter((x) => x.kind === "invite") ?? []) {
        await api(`/api/trips/${tripId}/share`, { method: "DELETE", body: { token: l.token } });
      }
      setLinks((l) => (l ?? []).filter((x) => x.kind !== "invite"));
      toast.success("Old invite links no longer work");
    });

  const togglePublic = (on: boolean) =>
    guard("public", async () => {
      if (on) {
        const { token } = await api<{ token: string }>(`/api/trips/${tripId}/share`, { body: { kind: "public" } });
        setLinks((l) => [...(l ?? []), { token, kind: "public", role: "view" }]);
      } else if (publicLink) {
        await api(`/api/trips/${tripId}/share`, { method: "DELETE", body: { token: publicLink.token } });
        setLinks((l) => (l ?? []).filter((x) => x.token !== publicLink.token));
      }
    });

  const setMemberRole = (memberId: string, next: InviteRole | null) =>
    guard(memberId, async () => {
      await api(`/api/trips/${tripId}/members`, { method: "PATCH", body: { userId: memberId, role: next } });
      await refresh();
    });

  const hasInvites = Boolean(links?.some((l) => l.kind === "invite"));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Share trip</DialogTitle>
          <DialogDescription>Invite tripmates with a link. They sign in, then join with the access you chose.</DialogDescription>
        </DialogHeader>

        {canEdit ? (
          <section className="space-y-3">
            <h3 className="font-heading text-lg font-bold tracking-tight">Invite by link</h3>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Select items={ROLE_ITEMS} value={inviteRole} onValueChange={(v) => v && setInviteRole(v as InviteRole)}>
                <SelectTrigger className="flex-1" aria-label="Access for people who join">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {INVITE_ROLES.map((r) => (
                    <SelectItem key={r.value} value={r.value}>
                      {r.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button className="h-12 px-6 text-base font-semibold" onClick={copyInvite} disabled={busy === "invite" || links === null}>
                {busy === "invite" ? <Loader2 className="animate-spin" /> : <Link2 />} Copy invite link
              </Button>
            </div>
            <p className="text-[13px] text-muted-foreground">
              {INVITE_ROLES.find((r) => r.value === inviteRole)?.help}. Anyone who has the link can join, so share it only with your tripmates.
            </p>
            {hasInvites ? (
              <Button variant="ghost" className="-ml-3 h-11 px-3 text-sm text-muted-foreground" onClick={resetInvites} disabled={busy === "reset"}>
                Turn off existing invite links
              </Button>
            ) : null}
          </section>
        ) : null}

        <section className="space-y-2">
          <h3 className="font-heading text-lg font-bold tracking-tight">On this trip</h3>
          <ul>
            {members.map((m) => {
              const isMe = m.userId === userId;
              const manage = role === "owner" && m.role !== "owner";
              return (
                <li key={m.userId} className="flex min-h-14 items-center gap-3 border-t border-border/70 py-2 first:border-t-0">
                  <Avatar className="size-10">
                    {m.image ? <AvatarImage src={m.image} alt="" /> : null}
                    <AvatarFallback className="bg-primary-soft font-semibold text-primary-strong">{initials(m.name)}</AvatarFallback>
                  </Avatar>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-base font-semibold">
                      {m.name}
                      {isMe ? <span className="font-normal text-muted-foreground"> (you)</span> : null}
                    </p>
                    {m.email ? <p className="truncate text-[13px] text-muted-foreground">{m.email}</p> : null}
                  </div>
                  {manage ? (
                    <>
                      <Select items={ROLE_ITEMS} value={m.role} onValueChange={(v) => v && v !== m.role && setMemberRole(m.userId, v as InviteRole)} disabled={busy === m.userId}>
                        <SelectTrigger size="sm" className="w-auto" aria-label={`Access for ${m.name}`}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent align="end">
                          {INVITE_ROLES.map((r) => (
                            <SelectItem key={r.value} value={r.value}>
                              {r.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Button variant="ghost" size="icon-sm" className="size-11 text-muted-foreground" aria-label={`Remove ${m.name}`} onClick={() => setMemberRole(m.userId, null)} disabled={busy === m.userId}>
                        <UserMinus />
                      </Button>
                    </>
                  ) : (
                    <span className="shrink-0 rounded-full bg-secondary px-3 py-1 text-[13px] font-semibold text-secondary-foreground">{ROLE_LABEL[m.role]}</span>
                  )}
                </li>
              );
            })}
          </ul>
        </section>

        {canEdit ? (
          <section className="space-y-3 border-t border-dashed border-dash pt-4">
            <div className="flex min-h-14 items-center gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-[14px] bg-primary-soft text-primary-strong">
                <Globe className="size-5" />
              </span>
              <div className="min-w-0 flex-1">
                <label htmlFor="public-link" className="text-base font-semibold">
                  Read-only link
                </label>
                <p className="text-[13px] text-muted-foreground">Anyone with this link can see the plan without signing in. Attached files stay private.</p>
              </div>
              <Switch id="public-link" checked={Boolean(publicLink)} onCheckedChange={togglePublic} disabled={busy === "public" || links === null} />
            </div>
            {publicLink ? (
              <div className="flex gap-2">
                <input
                  readOnly
                  value={publicUrl}
                  aria-label="Read-only link"
                  onFocus={(e) => e.currentTarget.select()}
                  className="h-12 min-w-0 flex-1 rounded-[14px] border-[1.5px] border-input bg-muted/50 px-3.5 font-mono text-xs outline-none focus-visible:border-primary focus-visible:ring-4 focus-visible:ring-primary/15"
                />
                <Button variant="secondary" className="h-12 px-5 text-base font-semibold" onClick={() => copy(publicUrl, "Link")}>
                  <Copy /> Copy
                </Button>
              </div>
            ) : null}
          </section>
        ) : null}

        {links === null && canEdit ? null : (
          <p className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
            <Check className="size-3.5" /> Changes to access apply straight away.
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
