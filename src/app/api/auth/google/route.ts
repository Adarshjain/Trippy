import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { Google, generateCodeVerifier, generateState } from "arctic";
import { appOrigin, googleConfigured, safeNext } from "@/server/auth";

export async function GET(request: Request) {
  const origin = appOrigin(request);
  if (!googleConfigured()) return NextResponse.redirect(`${origin}/login?error=google_not_configured`);

  const google = new Google(
    process.env.GOOGLE_CLIENT_ID!,
    process.env.GOOGLE_CLIENT_SECRET!,
    `${origin}/api/auth/google/callback`,
  );
  const state = generateState();
  const verifier = generateCodeVerifier();
  const url = google.createAuthorizationURL(state, verifier, ["openid", "profile", "email"]);

  const jar = await cookies();
  const opts = {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 600,
  };
  jar.set("trippy_oauth_state", state, opts);
  jar.set("trippy_oauth_verifier", verifier, opts);
  jar.set("trippy_oauth_next", safeNext(new URL(request.url).searchParams.get("next")), opts);
  return NextResponse.redirect(url);
}
