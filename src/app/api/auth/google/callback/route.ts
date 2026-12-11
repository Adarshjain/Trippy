import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { Google, decodeIdToken } from "arctic";
import { appOrigin, createSession, googleConfigured, safeNext, upsertUser } from "@/server/auth";

export async function GET(request: Request) {
  const origin = appOrigin(request);
  const fail = (code: string) => NextResponse.redirect(`${origin}/login?error=${code}`);
  if (!googleConfigured()) return fail("google_not_configured");

  const params = new URL(request.url).searchParams;
  const jar = await cookies();
  const state = jar.get("trippy_oauth_state")?.value;
  const verifier = jar.get("trippy_oauth_verifier")?.value;
  const next = safeNext(jar.get("trippy_oauth_next")?.value);
  jar.delete("trippy_oauth_state");
  jar.delete("trippy_oauth_verifier");
  jar.delete("trippy_oauth_next");

  const code = params.get("code");
  if (!code || !state || !verifier || params.get("state") !== state) return fail("signin_failed");

  try {
    const google = new Google(
      process.env.GOOGLE_CLIENT_ID!,
      process.env.GOOGLE_CLIENT_SECRET!,
      `${origin}/api/auth/google/callback`,
    );
    const tokens = await google.validateAuthorizationCode(code, verifier);
    // The id token comes straight from Google's token endpoint over TLS, so its claims can be trusted.
    const claims = decodeIdToken(tokens.idToken()) as {
      sub: string;
      email?: string;
      email_verified?: boolean;
      name?: string;
      picture?: string;
    };
    if (!claims.email || claims.email_verified === false) return fail("email_not_verified");
    const userId = await upsertUser({
      email: claims.email,
      name: claims.name ?? "",
      image: claims.picture ?? null,
      googleSub: claims.sub,
    });
    await createSession(userId);
    return NextResponse.redirect(`${origin}${next}`);
  } catch (err) {
    console.error("Google sign-in failed", err);
    return fail("signin_failed");
  }
}
