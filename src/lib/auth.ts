import { cookies } from "next/headers";
import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";
import { connectToDatabase } from "@/db";
import { Session, User, idString, type UserRecord } from "@/db/models";
import { getLegacyCurrentUser } from "@/lib/auth/legacy-session";
import { createClient as createSupabaseServerClient } from "@/lib/supabase/server";

const SESSION_COOKIE = "nounstudyhub_session";
const SESSION_DAYS = 30;

export { getLegacyCurrentUser } from "@/lib/auth/legacy-session";

type PublicUser = {
  id: string;
  username: string;
  matriculationNumber: string;
  phoneNumber: string | null;
  role: string;
  isActive: boolean;
  createdAt: Date;
};

export function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export async function verifyPassword(password: string, stored: string | null) {
  if (!stored) return false;
  if (/^\$2[aby]\$(0[4-9]|[12]\d|3[01])\$[./A-Za-z0-9]{53}$/.test(stored)) {
    try {
      return await bcrypt.compare(password, stored);
    } catch {
      return false;
    }
  }
  if (!/^[0-9a-f]{32}:[0-9a-f]{128}$/i.test(stored)) return false;
  const [salt, key] = stored.split(":");
  if (!salt || !key) return false;
  const derived = scryptSync(password, salt, 64);
  const storedKey = Buffer.from(key, "hex");
  return storedKey.length === derived.length && timingSafeEqual(storedKey, derived);
}

export function publicUser(user: UserRecord): PublicUser {
  return {
    id: idString(user._id),
    username: user.username,
    matriculationNumber: user.matriculationNumber,
    phoneNumber: user.phoneNumber,
    role: user.role,
    isActive: user.isActive,
    createdAt: user.createdAt,
  };
}

export async function createSession(userId: string) {
  await connectToDatabase();
  const token = randomUUID() + randomBytes(18).toString("hex");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  await Session.create({ token, userId, expiresAt });
  const cookieStore = await cookies();
  // Keep the cookie usable behind TLS-terminating proxies that forward HTTP internally.
  cookieStore.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_DAYS * 24 * 60 * 60,
    expires: expiresAt,
  });
}

export async function clearSession() {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (token) {
    await connectToDatabase();
    await Session.deleteOne({ token });
  }
  cookieStore.delete(SESSION_COOKIE);

  if (process.env.NEXT_PUBLIC_SUPABASE_URL && (
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  )) {
    const supabase = await createSupabaseServerClient();
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) throw sessionError;
    if (sessionData.session) {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
    }
  }
}

export async function getCurrentUser() {
  const hasSupabaseConfiguration = process.env.NEXT_PUBLIC_SUPABASE_URL && (
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );
  if (hasSupabaseConfiguration) {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.getUser();
    if (error && error.name !== "AuthSessionMissingError") throw error;
    if (data.user) {
      await connectToDatabase();
      const user = await User.findOne({ supabaseUserId: data.user.id }).lean();
      if (user?.isActive) return { ...user, id: idString(user._id) };
      return null;
    }
  }

  return getLegacyCurrentUser();
}

export async function requireUser() {
  const user = await getCurrentUser();
  if (!user) throw new Error("UNAUTHORIZED");
  return user;
}

export { requireAdmin } from "@/lib/auth/requireAdmin";

export function safeText(value: unknown, max = 200) {
  return String(value ?? "").trim().slice(0, max);
}

export function hashRecoveryKey(username: string, matriculationNumber: string) {
  return createHash("sha256").update(`${username.toLowerCase()}:${matriculationNumber.toUpperCase()}`).digest("hex");
}
