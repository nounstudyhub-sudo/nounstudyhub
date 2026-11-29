import { connectToDatabase } from "@/db";
import { User } from "@/db/models";
import { verifyPassword } from "@/lib/auth";
import { linkLegacyAccount } from "@/lib/legacy-account-migration";
import { normalizeMatriculationNumber, normalizeNigerianPhoneDigits } from "@/lib/student-profile";
import { createClient } from "@/lib/supabase/server";

function migrationFailure(status: string) {
  if (status === "username-taken") {
    return Response.json({ error: "Username is already registered in Supabase." }, { status: 409 });
  }
  if (status === "matriculation-taken") {
    return Response.json({ error: "Matriculation number is already registered in Supabase." }, { status: 409 });
  }
  if (status === "email-taken") {
    return Response.json({ error: "That email is already connected to another Supabase account." }, { status: 409 });
  }
  if (status === "already-linked") {
    return Response.json({ error: "This legacy account has already been linked." }, { status: 409 });
  }
  if (status === "admin-account") {
    return Response.json({ error: "Admin accounts cannot claim student records." }, { status: 403 });
  }
  return Response.json({ error: "Account linking is temporarily unavailable. Please try again later." }, { status: 503 });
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
      return Response.json({ error: "Enter your legacy account details." }, { status: 400 });
    }

    const form = body as Record<string, unknown>;
    const username = typeof form.username === "string" ? form.username.trim().toLowerCase() : "";
    const matriculationNumber = normalizeMatriculationNumber(
      typeof form.matriculationNumber === "string" ? form.matriculationNumber.trim() : "",
    );
    const legacyPassword = typeof form.legacyPassword === "string" ? form.legacyPassword : "";
    const rawPhone = typeof form.phoneNumber === "string" ? form.phoneNumber.trim() : "";
    const phoneDigits = normalizeNigerianPhoneDigits(rawPhone);
    if (!/^[a-z0-9_]{3,40}$/.test(username) || !matriculationNumber || !legacyPassword || legacyPassword.length > 1024) {
      return Response.json({ error: "Enter valid account details and your old password." }, { status: 400 });
    }
    if (rawPhone && (phoneDigits.length !== 10 || !/^[+\d\s()-]+$/.test(rawPhone))) {
      return Response.json({ error: "Enter a valid phone number." }, { status: 400 });
    }

    const supabase = await createClient();
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError && authError.name !== "AuthSessionMissingError") {
      console.error(`[claim-legacy] Could not verify the current Supabase session (${authError.name}).`);
      return Response.json({ error: "Could not verify your account. Please try again." }, { status: 503 });
    }
    const currentAuthUser = authData.user;

    const email = currentAuthUser?.email?.trim().toLowerCase()
      ?? (typeof form.email === "string" ? form.email.trim().toLowerCase() : "");
    const newPassword = typeof form.password === "string" ? form.password : "";
    if (!currentAuthUser && (
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
      || email.length > 254
      || newPassword.length < 8
      || newPassword.length > 1024
    )) {
      return Response.json({ error: "Enter a valid email address and a password of at least 8 characters." }, { status: 400 });
    }
    if (currentAuthUser && !email) {
      return Response.json({ error: "Your signed-in Supabase account must have an email address." }, { status: 400 });
    }

    await connectToDatabase();
    const [usernameUser, matricUser] = await Promise.all([
      User.findOne({ username }).collation({ locale: "en", strength: 2 }).lean(),
      User.findOne({ matriculationNumber }).collation({ locale: "en", strength: 2 }).lean(),
    ]);
    if (
      usernameUser
      && matricUser
      && String(usernameUser._id) !== String(matricUser._id)
    ) {
      return Response.json({ error: "Those details do not match the same legacy account." }, { status: 409 });
    }
    const legacyUser = usernameUser || matricUser;
    if (
      !legacyUser
      || !legacyUser.isActive
      || legacyUser.supabaseUserId
      || (usernameUser && usernameUser.username.trim().toLowerCase() !== username)
      || (matricUser && normalizeMatriculationNumber(matricUser.matriculationNumber) !== matriculationNumber)
    ) {
      return Response.json({ error: "Those details do not match an unlinked legacy account." }, { status: 409 });
    }
    if (!await verifyPassword(legacyPassword, legacyUser.passwordHash)) {
      return Response.json({ error: "The old password is incorrect." }, { status: 401 });
    }

    const result = await linkLegacyAccount({
      legacyUser,
      email,
      newPassword: currentAuthUser ? undefined : newPassword,
      existingSupabaseUserId: currentAuthUser?.id,
      phoneNumber: phoneDigits ? `+234-${phoneDigits}` : null,
    });
    if (result.status !== "linked") return migrationFailure(result.status);
    return Response.json({
      linked: true,
      email: result.email,
      requiresSignIn: !currentAuthUser,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error(`[claim-legacy] Could not link the legacy account (${error instanceof Error ? error.name : "unknown"}).`);
    return Response.json({ error: "Account linking is temporarily unavailable. Please try again later." }, { status: 503 });
  }
}
