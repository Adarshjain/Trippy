import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Logo } from "@/components/app/logo";
import { DevLoginForm } from "@/components/app/dev-login-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { devLoginEnabled, getCurrentUser, googleConfigured, safeNext } from "@/server/auth";

export const metadata: Metadata = { title: "Sign in" };

const ERRORS: Record<string, string> = {
  google_not_configured: "Google sign-in isn't set up on this server yet.",
  signin_failed: "Sign-in didn't complete. Please try again.",
  email_not_verified: "Your Google account's email address isn't verified.",
};

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <main className="grid flex-1 place-items-center px-4 py-10">
      <div className="w-full max-w-sm space-y-6">
        <div className="flex justify-center">
          <Logo className="text-2xl" />
        </div>
        <Suspense fallback={<Skeleton className="h-56 rounded-xl" />}>
          <LoginCard searchParams={searchParams} />
        </Suspense>
      </div>
    </main>
  );
}

async function LoginCard({ searchParams }: Pick<PageProps<"/login">, "searchParams">) {
  const params = await searchParams;
  const next = safeNext(typeof params.next === "string" ? params.next : null);
  if (await getCurrentUser()) redirect(next);
  const error = typeof params.error === "string" ? ERRORS[params.error] : undefined;
  const google = googleConfigured();
  const dev = devLoginEnabled();
  return (
    <Card>
      <CardHeader className="text-center">
        <CardTitle className="text-xl">Plan trips together</CardTitle>
        <CardDescription>Places, days, maps, bookings and budget in one shared plan.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error ? (
          <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </p>
        ) : null}
        {google ? (
          <Button
            size="lg"
            className="h-11 w-full"
            nativeButton={false}
            render={<a href={`/api/auth/google?next=${encodeURIComponent(next)}`} />}
          >
            Continue with Google
          </Button>
        ) : null}
        {dev ? <DevLoginForm next={next} withDivider={google} /> : null}
        {!google && !dev ? (
          <p className="text-sm text-muted-foreground">
            Sign-in isn&apos;t configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the server.
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
