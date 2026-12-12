import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Logo } from "@/components/app/logo";
import { DevLoginForm } from "@/components/app/dev-login-form";
import { Button } from "@/components/ui/button";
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
    <main className="flex flex-1 flex-col lg:grid lg:grid-cols-2 lg:gap-4 lg:p-4">
      <div className="h-[min(480px,50dvh)] shrink-0 lg:h-auto lg:min-h-0 lg:overflow-hidden lg:rounded-[32px]">
        <BeachHero />
      </div>
      <div className="flex flex-col px-7 pt-3 pb-[max(2rem,env(safe-area-inset-bottom))] lg:justify-center lg:px-16 lg:py-10">
        <div className="w-full lg:mx-auto lg:max-w-md">
          <Logo />
          <h1 className="mt-[18px] font-heading text-[42px] leading-[1.05] font-bold tracking-[-0.025em] lg:text-[56px]">Where to next?</h1>
          <p className="mt-2.5 text-base leading-normal text-muted-foreground lg:text-lg">
            Plan trips with your people: the days, the places, the map and the money, all in one spot.
          </p>
          <Suspense fallback={<Skeleton className="mt-6 h-[54px] rounded-full" />}>
            <SignIn searchParams={searchParams} />
          </Suspense>
        </div>
      </div>
    </main>
  );
}

async function SignIn({ searchParams }: Pick<PageProps<"/login">, "searchParams">) {
  const params = await searchParams;
  const next = safeNext(typeof params.next === "string" ? params.next : null);
  if (await getCurrentUser()) redirect(next);
  const error = typeof params.error === "string" ? ERRORS[params.error] : undefined;
  const google = googleConfigured();
  const dev = devLoginEnabled();
  return (
    <div className="mt-6 space-y-4">
      {error ? (
        <p role="alert" className="rounded-[14px] bg-destructive/10 px-3.5 py-2.5 text-[15px] text-destructive">
          {error}
        </p>
      ) : null}
      {google ? (
        <Button
          className="h-[54px] w-full text-[17px] font-semibold shadow-[0_6px_16px_rgb(10_124_140/0.3)] dark:shadow-none"
          nativeButton={false}
          render={<a href={`/api/auth/google?next=${encodeURIComponent(next)}`} />}
        >
          Continue with Google
        </Button>
      ) : null}
      {dev ? <DevLoginForm next={next} withDivider={google} /> : null}
      {!google && !dev ? (
        <p className="text-[15px] text-muted-foreground">
          Sign-in isn&apos;t configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the server.
        </p>
      ) : null}
      <p className="text-center text-[13px] leading-snug text-muted-foreground">Only people you invite can see your trips.</p>
    </div>
  );
}

/** Sunset over a beach. On phones its bottom edge is a wave cut into the page colour. */
function BeachHero() {
  return (
    <svg viewBox="0 0 390 480" preserveAspectRatio="xMidYMid slice" aria-hidden="true" className="block size-full">
      <defs>
        <linearGradient id="login-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffd27d" />
          <stop offset="0.5" stopColor="#ffb37a" />
          <stop offset="1" stopColor="#ff8fa3" />
        </linearGradient>
      </defs>
      <rect width="390" height="480" fill="url(#login-sky)" />
      <circle cx="205" cy="246" r="74" fill="#fff6c9" opacity="0.95" />
      <g transform="translate(86 96) scale(1.5)" fill="#fff" opacity="0.85">
        <ellipse cx="0" cy="0" rx="22" ry="9" />
        <ellipse cx="-12" cy="-6" rx="11" ry="8" />
        <ellipse cx="6" cy="-9" rx="13" ry="10" />
      </g>
      <g transform="translate(300 150) scale(1.1)" fill="#fff" opacity="0.7">
        <ellipse cx="0" cy="0" rx="22" ry="9" />
        <ellipse cx="-12" cy="-6" rx="11" ry="8" />
        <ellipse cx="6" cy="-9" rx="13" ry="10" />
      </g>
      <g fill="none" stroke="#7a3b4a" strokeWidth="2.2" strokeLinecap="round" opacity="0.55">
        <path d="M250 92 q7 -8 14 0 q7 -8 14 0" />
        <path d="M286 116 q5 -6 10 0 q5 -6 10 0" />
      </g>
      <rect y="262" width="390" height="218" fill="#2bb3c0" />
      <path d="M0 276 Q24 266 49 276 T98 276 T146 276 T195 276 T244 276 T293 276 T341 276 T390 276 V292 H0Z" fill="#5fd0d6" opacity="0.7" />
      <path d="M0 306 Q33 294 65 306 T130 306 T195 306 T260 306 T325 306 T390 306 V322 H0Z" fill="#8fe3e2" opacity="0.6" />
      <g transform="translate(286 290)">
        <path d="M-22 0 H22 L15 10 H-15Z" fill="#fff" />
        <path d="M0 -4 V-40 L24 -4Z" fill="#fff" />
        <path d="M-3 -4 V-32 L-20 -4Z" fill="#ff5d5d" />
      </g>
      <path d="M0 480 V372 C70 342 150 348 220 380 C290 410 350 416 390 402 V480Z" fill="#ffe2a8" />
      <g transform="translate(70 396) scale(1.75)">
        <path d="M0 0 C4 -22 2 -44 9 -62" fill="none" stroke="#7a4a2b" strokeWidth="5" strokeLinecap="round" />
        <g fill="#1f8a70">
          <path d="M9 -62 C-6 -76 -26 -72 -34 -60 C-20 -66 -6 -64 9 -62Z" />
          <path d="M9 -62 C24 -78 44 -72 50 -58 C38 -66 24 -64 9 -62Z" />
          <path d="M9 -62 C0 -82 -16 -90 -30 -86 C-16 -82 -2 -74 9 -62Z" />
          <path d="M9 -62 C20 -84 36 -90 48 -84 C34 -82 20 -74 9 -62Z" />
          <path d="M9 -62 C8 -76 12 -88 20 -96 C18 -84 16 -74 9 -62Z" />
        </g>
      </g>
      <g transform="translate(232 410)">
        <circle cx="0" cy="0" r="15" fill="#ff5d5d" />
        <path d="M-15 0 A15 15 0 0 1 15 0Z" fill="#fff" />
        <rect x="-1.5" y="0" width="3" height="20" fill="#7a4a2b" />
      </g>
      <path d="M0 480 V452 Q49 436 98 452 T195 452 T293 452 T390 452 V480Z" className="fill-background lg:hidden" />
    </svg>
  );
}
