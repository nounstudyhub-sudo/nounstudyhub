import { connectToDatabase } from "@/db";
import { idString, User } from "@/db/models";
import { requireAdmin } from "@/lib/auth";
import { AdminAuthorizationError } from "@/lib/auth/requireAdmin";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export async function GET(request: Request) {
  try {
    await requireAdmin();
    await connectToDatabase();
    const query = new URL(request.url).searchParams.get("q")?.trim().slice(0, 254).toLowerCase() ?? "";
    const rows = await User.find({ role: "student" })
      .select("username email supabaseUserId matriculationNumber phoneNumber isActive createdAt")
      .sort({ createdAt: -1 })
      .lean();

    const profileEmailsById = new Map<string, string>();
    const profileEmailsByUsername = new Map<string, string>();
    if (rows.length) {
      const supabase = createSupabaseAdminClient();
      const cacheProfiles = (profiles: { id: string; username: string | null; email: string | null }[]) => {
        for (const profile of profiles) {
          const email = profile.email?.trim();
          if (!email) continue;
          profileEmailsById.set(profile.id, email);
          if (profile.username) profileEmailsByUsername.set(profile.username.trim().toLowerCase(), email);
        }
      };
      const fetchProfiles = async (column: "id" | "username", values: string[]) => {
        const uniqueValues = [...new Set(values.filter(Boolean))];
        for (let offset = 0; offset < uniqueValues.length; offset += 100) {
          const { data, error } = await supabase
            .from("profiles")
            .select("id, username, email")
            .in(column, uniqueValues.slice(offset, offset + 100));
          if (error) throw error;
          cacheProfiles(data ?? []);
        }
      };

      await Promise.all([
        fetchProfiles("id", rows.map((row) => row.supabaseUserId ?? "")),
        fetchProfiles("username", rows.map((row) => row.username.trim().toLowerCase())),
      ]);
    }

    const users = rows.map((row) => ({
      id: idString(row._id),
      username: row.username,
      email: (row.supabaseUserId ? profileEmailsById.get(row.supabaseUserId) : undefined)
        || profileEmailsByUsername.get(row.username.trim().toLowerCase())
        || row.email?.trim()
        || null,
      matriculationNumber: row.matriculationNumber,
      phoneNumber: row.phoneNumber,
      role: row.role,
      isActive: row.isActive,
      createdAt: row.createdAt,
    })).filter((user) => !query || [
      user.username,
      user.email ?? "",
      user.matriculationNumber,
      user.phoneNumber ?? "",
    ].some((value) => value.toLowerCase().includes(query)));

    return Response.json({ users });
  } catch (error) {
    if (error instanceof AdminAuthorizationError) {
      return Response.json({ error: "Admin access required." }, { status: error.status });
    }
    console.error(`[admin-users] Could not load student accounts: ${error instanceof Error ? error.name : "unknown error"}`);
    return Response.json({ error: "Could not load student accounts." }, { status: 503 });
  }
}
