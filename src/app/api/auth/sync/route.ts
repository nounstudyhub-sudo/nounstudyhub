import { getLegacyCurrentUser, publicUser } from "@/lib/auth";
import { syncSupabaseStudent } from "@/lib/supabase-auth";
import { createClient } from "@/lib/supabase/server";

export async function POST() {
  try {
    const supabase = await createClient();
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData.user) {
      return Response.json({ error: "Please sign in to continue." }, { status: 401 });
    }

    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("username, matric_number, phone, role")
      .eq("id", authData.user.id)
      .maybeSingle();
    if (profileError) {
      console.error(`[auth-sync] Could not load the Supabase profile (${profileError.code}).`);
      return Response.json({ error: "Could not load your profile. Please try again." }, { status: 503 });
    }

    const isAdmin = profile?.role === "super_admin" || profile?.role === "content_admin";
    const legacyUser = await getLegacyCurrentUser();
    const result = await syncSupabaseStudent(authData.user, profile, legacyUser);
    if (isAdmin) {
      if (result.status === "linked") {
        return Response.json({
          profileComplete: true,
          redirectTo: "/admin/dashboard",
          user: publicUser(result.user),
        });
      }
      if (result.status === "conflict") {
        console.warn("[auth-sync] Admin profile could not be linked to an unambiguous MongoDB user.");
      }
      return Response.json({
        profileComplete: true,
        redirectTo: "/admin/dashboard",
        mongoProfileLinked: false,
      });
    }

    if (result.status === "incomplete") {
      return Response.json({ profileComplete: false });
    }
    if (result.status === "conflict") {
      return Response.json({
        error: "This profile belongs to an existing account. Sign in to that MongoDB account first, then sign in with Supabase in the same browser to link them.",
      }, { status: 409 });
    }
    return Response.json({ profileComplete: true, user: publicUser(result.user) });
  } catch (error) {
    console.error(`[auth-sync] Could not link the Supabase account (${error instanceof Error ? error.name : "unknown error"}).`);
    return Response.json({ error: "Could not finish setting up your account. Please try again." }, { status: 503 });
  }
}
