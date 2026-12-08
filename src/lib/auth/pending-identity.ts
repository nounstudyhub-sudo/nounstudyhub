import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { getSafeStudentRedirect } from "@/lib/auth/redirect";

export const PENDING_IDENTITY_COOKIE = "nounstudyhub_pending_identity";
const PENDING_IDENTITY_TTL_SECONDS = 15 * 60;

export type PendingIdentity =
  | {
    kind: "google";
    email: string;
    supabaseUserId: string;
    redirectTo?: string;
    expiresAt: number;
  }
  | {
    kind: "email-link";
    email: string;
    supabaseUserId?: string;
    mongoUserId: string;
    expiresAt: number;
  };

type PendingIdentityInput =
  | Omit<Extract<PendingIdentity, { kind: "google" }>, "expiresAt">
  | Omit<Extract<PendingIdentity, { kind: "email-link" }>, "expiresAt">;

function getSigningSecret() {
  const secret = process.env.PENDING_IDENTITY_SECRET?.trim()
    || process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!secret || secret.length < 32) {
    throw new Error("PENDING_IDENTITY_SECRET or SUPABASE_SERVICE_ROLE_KEY must contain at least 32 characters.");
  }
  return secret;
}

function sign(payload: string) {
  return createHmac("sha256", getSigningSecret()).update(payload).digest("base64url");
}

export function createPendingIdentityToken(
  identity: PendingIdentityInput,
) {
  const payload = Buffer.from(JSON.stringify({
    ...identity,
    expiresAt: Date.now() + PENDING_IDENTITY_TTL_SECONDS * 1000,
  })).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

export function verifyPendingIdentityToken(token: string | undefined): PendingIdentity | null {
  if (!token) return null;
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra) return null;

  try {
    const expected = Buffer.from(sign(payload));
    const received = Buffer.from(signature);
    if (expected.length !== received.length || !timingSafeEqual(expected, received)) return null;

    const identity = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as PendingIdentity;
    if (
      typeof identity.email !== "string"
      || !identity.email
      || !Number.isFinite(identity.expiresAt)
      || identity.expiresAt <= Date.now()
    ) return null;
    if (identity.kind === "google" && (!identity.supabaseUserId || !identity.email)) return null;
    if (
      identity.kind === "google"
      && identity.redirectTo !== undefined
      && getSafeStudentRedirect(identity.redirectTo) !== identity.redirectTo
    ) return null;
    if (identity.kind === "email-link" && (!identity.mongoUserId || !identity.email)) return null;
    return identity;
  } catch {
    return null;
  }
}

export async function getPendingIdentity() {
  const cookieStore = await cookies();
  return verifyPendingIdentityToken(cookieStore.get(PENDING_IDENTITY_COOKIE)?.value);
}

export function pendingIdentityCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: PENDING_IDENTITY_TTL_SECONDS,
  };
}
