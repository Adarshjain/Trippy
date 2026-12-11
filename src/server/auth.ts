import "server-only";
import { hash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { getDb, schema } from "./db";

export const SESSION_COOKIE = "trippy_session";
const SESSION_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface CurrentUser {
  id: string;
  email: string;
  name: string;
  image: string | null;
}

const hashToken = (token: string) => hash("sha256", token);

export const googleConfigured = () => Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);

/**
 * Passwordless "type a name" login for local development only.
 * On when AUTH_DEV_LOGIN=true, or automatically when Google sign-in is not configured.
 * Never available in a production build.
 */
export function devLoginEnabled() {
  if (process.env.NODE_ENV === "production") return false;
  if (process.env.AUTH_DEV_LOGIN === "true") return true;
  if (process.env.AUTH_DEV_LOGIN === "false") return false;
  return !googleConfigured();
}

export async function createSession(userId: string) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * DAY_MS);
  const db = await getDb();
  await db.insert(schema.sessions).values({ id: hashToken(token), userId, expiresAt });
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) {
    const db = await getDb();
    await db.delete(schema.sessions).where(eq(schema.sessions.id, hashToken(token)));
  }
  jar.delete(SESSION_COOKIE);
}

/** The signed-in user, or null. Reads the session cookie, so it only runs at request time. */
export async function getCurrentUser(): Promise<CurrentUser | null> {
  // Sessions are checked against the clock and the database, so this is always request-time work.
  await connection();
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const db = await getDb();
  const id = hashToken(token);
  const rows = await db
    .select({ user: schema.users, expiresAt: schema.sessions.expiresAt })
    .from(schema.sessions)
    .innerJoin(schema.users, eq(schema.users.id, schema.sessions.userId))
    .where(eq(schema.sessions.id, id))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  if (row.expiresAt.getTime() < Date.now()) {
    await db.delete(schema.sessions).where(eq(schema.sessions.id, id));
    return null;
  }
  const { user } = row;
  return { id: user.id, email: user.email, name: user.name, image: user.image };
}

export async function upsertUser(input: { email: string; name: string; image?: string | null; googleSub?: string }) {
  const db = await getDb();
  const email = input.email.trim().toLowerCase();
  const existing = (await db.select().from(schema.users).where(eq(schema.users.email, email)).limit(1))[0];
  if (existing) {
    await db
      .update(schema.users)
      .set({
        name: input.name || existing.name,
        image: input.image ?? existing.image,
        googleSub: input.googleSub ?? existing.googleSub,
      })
      .where(eq(schema.users.id, existing.id));
    return existing.id;
  }
  const id = nanoid(12);
  await db.insert(schema.users).values({
    id,
    email,
    name: input.name || email.split("@")[0],
    image: input.image ?? null,
    googleSub: input.googleSub ?? null,
  });
  return id;
}

/** Where to send the browser after signing in: same-site paths only. */
export function safeNext(next: string | null | undefined) {
  return next && next.startsWith("/") && !next.startsWith("//") && !next.includes("\\") ? next : "/";
}

export function appOrigin(request: Request) {
  return (process.env.APP_URL ?? new URL(request.url).origin).replace(/\/$/, "");
}
