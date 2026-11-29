import { connectToDatabase } from "@/db";
import { idString, User } from "@/db/models";
import { getLegacyCurrentUser, safeText } from "@/lib/auth";
import { normalizeMatriculationNumber } from "@/lib/student-profile";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const username = safeText(params.get("username"), 40).toLowerCase();
    const rawMatriculationNumber = safeText(params.get("matriculationNumber"), 40);
    const matriculationNumber = rawMatriculationNumber ? normalizeMatriculationNumber(rawMatriculationNumber) : null;
    if (rawMatriculationNumber && !matriculationNumber) {
      return Response.json({ error: "Enter a valid NOUN matriculation number." }, { status: 400 });
    }
    if (!username && !matriculationNumber) return Response.json({ available: false });

    const supabase = await createClient();
    const { data: conflicts, error: profileError } = await supabase.rpc("check_student_profile_availability", {
      p_username: username || null,
      p_matric_number: matriculationNumber,
    });
    if (profileError) {
      console.error(`[auth-availability] Could not check Supabase profile availability (${profileError.code}).`);
      return Response.json({ error: "Could not verify account details." }, { status: 503 });
    }
    const profileConflict = Array.isArray(conflicts) ? conflicts[0] as {
      username_taken?: boolean;
      matriculation_number_taken?: boolean;
    } | undefined : undefined;
    if (profileConflict?.username_taken || profileConflict?.matriculation_number_taken) {
      return Response.json({
        available: false,
        claimRequired: false,
        usernameTaken: profileConflict.username_taken === true,
        matriculationNumberTaken: profileConflict.matriculation_number_taken === true,
      });
    }

    await connectToDatabase();
    const [usernameUser, matricUser] = await Promise.all([
      username
        ? User.findOne({ username }).collation({ locale: "en", strength: 2 }).lean()
        : Promise.resolve(null),
      matriculationNumber
        ? User.findOne({ matriculationNumber }).collation({ locale: "en", strength: 2 }).lean()
        : Promise.resolve(null),
    ]);
    if (!usernameUser && !matricUser) return Response.json({ available: true, canLinkExisting: false, claimRequired: false });

    const legacyUser = await getLegacyCurrentUser();
    if (legacyUser && username && matriculationNumber) {
      const canLinkExisting = Boolean(
        usernameUser
        && matricUser
        && idString(usernameUser._id) === idString(matricUser._id)
        && idString(usernameUser._id) === idString(legacyUser._id)
        && legacyUser.isActive,
      );
      if (canLinkExisting) return Response.json({ available: true, canLinkExisting: true, claimRequired: false });
    }

    const claimCandidate = usernameUser || matricUser;
    const claimableLegacy = Boolean(
      claimCandidate
      && (!usernameUser || !matricUser || idString(usernameUser._id) === idString(matricUser._id))
      && claimCandidate.isActive
      && !claimCandidate.supabaseUserId
      && (!usernameUser || usernameUser.username.trim().toLowerCase() === username)
      && (!matricUser || normalizeMatriculationNumber(matricUser.matriculationNumber) === matriculationNumber),
    );
    if (claimableLegacy) {
      return Response.json({
        available: false,
        canLinkExisting: false,
        claimRequired: true,
        message: "This username/matric number belongs to an existing NounStudyHub account. Enter your old password to link your study history.",
      });
    }

    return Response.json({ available: false, canLinkExisting: false, claimRequired: false });
  } catch (error) {
    console.error(`[auth-availability] Failed to check username: ${error instanceof Error ? error.message : "unknown"}`);
    return Response.json({ error: "Could not verify account details." }, { status: 503 });
  }
}
