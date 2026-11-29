import { connectToDatabase } from "@/db";
import { objectIdOrNull, User } from "@/db/models";
import { linkLegacyAccount } from "@/lib/legacy-account-migration";
import { verifyPassword } from "@/lib/auth";
import { verifyLegacyUpgradeToken } from "@/lib/legacy-upgrade-token";

function migrationFailure(status: string) {
  if (status === "username-taken") {
    return Response.json({ error: "That username is already registered to another account." }, { status: 409 });
  }
  if (status === "matriculation-taken") {
    return Response.json({ error: "That matriculation number is already registered to another account." }, { status: 409 });
  }
  if (status === "email-taken") {
    return Response.json({ error: "That email is already connected to a NounStudyHub account. Use another email address." }, { status: 409 });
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
      return Response.json({ error: "Enter an email address to continue." }, { status: 400 });
    }

    const form = body as Record<string, unknown>;
    const token = typeof form.token === "string" ? form.token : "";
    const email = typeof form.email === "string" ? form.email.trim().toLowerCase() : "";
    const password = typeof form.password === "string" ? form.password : "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      return Response.json({ error: "Enter a valid email address." }, { status: 400 });
    }
    if (!password || password.length > 1024) return Response.json({ error: "Your password could not be verified. Please sign in again." }, { status: 401 });

    const userId = verifyLegacyUpgradeToken(token);
    const mongoId = userId ? objectIdOrNull(userId) : null;
    if (!mongoId) return Response.json({ error: "This account verification has expired. Please sign in again." }, { status: 401 });

    await connectToDatabase();
    const legacyUser = await User.findOne({
      _id: mongoId,
      isActive: true,
      $or: [
        { supabaseUserId: { $exists: false } },
        { supabaseUserId: null },
        { supabaseUserId: "" },
      ],
    }).lean();
    if (!legacyUser || !await verifyPassword(password, legacyUser.passwordHash)) {
      return Response.json({ error: "This account verification has expired. Please sign in again." }, { status: 401 });
    }
    if (legacyUser.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(legacyUser.email.trim())) {
      return Response.json({ error: "Your account details have changed. Please sign in again." }, { status: 409 });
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
    console.error(`[legacy-upgrade] Could not link the email (${error instanceof Error ? error.name : "unknown"}).`);
    return Response.json({ error: "Account upgrade is temporarily unavailable. Please try again later." }, { status: 503 });
  }
}
