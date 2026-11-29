import { connectToDatabase } from "@/db";
import { idString, User } from "@/db/models";
import { getLegacyCurrentUser } from "@/lib/auth";
import { normalizeMatriculationNumber, normalizeNigerianPhoneDigits } from "@/lib/student-profile";
import { createClient } from "@/lib/supabase/server";
import { syncSupabaseStudent } from "@/lib/supabase-auth";

function profileConflictResponse(message: string) {
  const detail = message.toLowerCase();
  if (detail.includes("matriculation") || detail.includes("matric_number")) {
    return Response.json({ error: "That matriculation number is already registered." }, { status: 409 });
  }
  if (detail.includes("username")) {
    return Response.json({ error: "That username is already registered." }, { status: 409 });
  }
  return Response.json({ error: "That username or matriculation number is already registered." }, { status: 409 });
}

export async function POST(request: Request) {
  try {
    let payload: unknown;
    try {
      payload = await request.json();
    } catch {
      return Response.json({ error: "Invalid request body." }, { status: 400 });
    }

    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return Response.json({ error: "Invalid profile details." }, { status: 400 });
    }

    const form = payload as Record<string, unknown>;
    const username = typeof form.username === "string" ? form.username.trim().toLowerCase() : "";
    const rawMatricNumber = typeof form.matriculationNumber === "string" ? form.matriculationNumber.trim() : "";
    const matricNumber = normalizeMatriculationNumber(rawMatricNumber);
    const rawPhone = typeof form.phoneNumber === "string" ? form.phoneNumber.trim() : "";
    const phoneDigits = normalizeNigerianPhoneDigits(rawPhone);
    const rawPhoneDigits = rawPhone.replace(/\D/g, "");
    const phoneDigitsWithoutCountryCode = rawPhoneDigits.startsWith("234") ? rawPhoneDigits.slice(3) : rawPhoneDigits;
    const phoneDigitsWithoutTrunkZero = phoneDigitsWithoutCountryCode.startsWith("0")
      ? phoneDigitsWithoutCountryCode.slice(1)
      : phoneDigitsWithoutCountryCode;

    if (!/^[a-z0-9_]{3,40}$/.test(username)) {
      return Response.json({ error: "Use 3–40 letters, numbers, or underscores for your username." }, { status: 400 });
    }
    if (!matricNumber) {
      return Response.json({ error: "Enter a valid NOUN matriculation number." }, { status: 400 });
    }
    if (rawPhone && !/^[+\d\s()-]+$/.test(rawPhone)) {
      return Response.json({ error: "Enter a valid Nigerian phone number." }, { status: 400 });
    }
    if (rawPhone && (phoneDigits.length !== 10 || phoneDigitsWithoutTrunkZero.length !== 10)) {
      return Response.json({ error: "Enter exactly 10 phone digits after +234-." }, { status: 400 });
    }

    const supabase = await createClient();
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData.user) {
      return Response.json({ error: "Please sign in with Google to complete setup." }, { status: 401 });
    }
    const authUser = authData.user;
    const email = authUser.email?.trim().toLowerCase();
    if (!email) {
      return Response.json({ error: "Your Google account must have an email address to complete setup." }, { status: 400 });
    }

    const { data: currentProfile, error: currentProfileError } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", authUser.id)
      .maybeSingle();
    if (currentProfileError) {
      console.error(`[onboarding] Could not load the current profile (${currentProfileError.code}).`);
      return Response.json({ error: "Could not verify your profile. Please try again." }, { status: 503 });
    }
    if (currentProfile?.role === "super_admin" || currentProfile?.role === "content_admin") {
      return Response.json({ profileComplete: true, redirectTo: "/admin/dashboard" });
    }

    await connectToDatabase();
    const [legacyUser, linkedUser, usernameUser, matricUser] = await Promise.all([
      getLegacyCurrentUser(),
      User.findOne({ supabaseUserId: authUser.id }).lean(),
      User.findOne({ username }).collation({ locale: "en", strength: 2 }).lean(),
      User.findOne({ matriculationNumber: matricNumber }).collation({ locale: "en", strength: 2 }).lean(),
    ]);
    const currentMongoUser = linkedUser || legacyUser;
    const matchesCurrentMongoUser = (candidate: typeof usernameUser) => Boolean(
      candidate
      && currentMongoUser
      && idString(candidate._id) === idString(currentMongoUser._id)
      && candidate.isActive
      && candidate.username.toLowerCase() === username
      && normalizeMatriculationNumber(candidate.matriculationNumber) === matricNumber
      && (!candidate.supabaseUserId || candidate.supabaseUserId === authUser.id),
    );

    const claimCandidate = usernameUser || matricUser;
    const claimableLegacy = Boolean(
      claimCandidate
      && (!usernameUser || !matricUser || idString(usernameUser._id) === idString(matricUser._id))
      && claimCandidate.isActive
      && !claimCandidate.supabaseUserId
      && (!usernameUser || usernameUser.username.trim().toLowerCase() === username)
      && (!matricUser || normalizeMatriculationNumber(matricUser.matriculationNumber) === matricNumber)
      && !matchesCurrentMongoUser(claimCandidate),
    );
    if (claimableLegacy) {
      return Response.json({
        claimRequired: true,
        error: "This username/matric number belongs to an existing NounStudyHub account. Enter your old password to link your study history.",
      }, { status: 409 });
    }

    if (usernameUser && !matchesCurrentMongoUser(usernameUser)) {
      return Response.json({ error: "That username is already registered." }, { status: 409 });
    }
    if (matricUser && !matchesCurrentMongoUser(matricUser)) {
      return Response.json({ error: "That matriculation number is already registered." }, { status: 409 });
    }

    const { error: uniquenessError } = await supabase.rpc("validate_student_profile_unique", {
      p_username: username,
      p_matric_number: matricNumber,
    });
    if (uniquenessError) {
      if (uniquenessError.code === "23505") return profileConflictResponse(uniquenessError.message);
      console.error(`[onboarding] Could not validate profile uniqueness (${uniquenessError.code}).`);
      return Response.json({ error: "Could not verify those details. Please try again." }, { status: 503 });
    }

    const phone = phoneDigits ? `+234-${phoneDigits}` : null;
    const syncResult = await syncSupabaseStudent(authUser, {
      username,
      matric_number: matricNumber,
      phone,
    }, legacyUser);
    if (syncResult.status !== "linked") {
      return Response.json({
        error: syncResult.status === "conflict"
          ? "Those details are already linked to another student account."
          : "Complete all required profile fields before continuing.",
      }, { status: 409 });
    }

    const linkedRecord = await User.findOneAndUpdate(
      { _id: syncResult.user._id, supabaseUserId: authUser.id },
      { $set: { username, email, matriculationNumber: matricNumber, phoneNumber: phone } },
      { new: true, runValidators: true },
    ).lean();
    if (!linkedRecord) {
      return Response.json({ error: "Could not sync your student account. Please try again." }, { status: 503 });
    }

    const { error: saveProfileError } = await supabase.rpc("complete_student_profile", {
      p_username: username,
      p_matric_number: matricNumber,
      p_phone: phone,
    });
    if (saveProfileError) {
      if (saveProfileError.code === "23505") return profileConflictResponse(saveProfileError.message);
      console.error(`[onboarding] Could not save the Supabase profile (${saveProfileError.code}).`);
      return Response.json({ error: "Could not save your profile. Please try again." }, { status: 503 });
    }

    return Response.json({ profileComplete: true, redirectTo: "/dashboard" });
  } catch (error) {
    console.error(`[onboarding] Could not complete profile setup (${error instanceof Error ? error.name : "unknown error"}).`);
    if (typeof error === "object" && error !== null && "code" in error && error.code === 11000) {
      return Response.json({ error: "That email is already linked to another student account." }, { status: 409 });
    }
    return Response.json({ error: "Could not complete setup. Please try again." }, { status: 503 });
  }
}
