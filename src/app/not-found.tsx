import Link from "next/link";
import { Logo } from "@/components/app/logo";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="grid flex-1 place-items-center px-4 py-16">
      <div className="w-full max-w-sm space-y-5 rounded-[22px] border bg-card p-6 text-center">
        <div className="flex justify-center">
          <Logo />
        </div>
        <h1 className="font-heading text-2xl font-bold tracking-tight">We can&rsquo;t find that page</h1>
        <p className="text-[15px] text-muted-foreground">The trip may have been deleted, or you may not have access to it with this account.</p>
        <Button className="h-12 px-6 text-base font-semibold" nativeButton={false} render={<Link href="/" />}>
          Go to my trips
        </Button>
      </div>
    </main>
  );
}
