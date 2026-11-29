import type { User as SupabaseUser } from "@supabase/supabase-js";
import { createClient as createSupabaseAdminClient } from "@supabase/supabase-js";
import { connectToDatabase } from "@/db";
import { idString, User, type UserRecord } from "@/db/models";
import { normalizeMatriculationNumber } from "@/lib/student-profile";

export type SupabaseProfile = {
  username?: string | null;
  matric_number?: string | null;
  phone?: string | null;
};

export type SupabaseStudentSync =
  | { status: "incomplete" }
  | { status: "conflict" }
  | { status: "linked"; user: UserRecord };

export function matchesLegacyAccount(
  legacyUser: Pick<UserRecord, "username" | "matriculationNumber" | "isActive">,
  profile: SupabaseProfile | null,
) {
  const username = profile?.username?.trim().toLowerCase() ?? "";
  const matriculationNumber = normalizeMatriculationNumber(profile?.matric_number?.trim() ?? "");
  return legacyUser.isActive
    && Boolean(username && matriculationNumber)
    && legacyUser.username.toLowerCase() === username
    && normalizeMatriculationNumber(legacyUser.matriculationNumber) === matriculationNumber;
}

export async function deleteSupabaseAuthUser(userId: string) {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error("Supabase account deletion requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.");
  }
  const supabase = createSupabaseAdminClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { error } = await supabase.auth.admin.deleteUser(userId);
  if (error) throw error;
}

export async function syncSupabaseStudent(
  authUser: SupabaseUser,
  profile: SupabaseProfile | null,
  legacyUser: UserRecord | null = null,
): Promise<SupabaseStudentSync> {
  const username = profile?.username?.trim().toLowerCase() ?? "";
  const matriculationNumber = normalizeMatriculationNumber(profile?.matric_number?.trim() ?? "");
  const email = authUser.email?.trim().toLowerCase();
  const phone = profile?.phone?.trim() ?? "";

  await connectToDatabase();
  const linkedUser = await User.findOne({ supabaseUserId: authUser.id }).lean();
  if (linkedUser) {
    if (!linkedUser.isActive) return { status: "conflict" };
    if (legacyUser && idString(linkedUser._id) !== idString(legacyUser._id)) {
      return { status: "conflict" };
    }
    return { status: "linked", user: linkedUser };
  }

  if (!username || !matriculationNumber || !email) return { status: "incomplete" };
  if (!/^[a-z0-9_]{3,40}$/.test(username) || phone.length > 30) return { status: "conflict" };

  if (legacyUser) {
    const sameStudent = matchesLegacyAccount(legacyUser, profile);
    if (!sameStudent || (legacyUser.supabaseUserId && legacyUser.supabaseUserId !== authUser.id)) {
      return { status: "conflict" };
    }

    try {
      const update: { supabaseUserId: string; email?: string } = { supabaseUserId: authUser.id };
      if (!legacyUser.email) update.email = email;
      const updatedUser = await User.findOneAndUpdate(
        { _id: legacyUser._id, isActive: true, $or: [{ supabaseUserId: { $exists: false } }, { supabaseUserId: authUser.id }] },
        { $set: update },
        { new: true, runValidators: true },
      ).lean();
      if (!updatedUser) return { status: "conflict" };
      return { status: "linked", user: updatedUser };
    } catch (error) {
      const databaseError = error as { code?: number };
      if (databaseError.code === 11000) return { status: "conflict" };
      throw error;
    }
  }

  const existingUser = await User.findOne({
    $or: [{ username }, { matriculationNumber }],
  }).collation({ locale: "en", strength: 2 }).lean();
  if (existingUser) return { status: "conflict" };

  try {
    const user = await User.create({
      username,
      email,
      supabaseUserId: authUser.id,
      passwordHash: null,
      matriculationNumber,
      phoneNumber: phone || null,
      role: "student",
    });
    return { status: "linked", user };
  } catch (error) {
    const databaseError = error as { code?: number };
    if (databaseError.code === 11000) return { status: "conflict" };
    throw error;
  }
}
