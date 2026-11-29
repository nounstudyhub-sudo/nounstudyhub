import { connectToDatabase } from "@/db";
import { idString, User } from "@/db/models";
import { getLegacyCurrentUser, safeText } from "@/lib/auth";
import { normalizeMatriculationNumber } from "@/lib/student-profile";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const AUTH_USERS_PAGE_SIZE = 1000;

type SupabaseAvailability = {
  usernameTaken: boolean;
  matriculationNumberTaken: boolean;
  emailTaken: boolean;
};

function escapeLikeValue(value: string) {
  return value.replace(/[\\%_]/g, "\\$&");
}

async function authEmailExists(supabase: ReturnType<typeof createSupabaseAdminClient>, email: string) {
  for (let page = 1; ; page += 1) {
    const { data, error } = await supabase.auth.admin.listUsers({
      page,
      perPage: AUTH_USERS_PAGE_SIZE,
    });
    if (error) throw error;

    if (data.users.some((user) => user.email?.trim().toLowerCase() === email)) return true;
    if (data.users.length < AUTH_USERS_PAGE_SIZE) return false;
  }
}

async function checkSupabaseAvailability(username: string, matriculationNumber: string | null, email: string): Promise<SupabaseAvailability> {
  const supabase = createSupabaseAdminClient();
  let usernameTaken = false;
  let matriculationNumberTaken = false;
  let emailTaken = false;

  if (username) {
    const { data, error } = await supabase
      .from("profiles")
      .select("id")
      .ilike("username", escapeLikeValue(username))
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    usernameTaken = Boolean(data);
  }
  if (matriculationNumber) {
    const { data, error } = await supabase
      .from("profiles")
      .select("id")
      .ilike("matric_number", escapeLikeValue(matriculationNumber))
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    matriculationNumberTaken = Boolean(data);
  }

  if (email) {
    const { data: profile, error } = await supabase
      .from("profiles")
      .select("id")
      .ilike("email", escapeLikeValue(email))
      .limit(1)
      .maybeSingle();
    if (error) throw error;

    emailTaken = Boolean(profile) || await authEmailExists(supabase, email);
  }

  return { usernameTaken, matriculationNumberTaken, emailTaken };
}

async function checkLegacyAvailability(username: string, matriculationNumber: string | null, email: string) {
  await connectToDatabase();
  const [usernameUser, matricUser, emailUser] = await Promise.all([
    username
      ? User.findOne({ username }).collation({ locale: "en", strength: 2 }).lean()
      : Promise.resolve(null),
    matriculationNumber
      ? User.findOne({ matriculationNumber }).collation({ locale: "en", strength: 2 }).lean()
      : Promise.resolve(null),
    email
      ? User.findOne({ email }).collation({ locale: "en", strength: 2 }).lean()
      : Promise.resolve(null),
  ]);
  const legacyUser = await getLegacyCurrentUser();
  return { usernameUser, matricUser, emailUser, legacyUser };
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const username = safeText(params.get("username"), 40).trim().toLowerCase();
  const rawMatriculationNumber = safeText(params.get("matriculationNumber"), 40).trim();
  const matriculationNumber = rawMatriculationNumber
    ? normalizeMatriculationNumber(rawMatriculationNumber)
    : null;
  const email = safeText(params.get("email"), 254).trim().toLowerCase();

  if (username && !/^[a-z0-9_]{3,40}$/.test(username)) {
    return Response.json({ error: "Use 3–40 letters, numbers, or underscores for your username." }, { status: 400 });
  }
  if (rawMatriculationNumber && !matriculationNumber) {
    return Response.json({ error: "Enter a valid NOUN matriculation number." }, { status: 400 });
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return Response.json({ error: "Enter a valid email address." }, { status: 400 });
  }
  if (!username && !matriculationNumber && !email) {
    return Response.json({
      available: false,
      usernameTaken: false,
      matriculationNumberTaken: false,
      emailTaken: false,
    });
  }

  let supabaseAvailability: SupabaseAvailability;
  try {
    supabaseAvailability = await checkSupabaseAvailability(username, matriculationNumber, email);
  } catch (error) {
    console.error("[auth-availability] Supabase profile/auth.users lookup failed:", error);
    return Response.json({ error: "Could not verify account details. Please try again." }, { status: 503 });
  }

  let legacyAvailability: Awaited<ReturnType<typeof checkLegacyAvailability>>;
  try {
    legacyAvailability = await checkLegacyAvailability(username, matriculationNumber, email);
  } catch (error) {
    console.error("[auth-availability] MongoDB legacy users lookup failed:", error);
    return Response.json({ error: "Could not verify account details. Please try again." }, { status: 503 });
  }

  const { usernameUser, matricUser, emailUser, legacyUser } = legacyAvailability;
  const usernameTaken = supabaseAvailability.usernameTaken || Boolean(usernameUser);
  const matriculationNumberTaken = supabaseAvailability.matriculationNumberTaken || Boolean(matricUser);
  const emailTaken = supabaseAvailability.emailTaken || Boolean(emailUser);

  const canLinkExisting = Boolean(
    username
    && matriculationNumber
    && !supabaseAvailability.usernameTaken
    && !supabaseAvailability.matriculationNumberTaken
    && !emailTaken
    && usernameUser
    && matricUser
    && idString(usernameUser._id) === idString(matricUser._id)
    && idString(usernameUser._id) === idString(legacyUser?._id)
    && legacyUser?.isActive,
  );
  const claimCandidate = usernameUser && matricUser
    && idString(usernameUser._id) === idString(matricUser._id)
    ? usernameUser
    : null;
  const claimRequired = Boolean(
    username
    && matriculationNumber
    && !supabaseAvailability.usernameTaken
    && !supabaseAvailability.matriculationNumberTaken
    && !emailTaken
    && claimCandidate
    && claimCandidate.isActive
    && !claimCandidate.supabaseUserId
    && claimCandidate.username.trim().toLowerCase() === username
    && normalizeMatriculationNumber(claimCandidate.matriculationNumber) === matriculationNumber,
  );
  const available = !usernameTaken && !matriculationNumberTaken && !emailTaken;

  if (claimRequired) {
    return Response.json({
      available: false,
      canLinkExisting: false,
      claimRequired: true,
      usernameTaken,
      matriculationNumberTaken,
      emailTaken,
      message: "This username/matric number belongs to an existing NounStudyHub account. Enter your old password to link your study history.",
    });
  }

  return Response.json({
    available: available || canLinkExisting,
    canLinkExisting,
    claimRequired: false,
    usernameTaken,
    matriculationNumberTaken,
    emailTaken,
  });
}
