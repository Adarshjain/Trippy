"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api, errorMessage } from "@/lib/client/http";

export function JoinButton({ token }: { token: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const join = async () => {
    setBusy(true);
    setError(null);
    try {
      const { tripId } = await api<{ tripId: string }>(`/api/join/${encodeURIComponent(token)}`, { method: "POST" });
      router.push(`/trip/${tripId}`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };
  return (
    <div className="space-y-2">
      <Button className="h-12 w-full px-6 text-base font-semibold" onClick={join} disabled={busy}>
        {busy ? <Loader2 className="animate-spin" /> : null} Join trip
      </Button>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
