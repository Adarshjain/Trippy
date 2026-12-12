import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ImportScreen } from "@/components/import/import-screen";
import { Skeleton } from "@/components/ui/skeleton";
import { getCurrentUser } from "@/server/auth";

export const metadata: Metadata = { title: "Import a trip" };

export default function ImportPage({ searchParams }: PageProps<"/import">) {
  return (
    <Suspense fallback={<Skeleton className="mx-auto mt-10 h-72 w-full max-w-2xl rounded-[22px]" />}>
      <Import searchParams={searchParams} />
    </Suspense>
  );
}

async function Import({ searchParams }: Pick<PageProps<"/import">, "searchParams">) {
  const params = await searchParams;
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/import");
  return <ImportScreen user={user} initialTab={params.from === "wanderlog" ? "wanderlog" : "ai"} />;
}
