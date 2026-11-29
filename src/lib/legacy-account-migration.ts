import type { SupabaseClient } from "@supabase/supabase-js";
import { connectToDatabase } from "@/db";
import { User, type UserRecord } from "@/db/models";
import { normalizeMatriculationNumber } from "@/lib/student-profile";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export type LegacyMigrationResult =
  | { status: "linked"; email: string; supabaseUserId: string }
  | { status: "username-taken" | "matriculation-taken" | "email-taken" | "already-linked" | "admin-account" }
  | { status: "unavailable" };

function isEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

async function removeCreatedAuthUser(admin: SupabaseClient, userId: string) {
  const { error } = await admin.auth.admin.deleteUser(userId);
  if (error) {
    console.error(`[legacy-account-migration] Could not roll back Supabase user (${error.code || error.name}).`);
    return false;
  }
  return true;
}

export async function linkLegacyAccount(options: {
  legacyUser: UserRecord;
  email: string;
  newPassword?: string;
  existingSupabaseUserId?: string;
  phoneNumber?: string | null;
}): Promise<LegacyMigrationResult> {
  const username = options.legacyUser.username.trim().toLowerCase();
  const matriculationNumber = normalizeMatriculationNumber(options.legacyUser.matriculationNumber);
  const email = options.email.trim().toLowerCase();
  const phone = options.phoneNumber?.trim() || options.legacyUser.phoneNumber || null;

  if (
    !options.legacyUser.isActive
    || !/^[a-z0-9_]{3,40}$/.test(username)
    || !matriculationNumber
    || !isEmail(email)
  ) return { status: "unavailable" };
  if (options.legacyUser.role && options.legacyUser.role !== "student") return { status: "admin-account" };

  await connectToDatabase();
  const mongoEmailOwner = await User.findOne({ email })
    .collation({ locale: "en", strength: 2 })
    .select("_id")
    .lean();
  if (mongoEmailOwner && String(mongoEmailOwner._id) !== String(options.legacyUser._id)) {
    return { status: "email-taken" };
  }

  let admin: SupabaseClient;
  try {
    admin = createSupabaseAdminClient();
  } catch {
    return { status: "unavailable" };
  }

  const { data: usernameProfile, error: usernameError } = await admin
    .from("profiles")
    .select("id")
    .eq("username", username)
    .maybeSingle();
  if (usernameError) {
    console.error(`[legacy-account-migration] Could not check username uniqueness (${usernameError.code}).`);
    return { status: "unavailable" };
  }
  if (usernameProfile && usernameProfile.id !== options.existingSupabaseUserId) {
    return { status: "username-taken" };
  }

  const { data: matricProfile, error: matricError } = await admin
    .from("profiles")
    .select("id")
    .eq("matric_number", matriculationNumber)
    .maybeSingle();
  if (matricError) {
    console.error(`[legacy-account-migration] Could not check matriculation uniqueness (${matricError.code}).`);
    return { status: "unavailable" };
  }
  if (matricProfile && matricProfile.id !== options.existingSupabaseUserId) {
    return { status: "matriculation-taken" };
  }

  let authUserId = options.existingSupabaseUserId;
  let createdAuthUserId: string | null = null;
  if (authUserId) {
    const { data: currentProfile, error: currentProfileError } = await admin
      .from("profiles")
      .select("role")
      .eq("id", authUserId)
      .maybeSingle();
    if (currentProfileError) {
      console.error(`[legacy-account-migration] Could not check the signed-in profile (${currentProfileError.code}).`);
      return { status: "unavailable" };
    }
    if (currentProfile?.role === "content_admin" || currentProfile?.role === "super_admin") {
      return { status: "admin-account" };
    }
  } else {
    if (!options.newPassword) return { status: "unavailable" };
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password: options.newPassword,
      email_confirm: true,
      user_metadata: {
        username,
        matric_number: matriculationNumber,
        phone,
      },
    });
    if (error || !data.user) {
      if (error?.code === "email_exists" || error?.message.toLowerCase().includes("already registered")) {
        return { status: "email-taken" };
      }
      console.error(`[legacy-account-migration] Could not create Supabase user (${error?.code || error?.name || "unknown"}).`);
      return { status: "unavailable" };
    }
    authUserId = data.user.id;
    createdAuthUserId = authUserId;
  }

  if (!authUserId) return { status: "unavailable" };

  let mongoLinked = false;
  try {
    await connectToDatabase();
    const linkedUser = await User.findOneAndUpdate(
      {
        _id: options.legacyUser._id,
        isActive: true,
        username: options.legacyUser.username,
        matriculationNumber: options.legacyUser.matriculationNumber,
        passwordHash: options.legacyUser.passwordHash,
        $or: [
          { supabaseUserId: { $exists: false } },
          { supabaseUserId: null },
          { supabaseUserId: "" },
        ],
      },
      {
        $set: {
          supabaseUserId: authUserId,
          email,
          username,
          matriculationNumber,
          phoneNumber: phone,
        },
      },
      { new: true, runValidators: true },
    ).lean();
    if (!linkedUser) {
      const cleanupSucceeded = !createdAuthUserId || await removeCreatedAuthUser(admin, createdAuthUserId);
      return cleanupSucceeded ? { status: "already-linked" } : { status: "unavailable" };
    }
    mongoLinked = true;

    const { error: profileError } = await admin.from("profiles").upsert({
      id: authUserId,
      email,
      username,
      matric_number: matriculationNumber,
      phone,
      role: "student",
    }, { onConflict: "id" });
    if (profileError) {
      console.error(`[legacy-account-migration] Could not save the Supabase profile (${profileError.code}).`);
      throw new Error("Could not save the Supabase student profile.");
    }
    return { status: "linked", email, supabaseUserId: authUserId };
  } catch (error) {
    let rollbackSucceeded = true;
    if (mongoLinked) {
      try {
        const { modifiedCount } = await User.updateOne(
          { _id: options.legacyUser._id, supabaseUserId: authUserId },
          {
            $unset: { supabaseUserId: 1 },
            $set: {
              email: options.legacyUser.email,
              username: options.legacyUser.username,
              matriculationNumber: options.legacyUser.matriculationNumber,
              phoneNumber: options.legacyUser.phoneNumber,
            },
          },
        );
        if (modifiedCount !== 1) rollbackSucceeded = false;
      } catch {
        rollbackSucceeded = false;
      }
      if (!rollbackSucceeded) {
        console.error("[legacy-account-migration] Could not roll back the MongoDB account link.");
      }
    }
    if (createdAuthUserId && !await removeCreatedAuthUser(admin, createdAuthUserId)) rollbackSucceeded = false;
    if (!rollbackSucceeded) return { status: "unavailable" };
    const databaseError = error as { code?: number };
    if (databaseError.code === 11000) return { status: "already-linked" };
    throw error;
  }
}
