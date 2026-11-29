import { connectToDatabase } from "@/db";
import { User } from "@/db/models";
import { linkLegacyAccount } from "@/lib/legacy-account-migration";
import { createLegacyUpgradeToken } from "@/lib/legacy-upgrade-token";
import { verifyPassword } from "@/lib/auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const invalidCredentials = () => Response.json(
  { error: "Invalid username or password." },
  { status: 401, headers: { "Cache-Control": "no-store" } },
);

function migrationFailure(status: string) {
  if (status === "username-taken") {
    return Response.json({ error: "That username is already registered to another account." }, { status: 409 });
  }
  if (status === "matriculation-taken") {
    return Response.json({ error: "That matriculation number is already registered to another account." }, { status: 409 });
  }
  if (status === "email-taken") {
    return Response.json({ error: "That email is already connected to a NounStudyHub account. Sign in with that account instead." }, { status: 409 });
  }
  if (status === "already-linked") {
    return Response.json({ error: "This account has already been upgraded. Please sign in again." }, { status: 409 });
  }
  if (status === "admin-account") {
    return Response.json({ error: "Admin accounts must use their existing admin sign-in." }, { status: 403 });
  }
  return Response.json({ error: "Account upgrade is temporarily unavailable. Please try again later." }, { status: 503 });
}

export async function POST(request: Request) {
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return Response.json({ error: "Invalid request body." }, { status: 400 });
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return Response.json({ error: "Enter your username or email and password." }, { status: 400 });
    }

    const form = body as Record<string, unknown>;
    const identifier = typeof form.identifier === "string" ? form.identifier.trim() : "";
    const password = typeof form.password === "string" ? form.password : "";
    if (!identifier || !password || password.length > 1024) return invalidCredentials();

    let identity: { email: string } | { username: string };
    if (identifier.includes("@")) {
      identity = { email: identifier.toLowerCase() };
    } else {
      const username = identifier.toLowerCase();
      if (!/^[a-z0-9_]{3,40}$/.test(username)) return invalidCredentials();
      identity = { username };
    }

    await connectToDatabase();
    const legacyUser = await User.findOne({
      $and: [
        identity,
        {
          $or: [
            { supabaseUserId: { $exists: false } },
            { supabaseUserId: null },
            { supabaseUserId: "" },
          ],
        },
      ],
      isActive: true,
    }).collation({ locale: "en", strength: 2 }).lean();
    if (!legacyUser || !await verifyPassword(password, legacyUser.passwordHash)) return invalidCredentials();

    const email = legacyUser.email?.trim().toLowerCase() ?? "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      try {
        createSupabaseAdminClient();
      } catch {
        return Response.json({ error: "Account upgrade is temporarily unavailable. Please try again later." }, { status: 503 });
      }
      const token = createLegacyUpgradeToken(String(legacyUser._id));
      return Response.json({ requiresEmail: true, token }, { headers: { "Cache-Control": "no-store" } });
    }

    const result = await linkLegacyAccount({
      legacyUser,
      email,
      newPassword: password,
    });
    if (result.status !== "linked") return migrationFailure(result.status);
    return Response.json(
      { upgraded: true, email: result.email },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error(`[legacy-check] Could not verify or upgrade legacy account (${error instanceof Error ? error.name : "unknown"}).`);
    return Response.json({ error: "Account upgrade is temporarily unavailable. Please try again later." }, { status: 503 });
  }
}
