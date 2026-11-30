import { cookies } from "next/headers";
import { ADMIN_SESSION_COOKIE, verifyAdminSessionToken } from "@/lib/admin-session";
import { createClient as createSupabaseServerClient } from "@/lib/supabase/server";

export type AdminProfile = {
  username: string | null;
  email: string | null;
  role: "super_admin";
};

export type AdminIdentity = {
  profile: AdminProfile;
};

export class AdminAuthorizationError extends Error {
  constructor(public readonly status: 401 | 403) {
    super(status === 401 ? "UNAUTHORIZED" : "FORBIDDEN");
    this.name = "AdminAuthorizationError";
  }
}

export async function requireAdmin(): Promise<AdminIdentity> {
  const profile = await getAdminProfile();
  if (!profile) throw new AdminAuthorizationError(401);
  return { profile };
}

export async function getAdminProfile(): Promise<AdminProfile | null> {
  const secret = process.env.ADMIN_SESSION_SECRET?.trim();
  const cookieStore = await cookies();
  const isValid = await verifyAdminSessionToken(cookieStore.get(ADMIN_SESSION_COOKIE)?.value, secret);
  if (isValid) {
    const username = process.env.ADMIN_USERNAME?.trim() || null;
    return {
      username,
      email: username?.includes("@") ? username : null,
      role: "super_admin",
    };
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim()
    || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!supabaseUrl || !supabaseKey) return null;

  try {
    const supabase = await createSupabaseServerClient();
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError) {
      if (authError.name !== "AuthSessionMissingError") {
        console.error(`[admin-auth] Could not verify Supabase session (${authError.name}).`);
      }
      return null;
    }
    if (!authData.user) return null;

    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("username, email, role")
      .eq("id", authData.user.id)
      .maybeSingle();
    if (profileError) {
      console.error(`[admin-auth] Could not verify Supabase admin role (${profileError.code}).`);
      return null;
    }
    if (profile?.role !== "super_admin") return null;

    return {
      username: profile.username?.trim() || authData.user.email || null,
      email: profile.email?.trim() || authData.user.email || null,
      role: "super_admin",
    };
  } catch (error) {
    console.error(`[admin-auth] Could not verify Supabase admin session (${error instanceof Error ? error.name : "unknown error"}).`);
    return null;
  }
}
