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
    <div className="mx-auto w-full max-w-[1184px] px-5 pt-4 sm:px-8 sm:pt-6">
      <div className="flex items-center justify-between">
        <Skeleton className="h-8 w-28 rounded-full" />
        <Skeleton className="size-11 rounded-full" />
      </div>
      <Skeleton className="mt-7 h-10 w-64 rounded-2xl sm:mt-10 sm:h-14 sm:w-96" />
      <div className="mt-5 grid gap-3.5 sm:mt-7 sm:grid-cols-[repeat(auto-fill,minmax(300px,1fr))] sm:gap-6">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-52 rounded-[22px] lg:h-60" />
        ))}
      </div>
    </div>
  );
}
