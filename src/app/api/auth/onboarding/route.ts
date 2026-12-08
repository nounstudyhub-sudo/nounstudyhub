import { NextResponse } from "next/server";
import { connectToDatabase } from "@/db";
import { User } from "@/db/models";
import { createSession, safeText, verifyPassword } from "@/lib/auth";
import { createNotification } from "@/lib/notifications";
import { getPendingIdentity, PENDING_IDENTITY_COOKIE, pendingIdentityCookieOptions } from "@/lib/auth/pending-identity";
import { getStudentRedirect } from "@/lib/auth/redirect";
import { normalizeMatriculationNumber, normalizeNigerianPhoneDigits } from "@/lib/student-profile";

export async function GET() {
  const identity = await getPendingIdentity();
  if (!identity || identity.kind !== "google") {
    return Response.json({ error: "Start Google sign-in to complete account setup." }, { status: 401 });
  }
  return Response.json({ email: identity.email }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  try {
    const identity = await getPendingIdentity();
    if (!identity || identity.kind !== "google") {
      return Response.json({ error: "Your Google sign-in expired. Please sign in again." }, { status: 401 });
    }

    const body = await request.json() as Record<string, unknown>;
    const username = safeText(body.username, 40).trim().toLowerCase();
    const matriculationNumber = normalizeMatriculationNumber(
      safeText(body.matriculationNumber, 40).trim(),
    );
    const phoneInput = safeText(body.phoneNumber, 32).trim();
    const phoneDigits = normalizeNigerianPhoneDigits(phoneInput);
    const rawPhoneDigits = phoneInput.replace(/\D/g, "");
    const withoutCountryCode = rawPhoneDigits.startsWith("234") ? rawPhoneDigits.slice(3) : rawPhoneDigits;
    const withoutTrunkZero = withoutCountryCode.startsWith("0") ? withoutCountryCode.slice(1) : withoutCountryCode;

    if (!/^[a-z0-9_]{3,40}$/.test(username)) {
      return Response.json({ error: "Use 3–40 letters, numbers, or underscores for your username." }, { status: 400 });
    }
    if (!matriculationNumber) {
      return Response.json({ error: "Enter a valid NOUN matriculation number." }, { status: 400 });
    }
    if (phoneInput && (phoneDigits.length !== 10 || withoutTrunkZero.length !== 10)) {
      return Response.json({ error: "Enter exactly 10 phone digits after +234-." }, { status: 400 });
    }

    await connectToDatabase();
    const email = identity.email.toLowerCase();
    const [existingByIdentity, emailOwner, existingByMatric] = await Promise.all([
      User.findOne({ supabaseUserId: identity.supabaseUserId }),
      User.findOne({ email }).collation({ locale: "en", strength: 2 }),
      User.findOne({ matriculationNumber }).collation({ locale: "en", strength: 2 }),
    ]);

    if (
      existingByIdentity
      && existingByMatric
      && existingByIdentity._id.toString() !== existingByMatric._id.toString()
    ) {
      return Response.json({ error: "That matriculation number is already registered to another account." }, { status: 409 });
    }

    const emailOwnerId = emailOwner?._id.toString();
    const identityUserId = existingByIdentity?._id.toString();
    const matricUserId = existingByMatric?._id.toString();
    if (emailOwnerId && emailOwnerId !== identityUserId && emailOwnerId !== matricUserId) {
      return Response.json({ error: "That verified email is already linked to another student account." }, { status: 409 });
    }

    let user = existingByIdentity;
    let createdNewUser = false;
    if (!user && existingByMatric) {
      if (!existingByMatric.isActive || existingByMatric.role !== "student") {
        return Response.json({ error: "That account is not available for student sign-in." }, { status: 403 });
      }
      if (existingByMatric.supabaseUserId && existingByMatric.supabaseUserId !== identity.supabaseUserId) {
        return Response.json({ error: "That matriculation number is already linked to another account." }, { status: 409 });
      }
      const legacyPassword = typeof body.legacyPassword === "string" ? body.legacyPassword : "";
      if (!legacyPassword) {
        return Response.json({
          claimRequired: true,
          error: "That matriculation number belongs to an existing account. Enter its password to link your Google email and keep your study history.",
        }, { status: 409 });
      }
      if (!existingByMatric.passwordHash || !await verifyPassword(legacyPassword, existingByMatric.passwordHash)) {
        return Response.json({ error: "The existing account password is incorrect." }, { status: 401 });
      }
      user = existingByMatric;
      user.email = email;
      user.emailVerified = true;
      user.supabaseUserId = identity.supabaseUserId;
      user.authProviders = [...new Set([
        ...(user.authProviders ?? []),
        ...(user.passwordHash ? ["password"] : []),
        "google",
      ])];
      if (phoneDigits) user.phoneNumber = `+234-${phoneDigits}`;
      await user.save();
    } else if (!user) {
      const existingUsername = await User.findOne({ username })
        .collation({ locale: "en", strength: 2 })
        .select("_id")
        .lean();
      if (existingUsername) {
        return Response.json({ error: "That username is already registered." }, { status: 409 });
      }
      user = await User.create({
        username,
        passwordHash: null,
        email,
        emailVerified: true,
        supabaseUserId: identity.supabaseUserId,
        authProviders: ["google"],
        matriculationNumber,
        phoneNumber: phoneDigits ? `+234-${phoneDigits}` : null,
      });
      createdNewUser = true;
    } else {
      user.email = email;
      user.emailVerified = true;
      user.authProviders = [...new Set([...(user.authProviders ?? []), "google"])];
      if (phoneDigits && !user.phoneNumber) user.phoneNumber = `+234-${phoneDigits}`;
      await user.save();
    }

    if (createdNewUser) {
      await createNotification("google-onboarding", {
        recipientType: "admin",
        recipientId: null,
        type: "user_joined",
        title: "New student joined",
        message: `New student registered: ${user.username}`,
        link: "/admin/users",
        meta: { studentId: user._id, username: user.username },
      });
    }

    await createSession(user._id.toString());
    const response = NextResponse.json({
      profileComplete: true,
      redirectTo: getStudentRedirect(identity.redirectTo),
    }, {
      headers: { "Cache-Control": "no-store" },
    });
    response.cookies.set(PENDING_IDENTITY_COOKIE, "", {
      ...pendingIdentityCookieOptions(),
      maxAge: 0,
    });
    return response;
  } catch (error) {
    console.error("[onboarding] Could not complete Mongo account setup:", error);
    const databaseError = error as { code?: number; keyPattern?: Record<string, unknown> };
    if (databaseError.code === 11000) {
      if (databaseError.keyPattern?.username) {
        return Response.json({ error: "That username is already registered." }, { status: 409 });
      }
      if (databaseError.keyPattern?.matriculationNumber) {
        return Response.json({ error: "That matriculation number is already registered." }, { status: 409 });
      }
      if (databaseError.keyPattern?.email) {
        return Response.json({ error: "That email is already linked to another student account." }, { status: 409 });
      }
    }
    return Response.json({ error: "Could not complete setup. Please try again." }, { status: 503 });
  }
}
