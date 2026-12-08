import { cookies } from "next/headers";
import { ADMIN_SESSION_COOKIE, verifyAdminSessionToken } from "@/lib/admin-session";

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
  return null;
}
