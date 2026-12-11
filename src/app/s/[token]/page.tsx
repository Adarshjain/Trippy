import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { TripEditor } from "@/components/trip/trip-editor";
import { findShareLink, loadSnapshot } from "@/server/trips";
import { TripSkeleton } from "../../trip/[id]/page";

// Shared links are for the people who were sent them, not for search engines.
export const metadata: Metadata = { title: "Shared trip", robots: { index: false, follow: false } };

export default function SharedTripPage({ params }: PageProps<"/s/[token]">) {
  return (
    <Suspense fallback={<TripSkeleton />}>
      <Shared params={params} />
    </Suspense>
  );
}

async function Shared({ params }: Pick<PageProps<"/s/[token]">, "params">) {
  const { token } = await params;
  // Always read the live trip: a revoked link must stop working straight away.
  await connection();
  const link = await findShareLink(token, "public");
  if (!link) notFound();
  const snapshot = await loadSnapshot(link.tripId, "view");
  if (!snapshot || snapshot.deleted) notFound();
  // Link viewers never get attached files.
  snapshot.attachments = [];
  return (
    <TripEditor
      initial={snapshot}
      userId={null}
      shareToken={token}
      maps={{ browserKey: process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY || null, mapId: process.env.NEXT_PUBLIC_GOOGLE_MAP_ID || null }}
    />
  );
}
