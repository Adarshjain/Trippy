import "server-only";
import { unstable_rethrow } from "next/navigation";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import type { Role } from "@/lib/trip/types";
import { getCurrentUser, type CurrentUser } from "./auth";
import { findShareLink, getRole, HttpError } from "./trips";

/** Wraps a route handler so thrown HttpErrors become JSON error responses. */
export function handler<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (err) {
      // Let Next.js's own control-flow signals (e.g. "this route is dynamic") pass through untouched.
      unstable_rethrow(err);
      if (err instanceof HttpError) return NextResponse.json({ error: err.message }, { status: err.status });
      if (err instanceof ZodError) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
      console.error(err);
      return NextResponse.json({ error: "Something went wrong" }, { status: 500 });
    }
  };
}

export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) throw new HttpError(401, "Sign in to continue");
  return user;
}

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new HttpError(400, "Invalid request");
  }
}

/**
 * Who is asking, and what may they do with this trip?
 * A member gets their role. Otherwise a valid public share token (?share=...) for this trip gives view access.
 */
export async function tripAccess(request: Request, tripId: string): Promise<{ user: CurrentUser | null; role: Role; viaLink: boolean }> {
  const user = await getCurrentUser();
  if (user) {
    const role = await getRole(tripId, user.id);
    if (role) return { user, role, viaLink: false };
  }
  const token = new URL(request.url).searchParams.get("share");
  if (token) {
    const link = await findShareLink(token, "public");
    if (link && link.tripId === tripId) return { user, role: "view", viaLink: true };
  }
  throw new HttpError(user ? 404 : 401, user ? "Trip not found" : "Sign in to continue");
}
