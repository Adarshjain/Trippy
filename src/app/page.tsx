import { Suspense } from "react";
import { redirect } from "next/navigation";
import { TripFeed } from "@/components/app/trip-feed";
import { Skeleton } from "@/components/ui/skeleton";
import { getCurrentUser } from "@/server/auth";
import { listTrips } from "@/server/trips";

export default function HomePage() {
  return (
    <Suspense fallback={<HomeSkeleton />}>
      <Home />
    </Suspense>
  );
}

async function Home() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const trips = await listTrips(user.id, { trashed: false });
  return <TripFeed user={user} initialTrips={trips} />;
}

function HomeSkeleton() {
  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 px-4 py-6">
      <Skeleton className="h-8 w-32" />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-32 rounded-xl" />
        ))}
      </div>
    </div>
  );
}
