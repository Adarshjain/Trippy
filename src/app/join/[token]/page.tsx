import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { JoinButton } from "@/components/app/join-button";
import { Logo } from "@/components/app/logo";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ROLE_LABEL } from "@/lib/trip/types";
import { getCurrentUser } from "@/server/auth";
import { findShareLink, getRole } from "@/server/trips";

export const metadata: Metadata = { title: "Join trip", robots: { index: false, follow: false } };

const CAN: Record<string, string> = {
  edit: "You'll be able to edit everything in the plan.",
  suggest: "You'll be able to suggest places and notes.",
  view: "You'll be able to see the plan.",
};

export default function JoinPage({ params }: PageProps<"/join/[token]">) {
  return (
    <main className="grid flex-1 place-items-center px-4 py-10">
      <div className="w-full max-w-sm space-y-6">
        <div className="flex justify-center">
          <Logo className="text-2xl" />
        </div>
        <Suspense fallback={<Skeleton className="h-52 rounded-[22px]" />}>
          <Join params={params} />
        </Suspense>
      </div>
    </main>
  );
}

async function Join({ params }: Pick<PageProps<"/join/[token]">, "params">) {
  const { token } = await params;
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/join/${token}`)}`);
  const link = await findShareLink(token, "invite");
  if (!link) {
    return (
      <div className="space-y-4 rounded-[22px] border bg-card p-6 text-center">
        <div className="space-y-1.5">
          <h1 className="font-heading text-2xl font-bold tracking-tight">This invite link no longer works</h1>
          <p className="text-[15px] text-muted-foreground">Ask the person who sent it for a new one.</p>
        </div>
        <Button variant="secondary" className="h-12 w-full px-6 text-base font-semibold" nativeButton={false} render={<Link href="/" />}>
          Go to my trips
        </Button>
      </div>
    );
  }
  const current = await getRole(link.tripId, user.id);
  if (current === "owner" || current === "edit" || current === link.role) redirect(`/trip/${link.tripId}`);
  return (
    <div className="space-y-5 rounded-[22px] border bg-card p-6 text-center">
      <div className="space-y-1.5">
        <p className="text-[15px] text-muted-foreground">You&rsquo;re invited to</p>
        <h1 className="font-heading text-2xl font-bold tracking-tight">{link.title || "Untitled trip"}</h1>
        <p className="text-[15px] text-muted-foreground">
          {ROLE_LABEL[link.role]}. {CAN[link.role]}
        </p>
      </div>
      <JoinButton token={token} />
      <p className="text-[13px] text-muted-foreground">Joining as {user.name}</p>
    </div>
  );
}
