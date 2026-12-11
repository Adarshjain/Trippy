import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { JoinButton } from "@/components/app/join-button";
import { Logo } from "@/components/app/logo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
        <Suspense fallback={<Skeleton className="h-44 rounded-xl" />}>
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
      <Card>
        <CardHeader className="text-center">
          <CardTitle className="text-xl">This invite link no longer works</CardTitle>
          <CardDescription>Ask the person who sent it for a new one.</CardDescription>
        </CardHeader>
        <CardContent>
          <Button variant="outline" className="h-10 w-full" nativeButton={false} render={<Link href="/" />}>
            Go to my trips
          </Button>
        </CardContent>
      </Card>
    );
  }
  const current = await getRole(link.tripId, user.id);
  if (current === "owner" || current === "edit" || current === link.role) redirect(`/trip/${link.tripId}`);
  return (
    <Card>
      <CardHeader className="text-center">
        <CardDescription>You&rsquo;re invited to</CardDescription>
        <CardTitle className="text-xl">{link.title || "Untitled trip"}</CardTitle>
        <CardDescription>
          {ROLE_LABEL[link.role]}. {CAN[link.role]}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <JoinButton token={token} />
        <p className="text-center text-xs text-muted-foreground">Joining as {user.name}</p>
      </CardContent>
    </Card>
  );
}
