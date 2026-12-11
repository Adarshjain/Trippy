"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Globe, Link2, Loader2, UserMinus } from "lucide-react";
import { toast } from "sonner";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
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
          <section className="space-y-2">
            <h3 className="text-sm font-medium">Invite by link</h3>
            <div className="flex gap-2">
              <Select items={ROLE_ITEMS} value={inviteRole} onValueChange={(v) => v && setInviteRole(v as InviteRole)}>
                <SelectTrigger className="flex-1 data-[size=default]:h-10" aria-label="Access for people who join">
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
              <Button className="h-10" onClick={copyInvite} disabled={busy === "invite" || links === null}>
                {busy === "invite" ? <Loader2 className="animate-spin" /> : <Link2 />} Copy invite link
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              {INVITE_ROLES.find((r) => r.value === inviteRole)?.help}. Anyone who has the link can join, so share it only with your tripmates.
            </p>
            {hasInvites ? (
              <Button variant="ghost" size="sm" className="-ml-2 text-muted-foreground" onClick={resetInvites} disabled={busy === "reset"}>
                Turn off existing invite links
              </Button>
            ) : null}
          </section>
        ) : null}

        <Separator />

        <section className="space-y-2">
          <h3 className="text-sm font-medium">People on this trip</h3>
          <ul className="space-y-1">
            {members.map((m) => {
              const isMe = m.userId === userId;
              const manage = role === "owner" && m.role !== "owner";
              return (
                <li key={m.userId} className="flex items-center gap-2.5 py-1">
                  <Avatar className="size-8">
                    {m.image ? <AvatarImage src={m.image} alt="" /> : null}
                    <AvatarFallback>{initials(m.name)}</AvatarFallback>
                  </Avatar>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">
                      {m.name}
                      {isMe ? <span className="font-normal text-muted-foreground"> (you)</span> : null}
                    </p>
                    {m.email ? <p className="truncate text-xs text-muted-foreground">{m.email}</p> : null}
                  </div>
                  {manage ? (
                    <>
                      <Select items={ROLE_ITEMS} value={m.role} onValueChange={(v) => v && v !== m.role && setMemberRole(m.userId, v as InviteRole)} disabled={busy === m.userId}>
                        <SelectTrigger size="sm" aria-label={`Access for ${m.name}`}>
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
                      <Button variant="ghost" size="icon-sm" aria-label={`Remove ${m.name}`} onClick={() => setMemberRole(m.userId, null)} disabled={busy === m.userId}>
                        <UserMinus />
                      </Button>
                    </>
                  ) : (
                    <span className="shrink-0 text-xs text-muted-foreground">{ROLE_LABEL[m.role]}</span>
                  )}
                </li>
              );
            })}
          </ul>
        </section>

        {canEdit ? (
          <>
            <Separator />
            <section className="space-y-2">
              <div className="flex items-center gap-3">
                <Globe className="size-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <label htmlFor="public-link" className="text-sm font-medium">
                    Read-only link
                  </label>
                  <p className="text-xs text-muted-foreground">Anyone with this link can see the plan without signing in. Attached files stay private.</p>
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
                    className="h-10 min-w-0 flex-1 rounded-lg border border-input bg-muted/50 px-3 font-mono text-xs outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                  />
                  <Button variant="outline" className="h-10" onClick={() => copy(publicUrl, "Link")}>
                    <Copy /> Copy
                  </Button>
                </div>
              ) : null}
            </section>
          </>
        ) : null}

        {links === null && canEdit ? null : (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Check className="size-3.5" /> Changes to access apply straight away.
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
