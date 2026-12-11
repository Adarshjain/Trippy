"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, errorMessage } from "@/lib/client/http";

/** Name + email sign-in with no password. The server only accepts it outside production. */
export function DevLoginForm({ next, withDivider }: { next: string; withDivider: boolean }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/api/auth/dev", { body: { name, email } });
      router.push(next);
      router.refresh();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3">
      {withDivider ? <p className="text-center text-xs text-muted-foreground">or, on this computer only</p> : null}
      <p className="rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">
        Local test sign-in: no password, and switched off automatically once the app is deployed.
      </p>
      <div className="space-y-1.5">
        <Label htmlFor="dev-name">Name</Label>
        <Input id="dev-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required className="h-10" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="dev-email">Email</Label>
        <Input
          id="dev-email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="email"
          required
          className="h-10"
        />
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      <Button type="submit" variant={withDivider ? "outline" : "default"} className="h-10 w-full" disabled={busy}>
        {busy ? "Signing in…" : "Continue"}
      </Button>
    </form>
  );
}
