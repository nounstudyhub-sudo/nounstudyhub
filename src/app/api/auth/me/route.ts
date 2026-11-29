import { getCurrentUser, publicUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const hasSupabaseConfiguration = process.env.NEXT_PUBLIC_SUPABASE_URL && (
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    );
    if (hasSupabaseConfiguration) {
      const supabase = await createClient();
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError && authError.name !== "AuthSessionMissingError") throw authError;
      if (authData.user) {
        const { data: profile, error: profileError } = await supabase
          .from("profiles")
          .select("id, username, matric_number, email, phone, role")
          .eq("id", authData.user.id)
          .maybeSingle();
        if (profileError) throw profileError;

        const mongoUser = await getCurrentUser();
        const linkedUser = mongoUser?.supabaseUserId === authData.user.id ? mongoUser : null;
        return Response.json({
          user: linkedUser
            ? {
              ...publicUser(linkedUser),
              email: authData.user.email || profile?.email || linkedUser.email || null,
            }
            : null,
          profile: profile ?? null,
        }, { headers: { "Cache-Control": "no-store" } });
      }
    }

    const user = await getCurrentUser();
    return Response.json({ user: user ? publicUser(user) : null }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error(`[auth-me] Failed to load current user: ${error instanceof Error ? error.message : "unknown"}`);
    return Response.json({ error: "Could not verify your session. Please try again." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
