import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { TripEditor } from "@/components/trip/trip-editor";
import { Skeleton } from "@/components/ui/skeleton";
import { getCurrentUser } from "@/server/auth";
import { getRole, loadSnapshot } from "@/server/trips";

export const metadata: Metadata = { title: "Trip" };

export default function TripPage({ params }: PageProps<"/trip/[id]">) {
  return (
    <Suspense fallback={<TripSkeleton />}>
      <Trip params={params} />
    </Suspense>
  );
}

async function Trip({ params }: Pick<PageProps<"/trip/[id]">, "params">) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/trip/${id}`)}`);
  const role = await getRole(id, user.id);
  if (!role) notFound();
  const snapshot = await loadSnapshot(id, role);
  if (!snapshot || (snapshot.deleted && role !== "owner")) notFound();
  return (
    <TripEditor
      initial={snapshot}
      userId={user.id}
      shareToken={null}
      maps={{ browserKey: process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY || null, mapId: process.env.NEXT_PUBLIC_GOOGLE_MAP_ID || null }}
    />
  );
}

export function TripSkeleton() {
  return (
    <div className="flex h-dvh flex-col">
      <div className="space-y-2 border-b p-3">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-5 w-36" />
      </div>
      <div className="flex min-h-0 flex-1">
        <div className="flex-1 space-y-3 p-4 lg:w-[min(46%,40rem)] lg:flex-none">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-28 rounded-2xl" />
          ))}
        </div>
        <Skeleton className="hidden flex-1 rounded-none lg:block" />
      </div>
    </div>
  );
}
